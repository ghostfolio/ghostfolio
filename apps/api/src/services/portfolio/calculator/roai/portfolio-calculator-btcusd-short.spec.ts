import { parseRequiredDate } from '@ghostfolio/api/helper/date.test-utils';
import {
  createPortfolioCalculatorFactory,
  loadActivitiesFromExportFile,
  userDummyData
} from '@ghostfolio/api/services/portfolio/calculator/portfolio-calculator-test-utils';
import { PortfolioCalculatorFactory } from '@ghostfolio/api/services/portfolio/calculator/portfolio-calculator.factory';
import { CurrentRateServiceMock } from '@ghostfolio/api/services/portfolio/current-rate.service.mock';
import { PortfolioSnapshotServiceMock } from '@ghostfolio/api/services/queues/portfolio-snapshot/portfolio-snapshot.service.mock';
import { RedisCacheServiceMock } from '@ghostfolio/api/services/redis-cache/redis-cache.service.mock';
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
    it.only('with BTCUSD short sell (in USD)', async () => {
      jest
        .useFakeTimers()
        .setSystemTime(parseRequiredDate('2022-01-14').getTime());

      const { activities, userCurrency } =
        loadActivitiesFromExportFile('btcusd-short.json');

      const portfolioCalculator = portfolioCalculatorFactory.createCalculator({
        activities,
        calculationType: PerformanceCalculationType.ROAI,
        currency: userCurrency,
        userId: userDummyData.id
      });

      const portfolioSnapshot = await portfolioCalculator.computeSnapshot();

      expect(portfolioSnapshot.positions[0].averagePrice).toEqual(
        Big(45647.95)
      );
    });
  });
});
