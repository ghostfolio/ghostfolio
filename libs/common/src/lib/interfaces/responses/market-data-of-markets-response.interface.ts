import { SymbolItem } from '@ghostfolio/common/interfaces';

import type { MarketSentimentData } from './market-sentiment-response.interface';

export interface MarketDataOfMarketsResponse {
  sentiment?: MarketSentimentData | null;
  fearAndGreedIndex: {
    CRYPTOCURRENCIES: SymbolItem;
    STOCKS: SymbolItem;
  };
}
