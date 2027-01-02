import type { SymbolProfile } from '@ghostfolio/prisma/browser';

import type { FearAndGreedProviderMode } from '../types/fear-and-greed-index.type';
import type { MarketSentimentSummary } from './responses/market-sentiment-response.interface';
import { Statistics } from './statistics.interface';
import { SubscriptionOffer } from './subscription-offer.interface';

export interface InfoItem {
  baseCurrency: string;
  benchmarks: Partial<SymbolProfile>[];
  countriesOfSubscribers?: string[];
  currencies: string[];
  demoAuthToken?: string;
  fearAndGreedMode?: FearAndGreedProviderMode;
  sentiment?: MarketSentimentSummary | null;
  fearAndGreedStocksMarketPrice?: number;
  globalPermissions: string[];
  isDataGatheringEnabled?: string;
  isReadOnlyMode?: boolean;
  statistics?: Statistics;
  subscriptionOffer?: SubscriptionOffer;
  subscriptionOfferMax?: SubscriptionOffer;
}
