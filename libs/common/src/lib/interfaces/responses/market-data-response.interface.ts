import type { MarketData } from '@ghostfolio/prisma/browser';

export interface MarketDataResponse extends Pick<
  MarketData,
  | 'createdAt'
  | 'dataSource'
  | 'date'
  | 'id'
  | 'isCarriedForward'
  | 'marketPrice'
  | 'state'
  | 'symbol'
> {}
