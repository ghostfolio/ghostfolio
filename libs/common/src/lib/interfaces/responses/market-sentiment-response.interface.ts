import type { MarketSentimentSource } from '../../types/fear-and-greed-index.type';
import type { LineChartItem } from '../line-chart-item.interface';

export interface MarketSentimentSummary {
  score: number;
  source?: MarketSentimentSource;
  updatedAt: string;
  stale: boolean;
}

export interface MarketSentimentData extends MarketSentimentSummary {
  historicalData: LineChartItem[];
}

export interface MarketSentimentResponse {
  sentiment: MarketSentimentData | null;
}
