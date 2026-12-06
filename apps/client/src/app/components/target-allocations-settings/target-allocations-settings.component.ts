import { UserService } from '@ghostfolio/client/services/user/user.service';
import { getAssetProfileIdentifier } from '@ghostfolio/common/helper';
import { Filter, PortfolioPosition } from '@ghostfolio/common/interfaces';
import { hasPermission, permissions } from '@ghostfolio/common/permissions';
import { DataService } from '@ghostfolio/ui/services';

import { DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  inject,
  OnInit
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { NgxSkeletonLoaderModule } from 'ngx-skeleton-loader';
import { finalize, merge, switchMap, tap } from 'rxjs';

interface AllocationRow {
  identifier: string;
  name: string;
  symbol: string;
  dataSource: string;
  currentAllocationFraction: number | null;
  isCurrentlyHeld: boolean;
  control: FormControl<number | null>;
  savedPercent: number | null;
  hasBadInput?: boolean;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DecimalPipe,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    NgxSkeletonLoaderModule,
    ReactiveFormsModule
  ],
  selector: 'gf-target-allocations-settings',
  styleUrls: ['./target-allocations-settings.scss'],
  templateUrl: './target-allocations-settings.html'
})
export class GfTargetAllocationsSettingsComponent implements OnInit {
  protected allocationRows: AllocationRow[] = [];
  protected hasPermissionToUpdateUserSettings = false;
  protected isLoading = true;
  protected isSaving = false;
  protected totalConfiguredPercent = 0;
  protected isTotalValid = true;
  protected hasInvalidTarget = false;
  protected saveFailed = false;

  private readonly changeDetectorRef = inject(ChangeDetectorRef);
  private readonly dataService = inject(DataService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly userService = inject(UserService);

  private savedTargets: Record<string, number> = {};
  private isInitialized = false;

  public ngOnInit() {
    this.userService.stateChanged
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((state) => {
        if (state?.user) {
          this.hasPermissionToUpdateUserSettings = hasPermission(
            state.user.permissions,
            permissions.updateUserSettings
          );
          this.savedTargets = { ...state.user.settings.targetAllocations };

          if (!this.isInitialized) {
            this.loadHoldings();
          }
        }
      });
  }

  protected onInput(row: AllocationRow, event: Event) {
    row.hasBadInput = (event.target as HTMLInputElement).validity.badInput;
    this.recalculateTotal();
  }

  protected onSave() {
    if (
      this.hasInvalidTarget ||
      !this.isTotalValid ||
      this.isSaving ||
      !this.hasPermissionToUpdateUserSettings
    ) {
      return;
    }

    const changes = this.allocationRows.filter(({ control, savedPercent }) => {
      return control.value !== savedPercent;
    });

    if (changes.length === 0) {
      return;
    }

    const targetAllocations: Record<string, number | null> = Object.fromEntries(
      changes.map(({ identifier, control }) => {
        const percent = control.value;
        return [identifier, percent === null ? null : percent / 100];
      })
    );

    this.saveFailed = false;
    this.isSaving = true;
    this.updateControlsDisabled();

    this.dataService
      .putUserSetting({ targetAllocations })
      .pipe(
        tap(() => {
          for (const row of changes) {
            row.savedPercent = row.control.value;
            const weight = targetAllocations[row.identifier];

            if (weight === null) {
              delete this.savedTargets[row.identifier];
            } else {
              this.savedTargets[row.identifier] = weight;
            }
          }
        }),
        switchMap(() => this.userService.get(true)),
        takeUntilDestroyed(this.destroyRef),
        finalize(() => {
          this.isSaving = false;
          this.updateControlsDisabled();
          this.changeDetectorRef.markForCheck();
        })
      )
      .subscribe({
        error: () => {
          this.saveFailed = true;
        }
      });
  }

  private loadHoldings() {
    this.isLoading = true;
    this.isInitialized = true;
    this.changeDetectorRef.markForCheck();

    const activeFilter: Filter = { id: 'ACTIVE', type: 'HOLDING_TYPE' };

    this.dataService
      .fetchPortfolioHoldings({ filters: [activeFilter] })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ holdings }) => {
          this.buildRows(holdings);
          this.isLoading = false;
          this.changeDetectorRef.markForCheck();
        },
        error: () => {
          this.isLoading = false;
          this.changeDetectorRef.markForCheck();
        }
      });
  }

  private buildRows(holdings: PortfolioPosition[]) {
    const heldIdentifiers = new Set<string>();
    const rows: AllocationRow[] = [];

    for (const holding of holdings) {
      const identifier = getAssetProfileIdentifier(holding.assetProfile);
      heldIdentifiers.add(identifier);

      const savedValue = this.savedTargets[identifier];
      const inputValue =
        savedValue === undefined ? null : Number((savedValue * 100).toFixed(4));

      rows.push({
        identifier,
        name: holding.assetProfile.name ?? holding.assetProfile.symbol,
        symbol: holding.assetProfile.symbol,
        dataSource: holding.assetProfile.dataSource,
        currentAllocationFraction: holding.allocationInPercentage ?? null,
        isCurrentlyHeld: true,
        control: new FormControl<number | null>(inputValue),
        savedPercent: inputValue
      });
    }

    // Add rows for saved targets whose holding is no longer in the portfolio
    for (const [identifier, targetFraction] of Object.entries(
      this.savedTargets
    )) {
      if (!heldIdentifiers.has(identifier)) {
        const firstDash = identifier.indexOf('-');
        const dataSource =
          firstDash >= 0 ? identifier.slice(0, firstDash) : identifier;
        const symbol =
          firstDash >= 0 ? identifier.slice(firstDash + 1) : identifier;

        const inputValue = Number((targetFraction * 100).toFixed(4));

        rows.push({
          identifier,
          name: symbol,
          symbol,
          dataSource,
          currentAllocationFraction: null,
          isCurrentlyHeld: false,
          control: new FormControl<number | null>(inputValue),
          savedPercent: inputValue
        });
      }
    }

    this.allocationRows = rows;
    this.updateControlsDisabled();
    this.subscribeToFormChanges();
    this.recalculateTotal();
  }

  private subscribeToFormChanges() {
    if (this.allocationRows.length === 0) {
      return;
    }

    merge(...this.allocationRows.map((row) => row.control.valueChanges))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.recalculateTotal();
        this.changeDetectorRef.markForCheck();
      });
  }

  private recalculateTotal() {
    let total = 0;
    this.hasInvalidTarget = false;

    for (const { control, hasBadInput, identifier, savedPercent } of this
      .allocationRows) {
      const percent = control.value;

      if (
        hasBadInput ||
        (percent !== null &&
          (!Number.isFinite(percent) || percent < 0 || percent > 100))
      ) {
        this.hasInvalidTarget = true;
      } else if (percent === savedPercent) {
        total += this.savedTargets[identifier] ?? 0;
      } else if (percent !== null) {
        total += percent / 100;
      }
    }

    this.totalConfiguredPercent = total * 100;
    this.isTotalValid = total <= 1 + 1e-9;
  }

  private updateControlsDisabled() {
    const shouldDisable =
      !this.hasPermissionToUpdateUserSettings || this.isSaving;
    for (const row of this.allocationRows) {
      if (shouldDisable) {
        row.control.disable({ emitEvent: false });
      } else {
        row.control.enable({ emitEvent: false });
      }
    }
  }
}
