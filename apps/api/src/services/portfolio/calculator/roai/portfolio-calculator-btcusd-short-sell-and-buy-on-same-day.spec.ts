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

import { Big } from 'big.js';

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
    it.only('with BTCUSD short sell and buy on the same day (in USD)', async () => {
      jest
        .useFakeTimers()
        .setSystemTime(parseRequiredDate('2022-01-14').getTime());

      const activities: Activity[] = [
        {
          ...activityDummyData,
          assetProfile: {
            ...assetProfileDummyData,
            currency: 'USD',
            dataSource: 'YAHOO',
            name: 'Bitcoin USD',
            symbol: 'BTCUSD'
          },
          date: new Date('2021-12-12'),
          feeInAssetProfileCurrency: 4.46,
          feeInBaseCurrency: 4.46,
          quantity: 1,
          type: 'SELL',
          unitPriceInAssetProfileCurrency: 44558.42
        },
        {
          ...activityDummyData,
          assetProfile: {
            ...assetProfileDummyData,
            currency: 'USD',
            dataSource: 'YAHOO',
            name: 'Bitcoin USD',
            symbol: 'BTCUSD'
          },
          date: new Date('2021-12-13'),
          feeInAssetProfileCurrency: 4.46,
          feeInBaseCurrency: 4.46,
          quantity: 1,
          type: 'SELL',
          unitPriceInAssetProfileCurrency: 46737.48
        },
        {
          ...activityDummyData,
          assetProfile: {
            ...assetProfileDummyData,
            currency: 'USD',
            dataSource: 'YAHOO',
            name: 'Bitcoin USD',
            symbol: 'BTCUSD'
          },
          date: new Date('2021-12-13'),
          feeInAssetProfileCurrency: 4.46,
          feeInBaseCurrency: 4.46,
          quantity: 1,
          type: 'BUY',
          unitPriceInAssetProfileCurrency: 46000
        }
      ];

      const portfolioCalculator = portfolioCalculatorFactory.createCalculator({
        activities,
        calculationType: PerformanceCalculationType.ROAI,
        currency: 'USD',
        userId: userDummyData.id
      });

      const portfolioSnapshot = await portfolioCalculator.computeSnapshot();

      expect(portfolioSnapshot.positions[0]).toMatchObject({
        averagePrice: new Big('45647.95'),
        grossPerformance: new Big('2196.2'),
        quantity: new Big('-1'),
        symbol: 'BTCUSD'
      });
    });
  });
});
