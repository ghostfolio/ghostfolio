import { parseRequiredDate } from '@ghostfolio/api/helper/date.test-utils';
import { ExchangeRateDataServiceMock } from '@ghostfolio/api/services/exchange-rate-data/exchange-rate-data.service.mock';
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

describe('PortfolioCalculator', () => {
  let portfolioCalculatorFactory: PortfolioCalculatorFactory;

  beforeEach(() => {
    PortfolioSnapshotServiceMock.reset();
    RedisCacheServiceMock.reset();

    portfolioCalculatorFactory = createPortfolioCalculatorFactory();
  });

  describe('get current positions', () => {
    it('with GOOGL buy and dividend', async () => {
      jest
        .useFakeTimers()
        .setSystemTime(parseRequiredDate('2023-07-10').getTime());

      const activities: Activity[] = [
        {
          ...activityDummyData,
          assetProfile: {
            ...assetProfileDummyData,
            currency: 'USD',
            dataSource: 'YAHOO',
            name: 'Alphabet Inc.',
            symbol: 'GOOGL'
          },
          date: new Date('2023-01-03'),
          feeInAssetProfileCurrency: 1,
          feeInBaseCurrency: 0.9238,
          quantity: 1,
          type: 'BUY',
          unitPriceInAssetProfileCurrency: 89.12
        },
        {
          ...activityDummyData,
          assetProfile: {
            ...assetProfileDummyData,
            currency: 'USD',
            dataSource: 'YAHOO',
            name: 'Alphabet Inc.',
            symbol: 'GOOGL'
          },
          date: new Date('2023-01-03'),
          feeInAssetProfileCurrency: 0,
          feeInBaseCurrency: 0,
          quantity: 1,
          type: 'DIVIDEND',
          unitPriceInAssetProfileCurrency: 5
        }
      ];

      const portfolioCalculator = portfolioCalculatorFactory.createCalculator({
        activities,
        calculationType: PerformanceCalculationType.ROAI,
        currency: 'CHF',
        userId: userDummyData.id
      });

      const portfolioSnapshot = await portfolioCalculator.computeSnapshot();

      // The asset performance takes the dividend at the current exchange rate
      // (0.8854), the net performance at the exchange rate of the payment date
      // (0.9238)
      expect(portfolioSnapshot.positions).toMatchObject([
        {
          dividendInBaseCurrency: new Big('5').mul(0.9238),
          grossPerformance: new Big('32.33').mul(0.8854),
          grossPerformanceWithCurrencyEffect: new Big('25.394774'),
          netPerformance: new Big('31.33').mul(0.8854),
          netPerformanceWithCurrencyEffectMap: {
            max: new Big('24.470974')
          }
        }
      ]);

      expect(portfolioSnapshot.historicalData.at(-1)).toMatchObject({
        dividendInBaseCurrency: 4.619,
        netPerformance: new Big('31.33').mul(0.8854).toNumber(),
        netPerformanceWithCurrencyEffect: 24.470974
      });
    });
  });
});
