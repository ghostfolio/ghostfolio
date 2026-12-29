import { parseRequiredDate } from '@ghostfolio/api/helper/date.test-utils';
import {
  activityDummyData,
  assetProfileDummyData,
  createPortfolioCalculatorFactory,
  userDummyData
} from '@ghostfolio/api/services/portfolio/calculator/portfolio-calculator-test-utils';
import { PortfolioCalculatorFactory } from '@ghostfolio/api/services/portfolio/calculator/portfolio-calculator.factory';
import { CurrentRateServiceMock } from '@ghostfolio/api/services/portfolio/current-rate.service.mock';
import { PortfolioSnapshotServiceMock } from '@ghostfolio/api/services/queues/portfolio-snapshot/portfolio-snapshot.service.mock';
import { RedisCacheServiceMock } from '@ghostfolio/api/services/redis-cache/redis-cache.service.mock';
import { Activity } from '@ghostfolio/common/interfaces';
import { PerformanceCalculationType } from '@ghostfolio/common/types/performance-calculation-type.type';

jest.mock('@ghostfolio/api/services/portfolio/current-rate.service', () => {
  return {
    CurrentRateService: jest.fn().mockImplementation(() => {
      return CurrentRateServiceMock;
    })
  };
});

jest.mock(
  '@ghostfolio/api/services/queues/portfolio-snapshot/portfolio-snapshot.service',
  () => {
    return {
      PortfolioSnapshotService: jest.fn().mockImplementation(() => {
        return PortfolioSnapshotServiceMock;
      })
    };
  }
);

jest.mock('@ghostfolio/api/services/redis-cache/redis-cache.service', () => {
  return {
    RedisCacheService: jest.fn().mockImplementation(() => {
      return RedisCacheServiceMock;
    })
  };
});

describe('PortfolioCalculator', () => {
  let portfolioCalculatorFactory: PortfolioCalculatorFactory;

  beforeEach(() => {
    PortfolioSnapshotServiceMock.reset();
    RedisCacheServiceMock.reset();

    portfolioCalculatorFactory = createPortfolioCalculatorFactory();
  });

  describe('get current positions', () => {
    it('with MANUAL buy before the first known market price', async () => {
      jest
        .useFakeTimers()
        .setSystemTime(parseRequiredDate('2022-01-31').getTime());

      const activities: Activity[] = [
        {
          ...activityDummyData,
          assetProfile: {
            ...assetProfileDummyData,
            currency: 'USD',
            dataSource: 'MANUAL',
            name: 'Private Investment',
            symbol: '55196015-1365-4560-aa60-8751ae6d18f8'
          },
          date: parseRequiredDate('2021-01-01'),
          feeInAssetProfileCurrency: 0,
          feeInBaseCurrency: 0,
          quantity: 1,
          type: 'BUY',
          unitPriceInAssetProfileCurrency: 100
        }
      ];

      const portfolioCalculator = portfolioCalculatorFactory.createCalculator({
        activities,
        calculationType: PerformanceCalculationType.ROAI,
        currency: 'USD',
        userId: userDummyData.id
      });

      const portfolioSnapshot = await portfolioCalculator.computeSnapshot();

      const historicalDataByDate = Object.fromEntries(
        portfolioSnapshot.historicalData.map((historicalDataItem) => {
          return [historicalDataItem.date, historicalDataItem];
        })
      );

      /**
       * The only known market price is on 2022-01-31. The chart dates before it
       * must not be valued with a future price, hence they use the unit price
       * of the activity: 100
       */
      expect(historicalDataByDate['2021-01-01']).toMatchObject({
        netPerformance: 0, // 1 * (100 - 100) = 0
        netPerformanceInPercentage: 0,
        totalInvestment: 100,
        value: 100 // 1 * 100 = 100
      });

      expect(historicalDataByDate['2022-01-30']).toMatchObject({
        netPerformance: 0, // 1 * (100 - 100) = 0
        netPerformanceInPercentage: 0,
        totalInvestment: 100,
        value: 100 // 1 * 100 = 100
      });

      /**
       * Closing price on 2022-01-31: 3000
       */
      expect(portfolioSnapshot.historicalData.at(-1)).toMatchObject({
        date: '2022-01-31',
        netPerformance: 2900, // 1 * (3000 - 100) = 2900
        netPerformanceInPercentage: 29, // 2900 ÷ 100 = 29
        totalInvestment: 100,
        value: 3000 // 1 * 3000 = 3000
      });
    });
  });
});
