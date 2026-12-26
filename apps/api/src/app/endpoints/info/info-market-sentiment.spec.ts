import { BenchmarkService } from '@ghostfolio/api/services/benchmark/benchmark.service';
import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { DataProviderService } from '@ghostfolio/api/services/data-provider/data-provider.service';
import { ExchangeRateDataService } from '@ghostfolio/api/services/exchange-rate-data/exchange-rate-data.service';
import { MarketDataService } from '@ghostfolio/api/services/market-data/market-data.service';
import { CnnMarketSentimentService } from '@ghostfolio/api/services/market-sentiment/cnn-market-sentiment.service';
import { PropertyService } from '@ghostfolio/api/services/property/property.service';
import { RedisCacheService } from '@ghostfolio/api/services/redis-cache/redis-cache.service';
import { SubscriptionService } from '@ghostfolio/api/services/subscription/subscription.service';
import { UserService } from '@ghostfolio/api/services/user/user.service';
import { permissions } from '@ghostfolio/common/permissions';

import { JwtService } from '@nestjs/jwt';

import { InfoController } from './info.controller';
import { InfoService } from './info.service';

jest.mock(
  '@ghostfolio/api/services/market-sentiment/cnn-market-sentiment.service',
  () => ({
    CnnMarketSentimentService: jest.fn()
  })
);

jest.mock('@ghostfolio/api/services/fetch/fetch.service', () => ({
  FetchService: jest.fn()
}));

describe('Info market sentiment contract', () => {
  const observation = {
    historicalData: [
      {
        date: '2026-12-24T00:00:00.000Z',
        value: 54.3
      }
    ],
    score: 54.3,
    source: 'FEAR_GREED_FLOW' as const,
    stale: false,
    updatedAt: '2026-12-24T18:00:00.000Z'
  };

  const summary = {
    score: observation.score,
    source: observation.source,
    stale: observation.stale,
    updatedAt: observation.updatedAt
  };

  let mode: 'CNN' | 'LEGACY' | 'OFF';
  let featureEnabled: boolean;
  let service: InfoService;
  let controller: InfoController;

  const getSentiment = jest.fn<Promise<typeof observation | undefined>, []>();

  const getLatest = jest.fn<Promise<{ marketPrice: number }>, [unknown]>();

  const getBenchmarkAssetProfiles = jest.fn();
  const getByKey = jest.fn();
  const getCurrencies = jest.fn();
  const getSubscriptionOffer = jest.fn();
  const isUserSignupEnabled = jest.fn();
  const getLegacyDataSource = jest.fn();

  beforeEach(() => {
    mode = 'CNN';
    featureEnabled = true;

    getSentiment.mockReset().mockResolvedValue(observation);

    getLatest.mockReset().mockResolvedValue({
      marketPrice: 42
    });

    getBenchmarkAssetProfiles.mockReset().mockResolvedValue([]);

    getByKey.mockReset().mockResolvedValue(undefined);

    getCurrencies.mockReset().mockReturnValue(['EUR', 'USD']);

    getSubscriptionOffer.mockReset().mockResolvedValue(undefined);

    isUserSignupEnabled.mockReset().mockResolvedValue(false);

    getLegacyDataSource.mockReset().mockReturnValue('GHOSTFOLIO');

    service = new InfoService(
      {
        getBenchmarkAssetProfiles
      } as unknown as BenchmarkService,
      {
        get: getSentiment
      } as unknown as CnnMarketSentimentService,
      {
        get: (key: string) =>
          key === 'ENABLE_FEATURE_FEAR_AND_GREED_INDEX' && featureEnabled,
        getFearAndGreedMode: () => mode
      } as unknown as ConfigurationService,
      {
        getDataSourceForFearAndGreedIndexStocks: getLegacyDataSource
      } as unknown as DataProviderService,
      {
        getCurrencies
      } as unknown as ExchangeRateDataService,
      {} as JwtService,
      {
        getLatest
      } as unknown as MarketDataService,
      {
        getByKey,
        isUserSignupEnabled
      } as unknown as PropertyService,
      {} as RedisCacheService,
      {
        getSubscriptionOffer
      } as unknown as SubscriptionService,
      {} as UserService
    );

    controller = new InfoController(service);
  });

  it('does not acquire sentiment during ordinary Info requests', async () => {
    const result = await controller.getInfo();

    expect(result).not.toHaveProperty('sentiment');
    expect(getSentiment).not.toHaveBeenCalled();

    expect(result.fearAndGreedMode).toBe('CNN');

    expect(result.globalPermissions).toContain(
      permissions.enableFearAndGreedIndex
    );
  });

  it.each(['false', '1', 'TRUE', ''])(
    'does not acquire sentiment for opt-in value %s',
    async (flag) => {
      const result = await controller.getInfo(flag);

      expect(result).not.toHaveProperty('sentiment');
      expect(getSentiment).not.toHaveBeenCalled();
    }
  );

  it('returns only the summary for explicit opt-in', async () => {
    const result = await controller.getInfo('true');

    expect(result.sentiment).toEqual(summary);

    expect(result.sentiment).not.toHaveProperty('historicalData');

    expect(getSentiment).toHaveBeenCalledTimes(1);

    expect(observation.historicalData).toHaveLength(1);
  });

  it.each(['OFF', 'LEGACY'] as const)(
    'does not acquire CNN sentiment in %s mode',
    async (inactiveMode) => {
      mode = inactiveMode;
      featureEnabled = inactiveMode === 'LEGACY';

      const result = await controller.getInfo('true');

      expect(result.sentiment).toBeNull();

      expect(getSentiment).not.toHaveBeenCalled();

      expect(result.fearAndGreedMode).toBe(inactiveMode);
    }
  );

  it('returns null when the provider is unavailable', async () => {
    getSentiment.mockResolvedValueOnce(undefined);

    const result = await controller.getInfo('true');

    expect(result.sentiment).toBeNull();

    expect(result.fearAndGreedStocksMarketPrice).toBe(42);
  });

  it('preserves a zero score and stale metadata', async () => {
    getSentiment.mockResolvedValueOnce({
      ...observation,
      historicalData: [
        {
          date: '2026-12-24T00:00:00.000Z',
          value: 0
        }
      ],
      score: 0,
      stale: true
    });

    const result = await controller.getInfo('true');

    expect(result.sentiment).toEqual({
      ...summary,
      score: 0,
      stale: true
    });
  });

  it('preserves the original local Legacy score for existing clients', async () => {
    const ordinary = await controller.getInfo();

    const optedIn = await controller.getInfo('true');

    expect(ordinary.fearAndGreedStocksMarketPrice).toBe(42);
    expect(optedIn.fearAndGreedStocksMarketPrice).toBe(42);

    expect(getLatest).toHaveBeenCalledTimes(2);

    expect(optedIn.sentiment?.score).toBe(54.3);
  });

  it('preserves the Legacy score in Legacy mode without acquiring CNN', async () => {
    mode = 'LEGACY';

    const result = await controller.getInfo();

    expect(result.fearAndGreedStocksMarketPrice).toBe(42);

    expect(result.globalPermissions).toContain(
      permissions.enableFearAndGreedIndex
    );

    expect(result).not.toHaveProperty('sentiment');

    expect(getSentiment).not.toHaveBeenCalled();
  });

  it('does not read the Legacy score when the feature is disabled', async () => {
    mode = 'OFF';
    featureEnabled = false;

    const result = await controller.getInfo('true');

    expect(result.fearAndGreedStocksMarketPrice).toBeUndefined();

    expect(result.globalPermissions).not.toContain(
      permissions.enableFearAndGreedIndex
    );

    expect(result.sentiment).toBeNull();

    expect(getLatest).not.toHaveBeenCalled();

    expect(getSentiment).not.toHaveBeenCalled();
  });

  it('preserves unrelated Info fields when sentiment is requested', async () => {
    const ordinary = await controller.getInfo();

    const optedIn = await controller.getInfo('true');

    expect(optedIn).toEqual({
      ...ordinary,
      sentiment: summary
    });
  });
});
