import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { FetchService } from '@ghostfolio/api/services/fetch/fetch.service';
import { RedisCacheService } from '@ghostfolio/api/services/redis-cache/redis-cache.service';
import type { MarketSentimentSource } from '@ghostfolio/common/types/fear-and-greed-index.type';

import { Injectable, Logger } from '@nestjs/common';

import {
  CnnMarketSentiment,
  parseCnnMarketSentiment
} from './cnn-market-sentiment.helper';
import { parseFearGreedFlowMarketSentiment } from './fear-greed-flow-market-sentiment.helper';

const PROVIDERS = {
  CNN: {
    cacheKey: 'market-sentiment-cnn-v1',
    parse: parseCnnMarketSentiment,
    url: 'https://production.dataviz.cnn.io/index/fearandgreed/graphdata'
  },
  FEAR_GREED_FLOW: {
    cacheKey: 'market-sentiment-fear-greed-flow-v1',
    parse: parseFearGreedFlowMarketSentiment,
    url: 'https://feargreedflow.com/api/fear-greed'
  }
} satisfies Record<
  MarketSentimentSource,
  {
    cacheKey: string;
    parse: (payload: unknown, now?: number) => CnnMarketSentiment;
    url: string;
  }
>;

const DAY = 86_400_000;
const REFRESH_INTERVAL = 30 * 60_000;
const FAILURE_INTERVAL = 5 * 60_000;
const CACHE_OPERATION_TIMEOUT = 1_000;
const MAX_RESPONSE_BYTES = 1024 * 1024;
const RETENTION = 7 * DAY;

interface CachedSentiment {
  fetchedAt: number;
  data: CnnMarketSentiment;
}

export interface MarketSentimentResult extends CnnMarketSentiment {
  source: MarketSentimentSource;
  stale: boolean;
}

@Injectable()
export class CnnMarketSentimentService {
  private readonly logger = new Logger(CnnMarketSentimentService.name);
  private readonly provider: (typeof PROVIDERS)[MarketSentimentSource];
  private readonly source: MarketSentimentSource;
  private cached?: CachedSentiment;
  private retryAfter = 0;
  private pending?: Promise<MarketSentimentResult | undefined>;

  public constructor(
    private readonly configurationService: ConfigurationService,
    private readonly fetchService: FetchService,
    private readonly redisCacheService: RedisCacheService
  ) {
    this.source = this.configurationService.getFearAndGreedSource();
    this.provider = PROVIDERS[this.source];
  }

  public async get(): Promise<MarketSentimentResult | undefined> {
    if (this.configurationService.getFearAndGreedMode() !== 'CNN') {
      return undefined;
    }

    this.pending ??= this.load();

    const pending = this.pending;

    try {
      return await pending;
    } finally {
      if (this.pending === pending) {
        this.pending = undefined;
      }
    }
  }

  private async withCacheTimeout<T>(operation: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
      return await Promise.race([
        operation,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(new Error('Market sentiment cache operation timed out'));
          }, CACHE_OPERATION_TIMEOUT);
        })
      ]);
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }

  private async readBoundedJson(response: Response): Promise<unknown> {
    if (!response.body) {
      throw new Error('Empty market sentiment response');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const chunks: string[] = [];
    let totalBytes = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();

        if (done) {
          break;
        }

        totalBytes += value.byteLength;

        if (totalBytes > MAX_RESPONSE_BYTES) {
          throw new Error('Market sentiment response exceeds maximum size');
        }

        chunks.push(decoder.decode(value, { stream: true }));
      }

      chunks.push(decoder.decode());

      return JSON.parse(chunks.join('')) as unknown;
    } catch (error) {
      // Cancellation must not delay the failure path.
      void reader.cancel().catch(() => undefined);

      throw error;
    } finally {
      reader.releaseLock();
    }
  }

  private async load(): Promise<MarketSentimentResult | undefined> {
    const now = Date.now();

    try {
      const raw = await this.withCacheTimeout(
        this.redisCacheService.get(this.provider.cacheKey)
      );

      if (raw) {
        const candidate = JSON.parse(raw) as CachedSentiment;

        if (
          Number.isFinite(candidate.fetchedAt) &&
          candidate.fetchedAt <= now &&
          candidate.fetchedAt > now - RETENTION &&
          (!this.cached || candidate.fetchedAt > this.cached.fetchedAt)
        ) {
          const validated = this.validateCachedData(candidate.data, now);
          if (
            !this.cached ||
            Date.parse(validated.updatedAt) >=
              Date.parse(this.cached.data.updatedAt)
          ) {
            this.cached = { fetchedAt: candidate.fetchedAt, data: validated };
          }
        }
      }
    } catch {
      // A cache outage must not prevent use of the last in-process result.
    }

    if (this.cached && now - this.cached.fetchedAt < REFRESH_INTERVAL) {
      return this.result(now, false);
    }

    if (now < this.retryAfter) {
      return this.result(now, true);
    }

    try {
      const response = await this.fetchService.fetch(
        this.provider.url,
        {
          headers: { Accept: 'application/json' },
          redirect: 'error',
          signal: AbortSignal.timeout(
            this.configurationService.get('REQUEST_TIMEOUT')
          )
        },
        { allowWebFetch: false }
      );

      if (!response.ok) {
        throw new Error('Market sentiment HTTP ' + response.status);
      }

      const data = this.provider.parse(
        await this.readBoundedJson(response),
        Date.now()
      );

      if (
        this.cached &&
        Date.parse(data.updatedAt) < Date.parse(this.cached.data.updatedAt)
      ) {
        throw new Error('Market sentiment timestamp regressed');
      }

      this.cached = { fetchedAt: Date.now(), data };
      this.retryAfter = 0;

      try {
        await this.withCacheTimeout(
          this.redisCacheService.set(
            this.provider.cacheKey,
            JSON.stringify(this.cached),
            RETENTION
          )
        );
      } catch {
        // The validated response is still usable in this API instance.
      }

      return this.result(Date.now(), false);
    } catch {
      this.retryAfter = Date.now() + FAILURE_INTERVAL;
      this.logger.warn(`Market sentiment unavailable (${this.source})`);

      return this.result(Date.now(), true);
    }
  }

  private validateCachedData(data: CnnMarketSentiment, now: number) {
    if (this.source === 'FEAR_GREED_FLOW') {
      const validated = parseFearGreedFlowMarketSentiment(
        {
          asOf: data.updatedAt,
          dates: data.historicalData.map(({ date }) => {
            if (!/^\d{4}-\d{2}-\d{2}T00:00:00\.000Z$/.test(date)) {
              throw new Error('Invalid cached sentiment date');
            }

            return date.slice(0, 10);
          }),
          values: data.historicalData.map(({ value }) => value)
        },
        now
      );

      if (validated.score !== data.score) {
        throw new Error('Inconsistent cached sentiment score');
      }

      return validated;
    }

    return parseCnnMarketSentiment(
      {
        fear_and_greed: { score: data.score, timestamp: data.updatedAt },
        fear_and_greed_historical: {
          data: data.historicalData.map(({ date, value }) => ({
            x: Date.parse(date),
            y: value
          }))
        }
      },
      now
    );
  }

  private result(
    now: number,
    stale: boolean
  ): MarketSentimentResult | undefined {
    if (
      !this.cached ||
      now - Date.parse(this.cached.data.updatedAt) >= RETENTION
    ) {
      return undefined;
    }

    const end = Math.floor(now / DAY) * DAY;
    const start = end - 364 * DAY;

    return {
      ...this.cached.data,
      historicalData: this.cached.data.historicalData.filter(({ date }) => {
        const timestamp = Date.parse(date);

        return timestamp >= start && timestamp <= end;
      }),
      source: this.source,
      stale: stale || now - Date.parse(this.cached.data.updatedAt) >= 3 * DAY
    };
  }
}
