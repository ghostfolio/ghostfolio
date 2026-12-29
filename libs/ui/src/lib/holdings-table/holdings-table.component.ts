import {
  canOpenHoldingDetail,
  getCountryCodeFromCurrency,
  getHoldingName,
  getLocale,
  getLowercase,
  isCashPosition
} from '@ghostfolio/common/helper';
import { AssetProfileIdentifier } from '@ghostfolio/common/interfaces';

import {
  CUSTOM_ELEMENTS_SCHEMA,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  input,
  model,
  output,
  viewChild
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule } from '@angular/material/dialog';
import { MatPaginator, MatPaginatorModule } from '@angular/material/paginator';
import { MatSort, MatSortModule, SortDirection } from '@angular/material/sort';
import { MatTableDataSource, MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';
import { NgxSkeletonLoaderModule } from 'ngx-skeleton-loader';

import { GfEntityLogoComponent } from '../entity-logo/entity-logo.component';
import { GfValueComponent } from '../value/value.component';
import { HoldingsTableItem } from './interfaces/interfaces';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    GfEntityLogoComponent,
    GfValueComponent,
    MatButtonModule,
    MatDialogModule,
    MatPaginatorModule,
    MatSortModule,
    MatTableModule,
    MatTooltipModule,
    NgxSkeletonLoaderModule
  ],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  selector: 'gf-holdings-table',
  styleUrls: ['./holdings-table.component.scss'],
  templateUrl: './holdings-table.component.html'
})
export class GfHoldingsTableComponent {
  public readonly hasPermissionToOpenDetails = input(true);
  public readonly hasPermissionToShowQuantities = input(true);
  public readonly hasPermissionToShowValues = input(true);
  public readonly holdings = input.required<HoldingsTableItem[] | undefined>();
  public readonly hidePerformance1DayColumn = input(false);
  public readonly hidePerformance30DaysColumn = input(false);
  public readonly hidePerformance7DaysColumn = input(false);

  public readonly locale = input(getLocale(), {
    transform: (value?: string) => {
      return value ?? getLocale();
    }
  });

  public readonly mode = input<'default' | 'simple'>('default');
  public readonly pageSize = model(Number.MAX_SAFE_INTEGER);

  public readonly holdingClicked = output<AssetProfileIdentifier>();

  protected readonly paginator = viewChild.required(MatPaginator);
  protected readonly sort = viewChild.required(MatSort);

  protected readonly dataSource = new MatTableDataSource<HoldingsTableItem>([]);

  protected readonly displayedColumns = computed(() => {
    if (this.mode() === 'simple') {
      return ['icon', 'nameWithSymbol', 'performanceInPercentage'];
    }

    const columns = ['icon', 'nameWithSymbol', 'dateOfFirstActivity'];

    if (this.hasPermissionToShowQuantities()) {
      columns.push('quantity');
    }

    if (this.hasPermissionToShowValues()) {
      columns.push('valueInBaseCurrency');
    }

    columns.push('allocationInPercentage');

    if (this.hasPermissionToShowValues()) {
      columns.push('performance');
    }

    if (!this.hidePerformance1DayColumn()) {
      columns.push('performance1DayPercent');
    }

    if (!this.hidePerformance7DaysColumn()) {
      columns.push('performance7DaysPercent');
    }

    if (!this.hidePerformance30DaysColumn()) {
      columns.push('performance30DaysPercent');
    }

    columns.push('performanceInPercentage');
    return columns;
  });

  protected readonly getHoldingName = getHoldingName;
  protected readonly isCashPosition = isCashPosition;

  protected readonly isLoading = computed(() => {
    return !this.holdings();
  });

  protected readonly sortActive = computed(() => {
    return this.mode() === 'default'
      ? 'allocationInPercentage'
      : 'assetProfile.name';
  });

  protected readonly sortDirection = computed<SortDirection>(() => {
    return this.mode() === 'default' ? 'desc' : 'asc';
  });

  public constructor() {
    this.dataSource.sortingDataAccessor = (holding, path) => {
      if (path === 'assetProfile.name') {
        return getHoldingName(holding.assetProfile).toLocaleLowerCase();
      }

      return getLowercase(holding, path) as number | string;
    };

    // Reactive data update
    effect(() => {
      this.dataSource.data = this.holdings() ?? [];
    });

    // Reactive view connection
    effect(() => {
      this.dataSource.paginator = this.paginator();
      this.dataSource.sort = this.sort();
    });
  }

  protected canShowDetails(holding: HoldingsTableItem): boolean {
    return this.hasPermissionToOpenDetails() && canOpenHoldingDetail(holding);
  }

  protected getCountryCodeForCashPosition({
    assetProfile
  }: HoldingsTableItem): string {
    return isCashPosition(assetProfile)
      ? getCountryCodeFromCurrency(assetProfile.currency)
      : '';
  }

  protected onOpenHoldingDialog({
    dataSource,
    symbol
  }: AssetProfileIdentifier) {
    this.holdingClicked.emit({ dataSource, symbol });
  }

  protected onShowAllHoldings() {
    this.pageSize.set(Number.MAX_SAFE_INTEGER);

    setTimeout(() => {
      this.dataSource.paginator = this.paginator();
    });
  }
}
