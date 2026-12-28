import { parseRequiredDate } from '@ghostfolio/api/helper/date.test-utils';
import { ActivitiesService } from '@ghostfolio/api/services/activities/activities.service';
import { DataProviderService } from '@ghostfolio/api/services/data-provider/data-provider.service';
import { ExchangeRateDataService } from '@ghostfolio/api/services/exchange-rate-data/exchange-rate-data.service';
import { MarketDataService } from '@ghostfolio/api/services/market-data/market-data.service';
import {
  activityDummyData,
  assetProfileDummyData,
  createPortfolioCalculatorFactory,
  userDummyData
} from '@ghostfolio/api/services/portfolio/calculator/portfolio-calculator-test-utils';
import { CurrentRateService } from '@ghostfolio/api/services/portfolio/current-rate.service';
import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import { PropertyService } from '@ghostfolio/api/services/property/property.service';
import { RedisCacheService } from '@ghostfolio/api/services/redis-cache/redis-cache.service';
import { PerformanceCalculationType } from '@ghostfolio/common/types/performance-calculation-type.type';

import { Big } from 'big.js';

describe('PortfolioCalculator missing exchange rate', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it.each([PerformanceCalculationType.ROAI, PerformanceCalculationType.ROI])(
    'excludes holdings without exchange rates from portfolio totals and reports an error (%s)',
    async (calculationType) => {
      jest
        .useFakeTimers()
        .setSystemTime(parseRequiredDate('2025-06-10').getTime());

      const currentRateService = new CurrentRateService(
        {} as ActivitiesService,
        {} as DataProviderService,
        {} as MarketDataService
      );
      const exchangeRateDataService = new ExchangeRateDataService(
        {} as DataProviderService,
        {} as MarketDataService,
        {} as PrismaService,
        {} as PropertyService
      );

      jest.spyOn(currentRateService, 'getValues').mockResolvedValue({
        dataProviderInfos: [],
        errors: [],
        values: [
          {
            dataSource: 'YAHOO',
            date: parseRequiredDate('2025-06-08'),
            marketPrice: 100,
            symbol: 'BBCA.JK'
          },
          {
            dataSource: 'YAHOO',
            date: parseRequiredDate('2025-06-10'),
            marketPrice: 100,
            symbol: 'BBCA.JK'
          },
          {
            dataSource: 'YAHOO',
            date: parseRequiredDate('2025-06-08'),
            marketPrice: 120,
            symbol: 'NVDA'
          },
          {
            dataSource: 'YAHOO',
            date: parseRequiredDate('2025-06-10'),
            marketPrice: 125,
            symbol: 'NVDA'
          }
        ]
      });

      jest
        .spyOn(exchangeRateDataService, 'getExchangeRatesByCurrency')
        .mockResolvedValue({
          IDRIDR: {
            '2025-06-08': 1,
            '2025-06-09': 1,
            '2025-06-10': 1
          },
          USDIDR: {}
        });

      const portfolioCalculatorFactory = createPortfolioCalculatorFactory({
        currentRateService,
        exchangeRateDataService,
        redisCacheService: {} as RedisCacheService
      });

      const portfolioCalculator = portfolioCalculatorFactory.createCalculator({
        calculationType,
        activities: [
          {
            ...activityDummyData,
            assetProfile: {
              ...assetProfileDummyData,
              currency: 'IDR',
              dataSource: 'YAHOO',
              name: 'Bank Central Asia',
              symbol: 'BBCA.JK'
            },
            date: parseRequiredDate('2025-06-08'),
            feeInAssetProfileCurrency: 0,
            feeInBaseCurrency: 0,
            quantity: 1,
            type: 'BUY',
            unitPriceInAssetProfileCurrency: 100
          },
          {
            ...activityDummyData,
            assetProfile: {
              ...assetProfileDummyData,
              currency: 'USD',
              dataSource: 'YAHOO',
              name: 'NVIDIA',
              symbol: 'NVDA'
            },
            date: parseRequiredDate('2025-06-08'),
            feeInAssetProfileCurrency: 5,
            feeInBaseCurrency: 0,
            quantity: 2,
            type: 'BUY',
            unitPriceInAssetProfileCurrency: 120
          }
        ],
        currency: 'IDR',
        usePortfolioSnapshotCache: false,
        userId: userDummyData.id
      });

      const snapshot = await portfolioCalculator.getSnapshot();

      expect(snapshot.currentValueInBaseCurrency).toEqual(new Big(100));
      expect(snapshot.historicalData.at(-1)).toMatchObject({
        netWorth: 100,
        totalInvestment: 100
      });
      expect(snapshot.totalFeesWithCurrencyEffect).toEqual(new Big(0));
      expect(snapshot.totalInvestment).toEqual(new Big(100));
      expect(snapshot.totalInvestmentWithCurrencyEffect).toEqual(new Big(100));
      expect(snapshot.hasErrors).toBe(true);
      expect(snapshot.errors).toEqual([
        {
          currency: 'USD',
          dataSource: 'YAHOO',
          reason: 'MISSING_EXCHANGE_RATE',
          symbol: 'NVDA'
        }
      ]);
      expect(snapshot.positions).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            currency: 'USD',
            dataSource: 'YAHOO',
            feeInBaseCurrency: new Big(0),
            grossPerformance: new Big(0),
            grossPerformancePercentage: new Big(10).div(240),
            grossPerformancePercentageWithCurrencyEffect: new Big(10).div(240),
            hasMissingExchangeRate: true,
            marketPrice: 125,
            marketPriceInBaseCurrency: 0,
            netPerformance: new Big(0),
            netPerformancePercentage: new Big(5).div(240),
            netPerformancePercentageWithCurrencyEffectMap:
              expect.objectContaining({
                max: new Big(5).div(240)
              }),
            netPerformanceWithCurrencyEffectMap: {},
            quantity: new Big(2),
            symbol: 'NVDA',
            valueInBaseCurrency: new Big(0)
          })
        ])
      );
    }
  );

  it('falls back to the backfilled exchange rate for fees when only an activity date was missing', async () => {
    jest
      .useFakeTimers()
      .setSystemTime(parseRequiredDate('2025-06-10').getTime());

    const currentRateService = new CurrentRateService(
      {} as ActivitiesService,
      {} as DataProviderService,
      {} as MarketDataService
    );
    const exchangeRateDataService = new ExchangeRateDataService(
      {} as DataProviderService,
      {} as MarketDataService,
      {} as PrismaService,
      {} as PropertyService
    );

    jest.spyOn(currentRateService, 'getValues').mockResolvedValue({
      dataProviderInfos: [],
      errors: [],
      values: [
        {
          dataSource: 'YAHOO',
          date: parseRequiredDate('2025-06-08'),
          marketPrice: 120,
          symbol: 'NVDA'
        },
        {
          dataSource: 'YAHOO',
          date: parseRequiredDate('2025-06-10'),
          marketPrice: 125,
          symbol: 'NVDA'
        }
      ]
    });

    jest
      .spyOn(exchangeRateDataService, 'getExchangeRatesByCurrency')
      .mockResolvedValue({
        USDIDR: {
          '2025-06-08': 16000,
          '2025-06-09': 16000,
          '2025-06-10': 16000
        }
      });

    const portfolioCalculatorFactory = createPortfolioCalculatorFactory({
      currentRateService,
      exchangeRateDataService,
      redisCacheService: {} as RedisCacheService
    });

    const portfolioCalculator = portfolioCalculatorFactory.createCalculator({
      activities: [
        {
          ...activityDummyData,
          assetProfile: {
            ...assetProfileDummyData,
            currency: 'USD',
            dataSource: 'YAHOO',
            name: 'NVIDIA',
            symbol: 'NVDA'
          },
          date: parseRequiredDate('2025-06-08'),
          feeInAssetProfileCurrency: 5,
          feeInBaseCurrency: undefined,
          quantity: 2,
          type: 'BUY',
          unitPriceInAssetProfileCurrency: 120
        }
      ],
      calculationType: PerformanceCalculationType.ROAI,
      currency: 'IDR',
      usePortfolioSnapshotCache: false,
      userId: userDummyData.id
    });

    const snapshot = await portfolioCalculator.getSnapshot();

    expect(snapshot.hasErrors).toBe(false);
    expect(snapshot.positions[0].hasMissingExchangeRate).toBeUndefined();
    expect(snapshot.positions[0].feeInBaseCurrency).toEqual(new Big(80000));
    expect(snapshot.totalFeesWithCurrencyEffect).toEqual(new Big(80000));
  });

  it('handles undefined unitPriceInAssetProfileCurrency and feeInAssetProfileCurrency without crashing', async () => {
    jest
      .useFakeTimers()
      .setSystemTime(parseRequiredDate('2025-06-10').getTime());

    const currentRateService = new CurrentRateService(
      {} as ActivitiesService,
      {} as DataProviderService,
      {} as MarketDataService
    );
    const exchangeRateDataService = new ExchangeRateDataService(
      {} as DataProviderService,
      {} as MarketDataService,
      {} as PrismaService,
      {} as PropertyService
    );

    jest.spyOn(currentRateService, 'getValues').mockResolvedValue({
      dataProviderInfos: [],
      errors: [],
      values: [
        {
          dataSource: 'YAHOO',
          date: parseRequiredDate('2025-06-08'),
          marketPrice: 120,
          symbol: 'NVDA'
        },
        {
          dataSource: 'YAHOO',
          date: parseRequiredDate('2025-06-10'),
          marketPrice: 125,
          symbol: 'NVDA'
        }
      ]
    });

    jest
      .spyOn(exchangeRateDataService, 'getExchangeRatesByCurrency')
      .mockResolvedValue({
        USDUSD: {
          '2025-06-08': 1,
          '2025-06-09': 1,
          '2025-06-10': 1
        }
      });

    const portfolioCalculatorFactory = createPortfolioCalculatorFactory({
      currentRateService,
      exchangeRateDataService,
      redisCacheService: {} as RedisCacheService
    });

    const portfolioCalculator = portfolioCalculatorFactory.createCalculator({
      activities: [
        {
          ...activityDummyData,
          assetProfile: {
            ...assetProfileDummyData,
            currency: 'USD',
            dataSource: 'YAHOO',
            name: 'NVIDIA',
            symbol: 'NVDA'
          },
          date: parseRequiredDate('2025-06-08'),
          feeInAssetProfileCurrency: undefined,
          feeInBaseCurrency: undefined,
          quantity: 2,
          type: 'BUY',
          unitPriceInAssetProfileCurrency: undefined
        }
      ],
      calculationType: PerformanceCalculationType.ROAI,
      currency: 'USD',
      usePortfolioSnapshotCache: false,
      userId: userDummyData.id
    });

    const snapshot = await portfolioCalculator.getSnapshot();

    expect(snapshot.hasErrors).toBe(true);
    expect(snapshot.positions[0].hasMissingExchangeRate).toBeUndefined();
    expect(snapshot.positions[0].quantity).toEqual(new Big(2));
  });

  it('reports missing exchange rates for user-created liabilities regardless of skipErrors and investment', async () => {
    jest
      .useFakeTimers()
      .setSystemTime(parseRequiredDate('2025-06-10').getTime());

    const currentRateService = new CurrentRateService(
      {} as ActivitiesService,
      {} as DataProviderService,
      {} as MarketDataService
    );
    const exchangeRateDataService = new ExchangeRateDataService(
      {} as DataProviderService,
      {} as MarketDataService,
      {} as PrismaService,
      {} as PropertyService
    );

    jest.spyOn(currentRateService, 'getValues').mockResolvedValue({
      dataProviderInfos: [],
      errors: [],
      values: []
    });

    jest
      .spyOn(exchangeRateDataService, 'getExchangeRatesByCurrency')
      .mockResolvedValue({ USDIDR: {} });

    const portfolioCalculatorFactory = createPortfolioCalculatorFactory({
      currentRateService,
      exchangeRateDataService,
      redisCacheService: {} as RedisCacheService
    });

    const portfolioCalculator = portfolioCalculatorFactory.createCalculator({
      activities: [
        {
          ...activityDummyData,
          assetProfile: {
            ...assetProfileDummyData,
            currency: 'USD',
            dataSource: 'MANUAL',
            name: 'Mortgage',
            symbol: '11111111-1111-4111-8111-111111111111',
            userId: userDummyData.id
          },
          date: parseRequiredDate('2025-06-08'),
          feeInAssetProfileCurrency: 0,
          feeInBaseCurrency: 0,
          quantity: 1,
          type: 'LIABILITY',
          unitPriceInAssetProfileCurrency: 500
        }
      ],
      calculationType: PerformanceCalculationType.ROAI,
      currency: 'IDR',
      usePortfolioSnapshotCache: false,
      userId: userDummyData.id
    });

    const snapshot = await portfolioCalculator.getSnapshot();

    expect(snapshot.hasErrors).toBe(true);
    expect(snapshot.errors).toEqual([
      {
        currency: 'USD',
        dataSource: 'MANUAL',
        reason: 'MISSING_EXCHANGE_RATE',
        symbol: '11111111-1111-4111-8111-111111111111'
      }
    ]);
  });

  it('does not report missing exchange rates for closed holdings', async () => {
    jest
      .useFakeTimers()
      .setSystemTime(parseRequiredDate('2025-06-10').getTime());

    const currentRateService = new CurrentRateService(
      {} as ActivitiesService,
      {} as DataProviderService,
      {} as MarketDataService
    );
    const exchangeRateDataService = new ExchangeRateDataService(
      {} as DataProviderService,
      {} as MarketDataService,
      {} as PrismaService,
      {} as PropertyService
    );

    jest.spyOn(currentRateService, 'getValues').mockResolvedValue({
      dataProviderInfos: [],
      errors: [],
      values: [
        {
          dataSource: 'YAHOO',
          date: parseRequiredDate('2025-06-08'),
          marketPrice: 120,
          symbol: 'NVDA'
        },
        {
          dataSource: 'YAHOO',
          date: parseRequiredDate('2025-06-09'),
          marketPrice: 125,
          symbol: 'NVDA'
        },
        {
          dataSource: 'YAHOO',
          date: parseRequiredDate('2025-06-10'),
          marketPrice: 125,
          symbol: 'NVDA'
        }
      ]
    });

    jest
      .spyOn(exchangeRateDataService, 'getExchangeRatesByCurrency')
      .mockResolvedValue({ USDIDR: {} });

    const portfolioCalculatorFactory = createPortfolioCalculatorFactory({
      currentRateService,
      exchangeRateDataService,
      redisCacheService: {} as RedisCacheService
    });

    const portfolioCalculator = portfolioCalculatorFactory.createCalculator({
      activities: [
        {
          ...activityDummyData,
          assetProfile: {
            ...assetProfileDummyData,
            currency: 'USD',
            dataSource: 'YAHOO',
            name: 'NVIDIA',
            symbol: 'NVDA'
          },
          date: parseRequiredDate('2025-06-08'),
          feeInAssetProfileCurrency: 0,
          feeInBaseCurrency: 0,
          quantity: 2,
          type: 'BUY',
          unitPriceInAssetProfileCurrency: 120
        },
        {
          ...activityDummyData,
          assetProfile: {
            ...assetProfileDummyData,
            currency: 'USD',
            dataSource: 'YAHOO',
            name: 'NVIDIA',
            symbol: 'NVDA'
          },
          date: parseRequiredDate('2025-06-09'),
          feeInAssetProfileCurrency: 0,
          feeInBaseCurrency: 0,
          quantity: 2,
          type: 'SELL',
          unitPriceInAssetProfileCurrency: 125
        }
      ],
      calculationType: PerformanceCalculationType.ROAI,
      currency: 'IDR',
      usePortfolioSnapshotCache: false,
      userId: userDummyData.id
    });

    const snapshot = await portfolioCalculator.getSnapshot();

    expect(snapshot.errors).toEqual([]);
  });
});
