import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { MarketDataService } from '@ghostfolio/api/services/market-data/market-data.service';
import { CnnMarketSentimentService } from '@ghostfolio/api/services/market-sentiment/cnn-market-sentiment.service';
import { SymbolProfileService } from '@ghostfolio/api/services/symbol-profile/symbol-profile.service';
import { SymbolService } from '@ghostfolio/api/services/symbol/symbol.service';
import { permissions } from '@ghostfolio/common/permissions';
import type { RequestWithUser } from '@ghostfolio/common/types';

import { MarketDataController } from './market-data.controller';

jest.mock(
  '@ghostfolio/api/services/market-sentiment/cnn-market-sentiment.service',
  () => ({
    CnnMarketSentimentService: class {}
  })
);

describe('MarketDataController', () => {
  let marketDataController: MarketDataController;
  let updateMany: jest.Mock;

  beforeEach(() => {
    updateMany = jest.fn().mockResolvedValue([]);

    marketDataController = new MarketDataController(
      { updateMany } as unknown as MarketDataService,
      {
        user: {
          permissions: [
            permissions.createMarketData,
            permissions.updateMarketData
          ]
        }
      } as unknown as RequestWithUser,
      {
        getSymbolProfiles: jest.fn().mockResolvedValue([{}])
      } as unknown as SymbolProfileService,
      {} as SymbolService,
      {
        getFearAndGreedMode: jest.fn().mockReturnValue('OFF')
      } as unknown as ConfigurationService,
      {
        get: jest.fn().mockResolvedValue(undefined)
      } as unknown as CnnMarketSentimentService
    );
  });

  describe('updateMarketData', () => {
    const updateMarketData = (dates: string[]) => {
      return marketDataController.updateMarketData(
        {
          marketData: dates.map((date) => {
            return { date, marketPrice: 100 };
          })
        },
        'MANUAL',
        'GF_TEST'
      );
    };

    it.each([
      ['a date', '2026-11-08'],
      ['a timestamp at midnight (UTC)', '2026-11-08T00:00:00.000Z'],
      ['a timestamp during the day', '2026-11-08T11:13:54.146Z']
    ])('stores %s at midnight (UTC)', async (_, date) => {
      await updateMarketData([date]);

      expect(updateMany.mock.calls[0][0].data).toEqual([
        {
          dataSource: 'MANUAL',
          date: new Date('2026-11-08T00:00:00.000Z'),
          marketPrice: 100,
          state: 'CLOSE',
          symbol: 'GF_TEST'
        }
      ]);
    });

    it('does not delete any item', async () => {
      await updateMarketData(['2026-11-08']);

      expect(updateMany.mock.calls[0][0]).not.toHaveProperty('whereToDelete');
    });
  });
});

describe('MarketDataController sentiment contract', () => {
  const day = 86_400_000;
  const now = Date.parse('2026-12-24T18:00:00Z');
  const end = Math.floor(now / day) * day;

  const historicalData = Array.from({ length: 366 }, (_, index) => ({
    date: new Date(end - (365 - index) * day).toISOString(),
    value: 54
  }));

  const observation = {
    historicalData,
    score: 54,
    source: 'FEAR_GREED_FLOW' as const,
    stale: false,
    updatedAt: new Date(now).toISOString()
  };

  const legacyResponse = {
    fearAndGreedIndex: {
      CRYPTOCURRENCIES: { marketPrice: 40 },
      STOCKS: { marketPrice: 50 }
    }
  };

  const get = jest.fn<Promise<typeof observation | undefined>, []>();

  const getMarketDataOfMarkets = jest.fn<
    Promise<typeof legacyResponse>,
    [{ includeHistoricalData: number }]
  >();

  const createController = (
    mode: 'CNN' | 'LEGACY' | 'OFF' = 'CNN',
    viewMode = 'DEFAULT'
  ) =>
    new MarketDataController(
      {} as MarketDataService,
      {
        user: {
          permissions: [permissions.readMarketDataOfMarkets],
          settings: { settings: { viewMode } }
        }
      } as unknown as RequestWithUser,
      {} as SymbolProfileService,
      { getMarketDataOfMarkets } as unknown as SymbolService,
      {
        getFearAndGreedMode: () => mode
      } as unknown as ConfigurationService,
      { get } as unknown as CnnMarketSentimentService
    );

  beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(now);
    get.mockReset().mockResolvedValue(observation);
    getMarketDataOfMarkets.mockReset().mockResolvedValue(legacyResponse);
  });

  afterEach(() => jest.restoreAllMocks());

  it('preserves the original contract without explicit opt-in', async () => {
    const result = await createController().getMarketDataOfMarkets(365);

    expect(result).toBe(legacyResponse);
    expect(getMarketDataOfMarkets).toHaveBeenCalledWith({
      includeHistoricalData: 365
    });
    expect(get).not.toHaveBeenCalled();
  });

  it.each(['false', '1', 'TRUE', ''])(
    'preserves the original contract for opt-in value %s',
    async (flag) => {
      expect(await createController().getMarketDataOfMarkets(30, flag)).toBe(
        legacyResponse
      );

      expect(getMarketDataOfMarkets).toHaveBeenCalledWith({
        includeHistoricalData: 30
      });
      expect(get).not.toHaveBeenCalled();
    }
  );

  it('returns the new sentiment only with explicit opt-in', async () => {
    const result = await createController().getMarketDataOfMarkets(365, 'true');

    expect(result.fearAndGreedIndex).toEqual({
      CRYPTOCURRENCIES: {},
      STOCKS: {}
    });

    expect(result.sentiment).toEqual({
      ...observation,
      historicalData: historicalData.slice(1)
    });

    expect(get).toHaveBeenCalledTimes(1);
    expect(getMarketDataOfMarkets).not.toHaveBeenCalled();
  });

  it.each([0, -1, -365])(
    'returns the current observation without history for %s days',
    async (days) => {
      const result = await createController().getMarketDataOfMarkets(
        days,
        'true'
      );

      expect(result.sentiment).toEqual({
        ...observation,
        historicalData: []
      });
    }
  );

  it.each([1, 7, 30, 365, 366, 10000])(
    'limits requested history of %s days to the allowed UTC window',
    async (days) => {
      const result = await createController().getMarketDataOfMarkets(
        days,
        'true'
      );

      const expectedDays = Math.min(days, 365);

      expect(result.sentiment?.historicalData).toEqual(
        historicalData.slice(-expectedDays)
      );

      expect(observation.historicalData).toHaveLength(366);
    }
  );

  it.each(['OFF', 'LEGACY'] as const)(
    'does not acquire CNN sentiment in %s mode',
    async (mode) => {
      const result = await createController(mode).getMarketDataOfMarkets(
        365,
        'true'
      );

      expect(result.sentiment).toBeNull();
      expect(get).not.toHaveBeenCalled();
      expect(getMarketDataOfMarkets).not.toHaveBeenCalled();
    }
  );

  it('does not acquire sentiment in Zen mode', async () => {
    const result = await createController('CNN', 'ZEN').getMarketDataOfMarkets(
      365,
      'true'
    );

    expect(result.sentiment).toBeNull();
    expect(get).not.toHaveBeenCalled();
    expect(getMarketDataOfMarkets).not.toHaveBeenCalled();
  });

  it('returns null when the provider is unavailable', async () => {
    get.mockResolvedValueOnce(undefined);

    const result = await createController().getMarketDataOfMarkets(365, 'true');

    expect(result.sentiment).toBeNull();
    expect(getMarketDataOfMarkets).not.toHaveBeenCalled();
  });

  it('preserves a zero score and stale metadata', async () => {
    get.mockResolvedValueOnce({
      ...observation,
      historicalData: [{ date: new Date(end).toISOString(), value: 0 }],
      score: 0,
      stale: true
    });

    const result = await createController().getMarketDataOfMarkets(365, 'true');

    expect(result.sentiment).toMatchObject({
      score: 0,
      source: 'FEAR_GREED_FLOW',
      stale: true,
      updatedAt: observation.updatedAt,
      historicalData: [{ date: new Date(end).toISOString(), value: 0 }]
    });
  });
});
