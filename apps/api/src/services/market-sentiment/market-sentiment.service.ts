import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { RedisCacheService } from '@ghostfolio/api/services/redis-cache/redis-cache.service';
import {
  EnhancedAssetProfile,
  MarketSentiment,
  MarketSentimentAlignment,
  MarketSentimentSource,
  MarketSentimentSourceName,
  MarketSentimentTrend
} from '@ghostfolio/common/interfaces';

import { Injectable, Logger } from '@nestjs/common';
import { AssetClass, AssetSubClass, DataSource } from '@prisma/client';
import { createHash } from 'node:crypto';

type AdanosSource = 'news' | 'polymarket' | 'reddit' | 'x';

interface AdanosCompareRow {
  bullish_pct?: number | null;
  buzz_score?: number | null;
  company_name?: string | null;
  mentions?: number | null;
  ticker: string;
  trade_count?: number | null;
  trend?: string | null;
}

type SupportedWatchlistItem = Pick<
  EnhancedAssetProfile,
  'assetClass' | 'assetSubClass' | 'currency' | 'dataSource' | 'name' | 'symbol'
>;

const ADANOS_API_BASE_URL = 'https://api.adanos.com';
const ADANOS_COMPARE_LOOKBACK_DAYS = 7;
const ADANOS_MAX_TICKERS_PER_REQUEST = 10;
const SUPPORTED_SOURCES: AdanosSource[] = ['reddit', 'x', 'news', 'polymarket'];
const SOURCE_ORDER: MarketSentimentSourceName[] = [
  'REDDIT',
  'X',
  'NEWS',
  'POLYMARKET'
];

@Injectable()
export class MarketSentimentService {
  public constructor(
    private readonly configurationService: ConfigurationService,
    private readonly redisCacheService: RedisCacheService
  ) {}

  public canHandle() {
    return !!this.configurationService.get('API_KEY_ADANOS');
  }

  public async getHoldingMarketSentiment(
    assetProfile?: SupportedWatchlistItem
  ): Promise<MarketSentiment> {
    if (!assetProfile) {
      return undefined;
    }

    const [item] = await this.getWatchlistMarketSentiment([assetProfile]);

    return item?.marketSentiment;
  }

  public async getWatchlistMarketSentiment(items: SupportedWatchlistItem[]) {
    if (!this.canHandle()) {
      return [];
    }

    const supportedItems = items.filter(
      (item): item is SupportedWatchlistItem => {
        return !!item && this.isSupportedAsset(item);
      }
    );

    if (supportedItems.length === 0) {
      return [];
    }

    const tickers = [...new Set(supportedItems.map(({ symbol }) => symbol))];
    const end = new Date();
    const start = new Date(end);
    start.setUTCDate(start.getUTCDate() - ADANOS_COMPARE_LOOKBACK_DAYS + 1);
    const window = {
      from: start.toISOString().slice(0, 10),
      to: end.toISOString().slice(0, 10)
    };
    const rowsBySource = await Promise.all(
      SUPPORTED_SOURCES.map(async (source) => {
        return [
          source,
          await this.fetchRowsForSource(source, tickers, window)
        ] as const;
      })
    );

    const sentimentBySymbol = new Map<string, MarketSentiment>();

    for (const item of supportedItems) {
      const sourceMetrics: MarketSentimentSource[] = [];

      for (const [source, rows] of rowsBySource) {
        const row = rows.find(({ ticker, company_name }) => {
          return (
            ticker === item.symbol &&
            typeof company_name === 'string' &&
            company_name.trim().toLowerCase() === item.name.trim().toLowerCase()
          );
        });

        const metric = this.mapRowToSourceMetric({ row, source });

        if (metric) {
          sourceMetrics.push(metric);
        }
      }

      const marketSentiment = this.aggregateSourceMetrics(sourceMetrics);

      if (marketSentiment) {
        sentimentBySymbol.set(item.symbol, marketSentiment);
      }
    }

    return supportedItems
      .map(({ dataSource, name, symbol }) => {
        return {
          dataSource,
          marketSentiment: sentimentBySymbol.get(symbol),
          name,
          symbol
        };
      })
      .filter(({ marketSentiment }) => {
        return !!marketSentiment;
      });
  }

  private aggregateSourceMetrics(sourceMetrics: MarketSentimentSource[]) {
    if (sourceMetrics.length === 0) {
      return undefined;
    }

    const orderedSourceMetrics = [...sourceMetrics].sort((a, b) => {
      return SOURCE_ORDER.indexOf(a.source) - SOURCE_ORDER.indexOf(b.source);
    });

    const buzzValues = orderedSourceMetrics
      .map(({ buzzScore }) => buzzScore)
      .filter((value): value is number => typeof value === 'number');
    const bullishValues = orderedSourceMetrics
      .map(({ bullishPct }) => bullishPct)
      .filter((value): value is number => {
        return typeof value === 'number';
      });
    const trends = orderedSourceMetrics
      .map(({ trend }) => trend)
      .filter((trend): trend is Exclude<MarketSentimentTrend, 'MIXED'> => {
        return !!trend;
      });

    return {
      averageBullishPct:
        bullishValues.length > 0
          ? this.round(
              bullishValues.reduce((sum, value) => sum + value, 0) /
                bullishValues.length
            )
          : undefined,
      averageBuzzScore:
        buzzValues.length > 0
          ? this.round(
              buzzValues.reduce((sum, value) => sum + value, 0) /
                buzzValues.length
            )
          : undefined,
      coverage: orderedSourceMetrics.length,
      sourceAlignment: this.resolveSourceAlignment(bullishValues),
      sourceMetrics: orderedSourceMetrics,
      trend: this.resolveTrend(trends)
    } satisfies MarketSentiment;
  }

  private async fetchRowsForSource(
    source: AdanosSource,
    tickers: string[],
    window: { from: string; to: string }
  ) {
    const rows: AdanosCompareRow[] = [];

    for (
      let index = 0;
      index < tickers.length;
      index += ADANOS_MAX_TICKERS_PER_REQUEST
    ) {
      const chunk = tickers.slice(
        index,
        index + ADANOS_MAX_TICKERS_PER_REQUEST
      );
      rows.push(...(await this.fetchRowsForSourceChunk(source, chunk, window)));
    }

    return rows;
  }

  private async fetchRowsForSourceChunk(
    source: AdanosSource,
    tickers: string[],
    window: { from: string; to: string }
  ): Promise<AdanosCompareRow[]> {
    if (tickers.length === 0) {
      return [];
    }

    const cacheKey = this.getCacheKey({ source, tickers, window });
    try {
      const cached = await this.redisCacheService.get(cacheKey);
      if (cached) {
        return this.normalizeRows({ stocks: JSON.parse(cached) });
      }
    } catch {}

    const url = new URL(`${ADANOS_API_BASE_URL}/${source}/stocks/v1/compare`);
    url.searchParams.set('from', window.from);
    url.searchParams.set('to', window.to);
    url.searchParams.set('tickers', tickers.join(','));

    try {
      const response = await fetch(url, {
        headers: {
          'X-API-Key': this.configurationService.get('API_KEY_ADANOS')
        },
        signal: AbortSignal.timeout(
          this.configurationService.get('REQUEST_TIMEOUT')
        )
      });

      if (!response.ok) {
        throw new Error(`${response.status} ${response.statusText}`);
      }

      const payload = await response.json();
      const rows = this.normalizeRows(payload);

      try {
        await this.redisCacheService.set(
          cacheKey,
          JSON.stringify(rows),
          this.configurationService.get('CACHE_MARKET_SENTIMENT_TTL')
        );
      } catch {}

      return rows;
    } catch {
      Logger.warn(
        `Adanos ${source} sentiment request failed`,
        'MarketSentimentService'
      );

      return [];
    }
  }

  private getCacheKey({
    source,
    tickers,
    window
  }: {
    source: AdanosSource;
    tickers: string[];
    window: { from: string; to: string };
  }) {
    const tickersHash = createHash('sha256')
      .update(
        JSON.stringify({
          apiKey: this.configurationService.get('API_KEY_ADANOS'),
          tickers: [...tickers].sort(),
          window
        })
      )
      .digest('hex');

    return `market-sentiment-v2-${source}-${tickersHash}`;
  }

  private isSupportedAsset({
    assetClass,
    assetSubClass,
    currency,
    dataSource,
    name,
    symbol
  }: SupportedWatchlistItem) {
    return (
      assetClass === AssetClass.EQUITY &&
      assetSubClass === AssetSubClass.STOCK &&
      currency === 'USD' &&
      dataSource === DataSource.YAHOO &&
      typeof name === 'string' &&
      name.trim().length > 0 &&
      /^[A-Z][A-Z0-9]{0,9}$/.test(symbol)
    );
  }

  private mapRowToSourceMetric({
    row,
    source
  }: {
    row?: AdanosCompareRow;
    source: AdanosSource;
  }): MarketSentimentSource {
    if (!row) {
      return undefined;
    }

    const count = source === 'polymarket' ? row.trade_count : row.mentions;
    const activityCount =
      typeof count === 'number' && Number.isInteger(count) && count >= 0
        ? count
        : undefined;
    const buzzScore = this.toPercentage(row.buzz_score);

    if (!(activityCount > 0) && !(buzzScore > 0)) {
      return undefined;
    }

    return {
      activityCount,
      bullishPct: this.toPercentage(row.bullish_pct),
      buzzScore,
      source: this.toSourceName(source),
      trend: this.toTrend(row.trend)
    };
  }

  private normalizeRows(payload: unknown): AdanosCompareRow[] {
    if (
      payload &&
      typeof payload === 'object' &&
      Array.isArray((payload as { stocks?: unknown[] }).stocks)
    ) {
      return (payload as { stocks: AdanosCompareRow[] }).stocks.filter(
        (row) => {
          return (
            row && typeof row === 'object' && typeof row.ticker === 'string'
          );
        }
      );
    }

    return [];
  }

  private resolveSourceAlignment(
    bullishValues: number[]
  ): MarketSentimentAlignment {
    if (bullishValues.length === 0) {
      return undefined;
    }
    if (bullishValues.length === 1) {
      return 'SINGLE_SOURCE';
    }

    const min = Math.min(...bullishValues);
    const max = Math.max(...bullishValues);
    const hasBullishSignal = bullishValues.some((value) => value >= 55);
    const hasBearishSignal = bullishValues.some((value) => value <= 45);

    if (hasBullishSignal && hasBearishSignal && max - min >= 15) {
      return 'DIVERGENT';
    }

    if (max - min <= 10) {
      return 'ALIGNED';
    }

    return 'MIXED';
  }

  private resolveTrend(
    trends: Exclude<MarketSentimentTrend, 'MIXED'>[]
  ): MarketSentimentTrend {
    if (trends.length === 0) {
      return undefined;
    }

    return trends.every((trend) => trend === trends[0]) ? trends[0] : 'MIXED';
  }

  private round(value: number) {
    return Math.round(value * 10) / 10;
  }

  private toPercentage(value: unknown) {
    return typeof value === 'number' &&
      Number.isFinite(value) &&
      value >= 0 &&
      value <= 100
      ? this.round(value)
      : undefined;
  }

  private toSourceName(source: AdanosSource): MarketSentimentSourceName {
    switch (source) {
      case 'news':
        return 'NEWS';
      case 'polymarket':
        return 'POLYMARKET';
      case 'reddit':
        return 'REDDIT';
      case 'x':
        return 'X';
    }
  }

  private toTrend(
    trend?: string | null
  ): Exclude<MarketSentimentTrend, 'MIXED'> {
    switch (typeof trend === 'string' ? trend.toLowerCase() : undefined) {
      case 'falling':
        return 'FALLING';
      case 'rising':
        return 'RISING';
      case 'stable':
        return 'STABLE';
      default:
        return undefined;
    }
  }
}
