import { ScratchpadService } from '@ghostfolio/client/services/scratchpad.service';
import { UserService } from '@ghostfolio/client/services/user/user.service';
import { SCRATCHPAD_MAXIMUM_LENGTH } from '@ghostfolio/common/config';
import { User } from '@ghostfolio/common/interfaces';
import { hasPermission, permissions } from '@ghostfolio/common/permissions';
import { GfPremiumIndicatorComponent } from '@ghostfolio/ui/premium-indicator';

import { TextFieldModule } from '@angular/cdk/text-field';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  inject,
  Signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    GfPremiumIndicatorComponent,
    MatFormFieldModule,
    MatInputModule,
    ReactiveFormsModule,
    TextFieldModule
  ],
  selector: 'gf-user-account-scratchpad',
  styleUrls: ['./user-account-scratchpad.scss'],
  templateUrl: './user-account-scratchpad.html'
})
export class GfUserAccountScratchpadComponent {
  protected readonly contentFormControl = new FormControl<string>(
    { disabled: true, value: '' },
    { nonNullable: true }
  );
  protected readonly hasLoadError: Signal<boolean>;
  protected hasPermissionToUpdateScratchpad: boolean;
  protected readonly hasSaveError: Signal<boolean>;
  protected readonly isLoaded: Signal<boolean>;
  protected readonly placeholder = $localize`Write down your investment strategy, ideas and TODOs...`;
  protected readonly SCRATCHPAD_MAXIMUM_LENGTH = SCRATCHPAD_MAXIMUM_LENGTH;
  protected user: User;

  private readonly changeDetectorRef = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly scratchpadService = inject(ScratchpadService);
  private readonly userService = inject(UserService);

  public constructor() {
    this.hasLoadError = this.scratchpadService.hasLoadError;
    this.hasSaveError = this.scratchpadService.hasSaveError;
    this.isLoaded = this.scratchpadService.isLoaded;

    this.userService.stateChanged
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((state) => {
        if (state?.user) {
          this.user = state.user;

          this.hasPermissionToUpdateScratchpad = hasPermission(
            this.user.permissions,
            permissions.updateScratchpad
          );

          this.changeDetectorRef.markForCheck();
        }
      });

    this.scratchpadService
      .getContent()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((content) => {
        this.contentFormControl.setValue(content, { emitEvent: false });

        if (content || this.hasPermissionToUpdateScratchpad) {
          this.contentFormControl.enable({ emitEvent: false });
        }

        this.changeDetectorRef.markForCheck();
      });

    this.contentFormControl.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((content) => {
        this.scratchpadService.setContent(content);
      });

    this.destroyRef.onDestroy(() => {
      this.scratchpadService.save();
    });
  }

  protected onBlur() {
    this.scratchpadService.save();
  }
}
