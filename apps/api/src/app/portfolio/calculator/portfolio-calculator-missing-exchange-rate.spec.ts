import {
  activityDummyData,
  assetProfileDummyData,
  createPortfolioCalculatorFactory,
  userDummyData
} from '@ghostfolio/api/app/portfolio/calculator/portfolio-calculator-test-utils';
import { CurrentRateService } from '@ghostfolio/api/app/portfolio/current-rate.service';
import { parseRequiredDate } from '@ghostfolio/api/helper/date.test-utils';
import { ActivitiesService } from '@ghostfolio/api/services/activities/activities.service';
import { DataProviderService } from '@ghostfolio/api/services/data-provider/data-provider.service';
import { ExchangeRateDataService } from '@ghostfolio/api/services/exchange-rate-data/exchange-rate-data.service';
import { MarketDataService } from '@ghostfolio/api/services/market-data/market-data.service';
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
    'reports an error while keeping totals and holding performance when a currency pair has no exchange rates (%s)',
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
        .mockResolvedValue({ USDIDR: {} });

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

      expect(snapshot.currentValueInBaseCurrency).toEqual(new Big(250));
      expect(snapshot.historicalData.at(-1)).toMatchObject({
        netWorth: 250,
        totalInvestment: 240
      });
      expect(snapshot.totalInvestment).toEqual(new Big(240));
      expect(snapshot.hasErrors).toBe(true);
      expect(snapshot.errors).toEqual([
        { dataSource: 'YAHOO', symbol: 'NVDA' }
      ]);
      expect(snapshot.positions).toEqual([
        expect.objectContaining({
          currency: 'USD',
          dataSource: 'YAHOO',
          grossPerformance: new Big(10),
          hasMissingExchangeRate: true,
          marketPrice: 125,
          netPerformance: new Big(5),
          netPerformanceWithCurrencyEffectMap: expect.objectContaining({
            max: new Big(5)
          }),
          quantity: new Big(2),
          symbol: 'NVDA'
        })
      ]);
    }
  );
});
