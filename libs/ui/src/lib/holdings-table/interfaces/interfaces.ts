import { PortfolioPosition } from '@ghostfolio/common/interfaces';

export interface HoldingsTableItem
  extends
    Pick<
      PortfolioPosition,
      | 'allocationInPercentage'
      | 'dateOfFirstActivity'
      | 'netPerformancePercentWithCurrencyEffect'
    >,
    Partial<
      Pick<
        PortfolioPosition,
        | 'netPerformanceWithCurrencyEffect'
        | 'performance1DayPercent'
        | 'performance30DaysPercent'
        | 'performance7DaysPercent'
        | 'quantity'
        | 'valueInBaseCurrency'
      >
    > {
  assetProfile: Omit<
    PortfolioPosition['assetProfile'],
    'assetClass' | 'assetSubClass'
  > &
    Partial<
      Pick<PortfolioPosition['assetProfile'], 'assetClass' | 'assetSubClass'>
    >;
}
