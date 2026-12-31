import { BenchmarkService } from '@ghostfolio/api/services/benchmark/benchmark.service';
import { DataProviderService } from '@ghostfolio/api/services/data-provider/data-provider.service';
import { MarketDataService } from '@ghostfolio/api/services/market-data/market-data.service';
import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import { PropertyService } from '@ghostfolio/api/services/property/property.service';
import { DataGatheringService } from '@ghostfolio/api/services/queues/data-gathering/data-gathering.service';
import { RedisCacheService } from '@ghostfolio/api/services/redis-cache/redis-cache.service';
import { SymbolProfileService } from '@ghostfolio/api/services/symbol-profile/symbol-profile.service';
import { SubscriptionType } from '@ghostfolio/common/enums';
import { getAssetProfileIdentifier } from '@ghostfolio/common/helper';
import { UserWithSettings } from '@ghostfolio/common/types';

import { DataSource } from '@prisma/client';

import { WatchlistService } from './watchlist.service';

describe('WatchlistService', () => {
  const assetProfileIdentifier = {
    dataSource: DataSource.FINANCIAL_MODELING_PREP,
    symbol: 'AAPL'
  };

  const subscription = {
    type: SubscriptionType.Basic
  } as UserWithSettings['subscription'];

  let getLatest: jest.Mock;
  let getQuotes: jest.Mock;
  let watchlistService: WatchlistService;

  beforeEach(() => {
    getLatest = jest.fn().mockResolvedValue({ marketPrice: 150 });
    getQuotes = jest.fn().mockResolvedValue({});

    const marketDataService = {
      getLatest,
      getMax: jest.fn().mockResolvedValue({
        date: new Date('2026-12-01T00:00:00.000Z'),
        marketPrice: 200
      }),
      marketDataItems: jest.fn().mockResolvedValue([])
    } as unknown as MarketDataService;

    const symbolProfileService = {
      getSymbolProfiles: jest
        .fn()
        .mockResolvedValue([{ ...assetProfileIdentifier, name: 'Apple Inc.' }])
    } as unknown as SymbolProfileService;

    watchlistService = new WatchlistService(
      new BenchmarkService(
        {} as DataProviderService,
        marketDataService,
        {} as PrismaService,
        {} as PropertyService,
        {} as RedisCacheService,
        symbolProfileService
      ),
      {} as DataGatheringService,
      { getQuotes } as unknown as DataProviderService,
      marketDataService,
      {
        user: {
          findUnique: jest
            .fn()
            .mockResolvedValue({ watchlist: [assetProfileIdentifier] })
        }
      } as unknown as PrismaService,
      symbolProfileService
    );
  });

  describe('getWatchlistItems', () => {
    it('gets the quotes with the subscription type of the user', async () => {
      await watchlistService.getWatchlistItems({
        subscription,
        userId: 'user-id'
      });

      expect(getQuotes).toHaveBeenCalledWith({
        items: [assetProfileIdentifier],
        subscriptionType: SubscriptionType.Basic
      });
    });

    it('calculates the change from the all time high with the quote', async () => {
      getQuotes.mockResolvedValue({
        [getAssetProfileIdentifier(assetProfileIdentifier)]: {
          marketPrice: 180
        }
      });

      const [watchlistItem] = await watchlistService.getWatchlistItems({
        subscription,
        userId: 'user-id'
      });

      expect(getLatest).not.toHaveBeenCalled();
      expect(
        watchlistItem.performances.allTimeHigh.performancePercent
      ).toBeCloseTo(-0.1);
    });

    it('calculates the change from the all time high with the latest stored market price without a quote', async () => {
      const [watchlistItem] = await watchlistService.getWatchlistItems({
        subscription,
        userId: 'user-id'
      });

      expect(watchlistItem.marketCondition).toBe('BEAR_MARKET');
      expect(
        watchlistItem.performances.allTimeHigh.performancePercent
      ).toBeCloseTo(-0.25);
    });
  });
});
