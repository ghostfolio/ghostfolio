import { PortfolioPosition } from '@ghostfolio/common/interfaces';
import type { AssetClass, AssetSubClass } from '@ghostfolio/prisma/browser';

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
        'netPerformanceWithCurrencyEffect' | 'quantity' | 'valueInBaseCurrency'
      >
    > {
  assetProfile: Omit<
    PortfolioPosition['assetProfile'],
    'assetClass' | 'assetSubClass'
  > & {
    assetClass?: AssetClass;
    assetSubClass?: AssetSubClass;
  };
}
