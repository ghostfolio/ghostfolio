import {
  Benchmark,
  DataProviderInfo,
  EnhancedAssetProfile,
  HistoricalDataItem,
  MarketSentiment
} from '@ghostfolio/common/interfaces';
import type { Tag } from '@ghostfolio/prisma/browser';

export interface PortfolioHoldingResponse {
  activitiesCount: number;
  assetProfile: Pick<
    EnhancedAssetProfile,
    | 'assetClass'
    | 'assetSubClass'
    | 'countries'
    | 'currency'
    | 'dataSource'
    | 'isin'
    | 'name'
    | 'sectors'
    | 'symbol'
    | 'userId'
  >;
  averagePrice: number;
  dataProviderInfo: DataProviderInfo;
  dateOfFirstActivity: string;
  dividendInBaseCurrency: number;
  dividendYieldPercent: number;
  dividendYieldPercentWithCurrencyEffect: number;
  feeInBaseCurrency: number;
  grossPerformance: number;
  grossPerformancePercent: number;
  grossPerformancePercentWithCurrencyEffect: number;
  grossPerformanceWithCurrencyEffect: number;
  historicalData: HistoricalDataItem[];
  investmentInBaseCurrencyWithCurrencyEffect: number;
  marketPrice: number;
  marketPriceMax: number;
  marketPriceMin: number;
  marketSentiment?: MarketSentiment;
  netPerformance: number;
  netPerformancePercent: number;
  netPerformancePercentWithCurrencyEffect: number;
  netPerformanceWithCurrencyEffect: number;
  performances: Benchmark['performances'];
  quantity: number;
  tags: Tag[];
  value: number;
}
