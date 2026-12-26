import { DataProviderService } from '@ghostfolio/api/services/data-provider/data-provider.service';
import { MarketDataService } from '@ghostfolio/api/services/market-data/market-data.service';
import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import { PropertyService } from '@ghostfolio/api/services/property/property.service';
import { RedisCacheService } from '@ghostfolio/api/services/redis-cache/redis-cache.service';
import { SymbolProfileService } from '@ghostfolio/api/services/symbol-profile/symbol-profile.service';
import { PROPERTY_BENCHMARKS } from '@ghostfolio/common/config';

import { DataSource } from '@prisma/client';

import { BenchmarkService } from './benchmark.service';

describe('BenchmarkService', () => {
  let benchmarkService: BenchmarkService;
  let marketDataItems: jest.Mock;
  let findFirst: jest.Mock;
  let getByKey: jest.Mock;
  let put: jest.Mock;
  let remove: jest.Mock;

  beforeEach(() => {
    marketDataItems = jest.fn();
    findFirst = jest.fn();
    getByKey = jest.fn();
    put = jest.fn().mockResolvedValue(undefined);
    remove = jest.fn().mockResolvedValue(true);

    benchmarkService = new BenchmarkService(
      {} as DataProviderService,
      { marketDataItems } as unknown as MarketDataService,
      { symbolProfile: { findFirst } } as unknown as PrismaService,
      { getByKey, put } as unknown as PropertyService,
      { remove } as unknown as RedisCacheService,
      {} as SymbolProfileService
    );
  });

  it('calculateChangeInPercentage', async () => {
    expect(benchmarkService.calculateChangeInPercentage(1, 2)).toEqual(1);
    expect(benchmarkService.calculateChangeInPercentage(2, 2)).toEqual(0);
    expect(benchmarkService.calculateChangeInPercentage(2, 1)).toEqual(-0.5);
  });

  it('getMarketCondition', async () => {
    expect(benchmarkService.getMarketCondition(0)).toEqual('ALL_TIME_HIGH');
    expect(benchmarkService.getMarketCondition(-5.90736454893e-9)).toEqual(
      'ALL_TIME_HIGH'
    );
    expect(benchmarkService.getMarketCondition(-0.1)).toEqual('NEUTRAL_MARKET');
    expect(benchmarkService.getMarketCondition(-0.19996)).toEqual(
      'BEAR_MARKET'
    );
    expect(benchmarkService.getMarketCondition(-0.2)).toEqual('BEAR_MARKET');
  });

  it('getPerformancePercentFromAllTimeHigh', async () => {
    expect(benchmarkService.getPerformancePercentFromAllTimeHigh(0.1)).toEqual(
      0
    );
    expect(benchmarkService.getPerformancePercentFromAllTimeHigh(0)).toEqual(0);
    expect(benchmarkService.getPerformancePercentFromAllTimeHigh(-0.1)).toEqual(
      -0.1
    );
  });

  describe('getBenchmarkTrends', () => {
    const day = 24 * 60 * 60 * 1000;

    function mockHistoricalData(
      now: string,
      count = 400,
      trend = 'UP',
      carryForward = false
    ) {
      jest.useFakeTimers();
      jest.setSystemTime(new Date(now));

      const today = new Date(now);
      today.setUTCHours(0, 0, 0, 0);

      const historicalData = Array.from({ length: count }, (_, index) => {
        const date = new Date(today.getTime() - (index + 1) * day);

        const weekday = date.getUTCDay();
        const carriedDays = carryForward
          ? weekday === 6
            ? 1
            : weekday === 0
              ? 2
              : 0
          : 0;

        const priceIndex = index + carriedDays;

        return {
          date,
          isCarriedForward: carriedDays > 0,
          marketPrice:
            trend === 'NEUTRAL'
              ? 100
              : trend === 'DOWN'
                ? 1 + priceIndex
                : 1000 - priceIndex
        };
      });

      marketDataItems.mockImplementation(async ({ where }) => {
        return historicalData.filter(({ date }) => {
          return (
            date >= where.date.gte && (!where.date.lt || date < where.date.lt)
          );
        });
      });

      return today;
    }

    afterEach(() => {
      jest.useRealTimers();
    });

    it.each([
      '2026-12-26T00:00:00.000Z',
      '2026-12-26T12:00:00.000Z',
      '2026-03-29T12:00:00.000Z',
      '2026-10-25T12:00:00.000Z',
      '2026-03-08T12:00:00.000Z',
      '2026-11-01T12:00:00.000Z'
    ])(
      'calculates both trends with 400 complete UTC days at %s',
      async (now) => {
        const today = mockHistoricalData(now);

        const result = await benchmarkService.getBenchmarkTrends({
          dataSource: DataSource.YAHOO,
          symbol: '^GSPC'
        });

        expect(marketDataItems).toHaveBeenCalledWith(
          expect.objectContaining({
            orderBy: { date: 'desc' },
            where: expect.objectContaining({
              dataSource: DataSource.YAHOO,
              symbol: '^GSPC',
              date: expect.objectContaining({
                gte: new Date(today.getTime() - 400 * day)
              })
            })
          })
        );

        expect(result).toEqual({
          trend50d: 'UP',
          trend200d: 'UP'
        });
      }
    );

    it.each([
      {
        count: 400,
        trend: 'DOWN',
        carryForward: false,
        expected50d: 'DOWN',
        expected200d: 'DOWN'
      },
      {
        count: 400,
        trend: 'NEUTRAL',
        carryForward: false,
        expected50d: 'NEUTRAL',
        expected200d: 'NEUTRAL'
      },
      {
        count: 399,
        trend: 'UP',
        carryForward: false,
        expected50d: 'UP',
        expected200d: 'UNKNOWN'
      },
      {
        count: 99,
        trend: 'UP',
        carryForward: false,
        expected50d: 'UNKNOWN',
        expected200d: 'UNKNOWN'
      },
      {
        count: 400,
        trend: 'UP',
        carryForward: true,
        expected50d: 'UP',
        expected200d: 'UP'
      }
    ])(
      'preserves trend calculation with $count observations, $trend trend and carryForward=$carryForward',
      async ({ count, trend, carryForward, expected50d, expected200d }) => {
        mockHistoricalData(
          '2026-12-26T12:00:00.000Z',
          count,
          trend,
          carryForward
        );

        const result = await benchmarkService.getBenchmarkTrends({
          dataSource: DataSource.YAHOO,
          symbol: '^GSPC'
        });

        expect(result).toEqual({
          trend50d: expected50d,
          trend200d: expected200d
        });
      }
    );
  });

  describe('addBenchmark', () => {
    it('stores the benchmark and removes the cached benchmarks', async () => {
      findFirst.mockResolvedValue({ id: 'profile-id', name: 'S&P 500' });
      getByKey.mockResolvedValue([{ symbolProfileId: 'other-profile-id' }]);

      await benchmarkService.addBenchmark({
        dataSource: DataSource.YAHOO,
        symbol: '^GSPC'
      });

      expect(put).toHaveBeenCalledWith({
        key: PROPERTY_BENCHMARKS,
        value: JSON.stringify([
          { symbolProfileId: 'other-profile-id' },
          { symbolProfileId: 'profile-id' }
        ])
      });
      expect(remove).toHaveBeenCalledWith('BENCHMARKS');
      expect(put.mock.invocationCallOrder[0]).toBeLessThan(
        remove.mock.invocationCallOrder[0]
      );
    });

    it('keeps the cached benchmarks if the asset profile is not found', async () => {
      findFirst.mockResolvedValue(null);

      const result = await benchmarkService.addBenchmark({
        dataSource: DataSource.YAHOO,
        symbol: '^GSPC'
      });

      expect(result).toBeNull();
      expect(put).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
    });
  });

  describe('deleteBenchmark', () => {
    it('stores the remaining benchmarks and removes the cached benchmarks', async () => {
      findFirst.mockResolvedValue({ id: 'profile-id', name: 'S&P 500' });
      getByKey.mockResolvedValue([
        { symbolProfileId: 'other-profile-id' },
        { symbolProfileId: 'profile-id' }
      ]);

      await benchmarkService.deleteBenchmark({
        dataSource: DataSource.YAHOO,
        symbol: '^GSPC'
      });

      expect(put).toHaveBeenCalledWith({
        key: PROPERTY_BENCHMARKS,
        value: JSON.stringify([{ symbolProfileId: 'other-profile-id' }])
      });
      expect(remove).toHaveBeenCalledWith('BENCHMARKS');
      expect(put.mock.invocationCallOrder[0]).toBeLessThan(
        remove.mock.invocationCallOrder[0]
      );
    });

    it('keeps the cached benchmarks if the asset profile is not found', async () => {
      findFirst.mockResolvedValue(null);

      const result = await benchmarkService.deleteBenchmark({
        dataSource: DataSource.YAHOO,
        symbol: '^GSPC'
      });

      expect(result).toBeNull();
      expect(put).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
    });
  });
});
