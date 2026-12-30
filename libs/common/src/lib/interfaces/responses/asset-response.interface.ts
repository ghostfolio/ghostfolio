import type { MarketData } from '@ghostfolio/prisma/browser';

import type { AdminMarketDataDetails } from '../admin-market-data-details.interface';

export interface AssetResponse extends Omit<
  AdminMarketDataDetails,
  'marketData'
> {
  // The market data item of today is not stored, thus it has no
  // createdAt and no id
  marketData: Omit<MarketData, 'createdAt' | 'id'>[];
}
