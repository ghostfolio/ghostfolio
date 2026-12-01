import { PublicService } from '@ghostfolio/api/app/endpoints/public/public.service';
import { WatchlistService } from '@ghostfolio/api/app/endpoints/watchlist/watchlist.service';
import { PortfolioService } from '@ghostfolio/api/app/portfolio/portfolio.service';
import { UserService } from '@ghostfolio/api/services/user/user.service';

import { AssetClass, AssetSubClass, DataSource } from '@prisma/client';
import { Big } from 'big.js';

import { MarketSentimentService } from './market-sentiment.service';

describe('market sentiment callers and credential boundary', () => {
  const key = 'synthetic-private-adanos-fixture';
  const profile = {
    assetClass: AssetClass.EQUITY,
    assetSubClass: AssetSubClass.STOCK,
    currency: 'USD',
    dataSource: DataSource.YAHOO,
    name: 'Synthetic Corporation',
    symbol: 'SYN'
  };
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.useRealTimers();
  });

  it('only adds optional sentiment to the native watchlist response', async () => {
    let enabled = false;
    const configuration = {
      get: (name: string) =>
        name === 'API_KEY_ADANOS' ? (enabled ? key : '') : 1000
    };
    const sentiment = new MarketSentimentService(
      configuration as never,
      {
        get: async () => undefined,
        set: async () => undefined
      } as never
    );
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        stocks: [
          {
            ticker: 'SYN',
            company_name: 'Synthetic Corporation',
            mentions: 2,
            trade_count: 3,
            buzz_score: 25
          }
        ]
      })
    });
    const service = new WatchlistService(
      {
        getBenchmarkTrends: async () => ({ trend50d: 'UP', trend200d: 'DOWN' }),
        calculateChangeInPercentage: () => -0.2,
        getMarketCondition: () => 'NEUTRAL_MARKET',
        getPerformancePercentFromAllTimeHigh: () => -0.2
      } as never,
      null,
      {
        getQuotes: async () => ({ 'YAHOO-SYN': { marketPrice: 80 } })
      } as never,
      sentiment,
      {
        getMax: async () => ({ marketPrice: 100, date: new Date('2026-01-01') })
      } as never,
      {
        user: {
          findUnique: async () => ({
            watchlist: [
              profile,
              { dataSource: DataSource.MANUAL, symbol: 'SYN' }
            ]
          })
        }
      } as never,
      { getSymbolProfiles: async () => [profile] } as never
    );
    const disabled = await service.getWatchlistItems('synthetic-user');
    expect(global.fetch).not.toHaveBeenCalled();
    enabled = true;
    const enabledResult = await service.getWatchlistItems('synthetic-user');
    expect(
      enabledResult.find(({ dataSource }) => dataSource === DataSource.YAHOO)
        .marketSentiment.coverage
    ).toBe(4);
    expect(
      enabledResult.find(({ dataSource }) => dataSource === DataSource.MANUAL)
        .marketSentiment
    ).toBeUndefined();
    expect(
      enabledResult.map((item) => ({ ...item, marketSentiment: undefined }))
    ).toEqual(
      disabled.map((item) => ({ ...item, marketSentiment: undefined }))
    );
    expect(JSON.stringify(enabledResult)).not.toContain(key);
  });

  it('does not place the configured credential in user or settings responses', async () => {
    const prisma = {
      access: { findMany: async () => [] },
      account: { findMany: async () => [] },
      order: { groupBy: async () => [] },
      settings: {
        upsert: async ({ update }) => ({ settings: update.settings })
      }
    };
    const service = new UserService(
      null,
      {
        get: (name: string) => (name === 'API_KEY_ADANOS' ? key : false)
      } as never,
      null,
      null,
      prisma as never,
      { getByKey: async () => undefined } as never,
      null,
      { getTagsForUser: async () => [] } as never,
      null
    );
    const response = await service.getUser({
      scopes: [],
      user: {
        id: 'synthetic-user',
        permissions: [],
        settings: { settings: { baseCurrency: 'USD', locale: 'de-CH' } }
      } as never
    });
    expect(response.settings).toEqual({ baseCurrency: 'USD', locale: 'de-CH' });
    const settings = await service.updateUserSetting({
      userId: 'synthetic-user',
      userSettings: { baseCurrency: 'EUR', locale: 'de-CH' },
      emitPortfolioChangedEvent: false
    });
    expect(settings).toEqual({ baseCurrency: 'EUR', locale: 'de-CH' });
    expect(JSON.stringify({ response, settings })).not.toContain(key);
  });

  it('only adds the overlay to holding detail and preserves native prices and values', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-01T12:00:00Z'));
    let enabled = false;
    const sentiment = new MarketSentimentService(
      {
        get: (name: string) =>
          name === 'API_KEY_ADANOS' ? (enabled ? key : '') : 1000
      } as never,
      { get: async () => undefined, set: async () => undefined } as never
    );
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        stocks: [
          {
            ticker: 'SYN',
            company_name: 'Synthetic Corporation',
            mentions: 2,
            trade_count: 3,
            buzz_score: 25
          }
        ]
      })
    });
    const position = {
      ...profile,
      activitiesCount: 1,
      averagePrice: new Big(10),
      dateOfFirstActivity: '2026-01-01',
      dividendInBaseCurrency: new Big(0),
      dividendYieldPercent: new Big(0),
      dividendYieldPercentWithCurrencyEffect: new Big(0),
      feeInBaseCurrency: new Big(0),
      marketPrice: 12,
      quantity: new Big(2),
      tags: []
    };
    const service = new PortfolioService(
      null,
      null,
      {
        getActivitiesForPortfolioCalculator: async () => ({
          activities: [
            {
              assetProfile: profile,
              date: new Date('2026-01-01'),
              quantity: 2,
              unitPriceInAssetProfileCurrency: 10
            }
          ]
        })
      } as never,
      { calculateChangeInPercentage: () => -0.2 } as never,
      {
        createCalculator: () => ({
          getHoldingBalancesByDate: () => [],
          getSnapshot: async () => ({ positions: [position] })
        })
      } as never,
      null,
      {
        getHistorical: async () => ({}),
        getDataProvider: () => ({
          getDataProviderInfo: () => ({ name: 'Synthetic price provider' })
        })
      } as never,
      { toCurrency: (value: number) => value } as never,
      null,
      sentiment,
      null,
      null,
      { getSymbolProfiles: async () => [profile] } as never,
      {
        user: async () => ({ settings: { settings: { baseCurrency: 'USD' } } })
      } as never
    );
    const disabled = await service.getHolding({
      dataSource: DataSource.YAHOO,
      symbol: 'SYN',
      userId: 'synthetic-user'
    });
    expect(global.fetch).not.toHaveBeenCalled();
    enabled = true;
    const enriched = await service.getHolding({
      dataSource: DataSource.YAHOO,
      symbol: 'SYN',
      userId: 'synthetic-user'
    });
    expect(enriched.marketSentiment.coverage).toBe(4);
    expect({ ...enriched, marketSentiment: undefined }).toEqual(disabled);
    expect(enriched.performances.allTimeHigh.date).toEqual(
      new Date('2026-12-01T12:00:00Z')
    );
    expect(enriched).toMatchObject({
      marketPrice: 12,
      quantity: 2,
      value: 24,
      averagePrice: 10,
      assetProfile: { symbol: 'SYN', name: 'Synthetic Corporation' }
    });
    expect(JSON.stringify(enriched)).not.toContain(key);
  });

  it.each([false, true])(
    'does not expose credentials or settings through public sharing with subscription=%s',
    async (subscription) => {
      const service = new PublicService(
        {
          access: async () => ({
            userId: 'synthetic-user',
            settings: {},
            alias: 'Synthetic'
          }),
          isExpired: () => false,
          updateLastUsedAt: async () => undefined
        } as never,
        { getActivities: async () => ({ activities: [] }) } as never,
        {
          get: (name: string) =>
            name === 'API_KEY_ADANOS' ? key : subscription
        } as never,
        { toCurrency: (value: number) => value } as never,
        {
          getDetails: async () => ({
            holdings: [
              {
                assetProfile: profile,
                marketPrice: 10,
                quantity: 2,
                valueInBaseCurrency: 20
              }
            ],
            markets: {}
          }),
          getPerformance: async () => ({
            performance: { netPerformancePercentageWithCurrencyEffect: 0.1 }
          })
        } as never,
        {
          user: async () => ({
            id: 'synthetic-user',
            settings: { settings: { baseCurrency: 'USD' } }
          })
        } as never
      );
      const response = await service.getPublicPortfolio('synthetic-share');
      expect(response.holdings[0].assetProfile.symbol).toBe('SYN');
      expect(response.holdings[0].allocationInPercentage).toBe(1);
      expect(Object.keys(response)).not.toContain('settings');
      expect(JSON.stringify(response)).not.toContain(key);
    }
  );
});
