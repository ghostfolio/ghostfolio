import { parseRequiredDate } from '@ghostfolio/api/helper/date.test-utils';
import { ExchangeRateDataServiceMock } from '@ghostfolio/api/services/exchange-rate-data/exchange-rate-data.service.mock';
import {
  activityDummyData,
  assetProfileDummyData,
  createPortfolioCalculatorFactory,
  loadExportFile,
  userDummyData
} from '@ghostfolio/api/services/portfolio/calculator/portfolio-calculator-test-utils';
import { PortfolioCalculatorFactory } from '@ghostfolio/api/services/portfolio/calculator/portfolio-calculator.factory';
import { CurrentRateServiceMock } from '@ghostfolio/api/services/portfolio/current-rate.service.mock';
import { PortfolioSnapshotServiceMock } from '@ghostfolio/api/services/queues/portfolio-snapshot/portfolio-snapshot.service.mock';
import { RedisCacheServiceMock } from '@ghostfolio/api/services/redis-cache/redis-cache.service.mock';
import { Activity, ExportResponse } from '@ghostfolio/common/interfaces';
import { PerformanceCalculationType } from '@ghostfolio/common/types/performance-calculation-type.type';

import { Big } from 'big.js';
import { join } from 'node:path';

jest.mock('@ghostfolio/api/services/portfolio/current-rate.service', () => {
  return {
    CurrentRateService: jest.fn().mockImplementation(() => {
      return CurrentRateServiceMock;
    })
  };
});

jest.mock(
  '@ghostfolio/api/services/exchange-rate-data/exchange-rate-data.service',
  () => {
    return {
      ExchangeRateDataService: jest.fn().mockImplementation(() => {
        return ExchangeRateDataServiceMock;
      })
    };
  }
);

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
  let exportResponse: ExportResponse;

  let portfolioCalculatorFactory: PortfolioCalculatorFactory;

  beforeAll(() => {
    exportResponse = loadExportFile(
      join(__dirname, '../../../../../../../test/import/ok/btceur.json')
    );
  });

  beforeEach(() => {
    PortfolioSnapshotServiceMock.reset();
    RedisCacheServiceMock.reset();

    portfolioCalculatorFactory = createPortfolioCalculatorFactory();
  });

  describe('get current positions', () => {
    it.only('with BTCUSD buy (in EUR)', async () => {
      jest
        .useFakeTimers()
        .setSystemTime(parseRequiredDate('2022-01-14').getTime());

      const activities: Activity[] = exportResponse.activities.map(
        (activity) => ({
          ...activityDummyData,
          assetProfile: {
            ...assetProfileDummyData,
            currency: 'USD',
            dataSource: activity.dataSource,
            name: 'Bitcoin',
            symbol: activity.symbol
          },
          ...activity,
          date: parseRequiredDate(activity.date),
          feeInAssetProfileCurrency: 4.46,
          feeInBaseCurrency: 3.94,
          unitPriceInAssetProfileCurrency: 44558.42
        })
      );

      const portfolioCalculator = portfolioCalculatorFactory.createCalculator({
        activities,
        calculationType: PerformanceCalculationType.ROAI,
        currency: 'EUR',
        userId: userDummyData.id
      });

      const portfolioSnapshot = await portfolioCalculator.computeSnapshot();

      const historicalDataDates = portfolioSnapshot.historicalData.map(
        ({ date }) => {
          return date;
        }
      );

      expect(historicalDataDates).not.toContain('2021-01-01');
      expect(historicalDataDates).toContain('2021-12-31');
      expect(historicalDataDates).toContain('2022-01-01');
      expect(historicalDataDates).not.toContain('2022-12-31');

      expect(portfolioSnapshot.positions[0].fee).toEqual(new Big(4.46));
      expect(
        portfolioSnapshot.positions[0].feeInBaseCurrency.toNumber()
      ).toBeCloseTo(3.94, 1);
    });
  });
});
