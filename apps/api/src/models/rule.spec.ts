import { DataProviderService } from '@ghostfolio/api/services/data-provider/data-provider.service';
import { ExchangeRateDataService } from '@ghostfolio/api/services/exchange-rate-data/exchange-rate-data.service';
import { MarketDataService } from '@ghostfolio/api/services/market-data/market-data.service';
import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import { PropertyService } from '@ghostfolio/api/services/property/property.service';
import { PortfolioPosition, RuleSettings } from '@ghostfolio/common/interfaces';

import { AssetClass, AssetSubClass, DataSource } from '@prisma/client';

import { Rule } from './rule';

class TestRule extends Rule<RuleSettings> {
  public evaluate() {
    return {
      evaluation: '',
      value: true
    };
  }

  public getConfiguration() {
    return {};
  }

  public getName() {
    return 'TestRule';
  }
}

function createHolding(
  overrides: Partial<PortfolioPosition> = {}
): PortfolioPosition {
  return {
    activitiesCount: 1,
    allocationInPercentage: 0.5,
    assetProfile: {
      assetClass: AssetClass.EQUITY,
      assetSubClass: AssetSubClass.STOCK,
      countries: [],
      currency: 'IDR',
      dataSource: DataSource.YAHOO,
      holdings: [],
      isin: undefined,
      name: 'Holding',
      sectors: [],
      symbol: 'BBCA.JK',
      url: undefined
    },
    dividend: 0,
    grossPerformance: 0,
    grossPerformancePercent: 0,
    grossPerformancePercentWithCurrencyEffect: 0,
    grossPerformanceWithCurrencyEffect: 0,
    investment: 100,
    marketPrice: 100,
    netPerformance: 0,
    netPerformancePercent: 0,
    netPerformancePercentWithCurrencyEffect: 0,
    netPerformanceWithCurrencyEffect: 0,
    quantity: 1,
    ...overrides
  };
}

describe('Rule', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('groupCurrentHoldingsByAttribute', () => {
    it('treats missing exchange rates as 0 instead of NaN when summing holding values', () => {
      const exchangeRateDataService = new ExchangeRateDataService(
        {} as DataProviderService,
        {} as MarketDataService,
        {} as PrismaService,
        {} as PropertyService
      );

      jest
        .spyOn(exchangeRateDataService, 'toCurrency')
        .mockImplementation((value, fromCurrency, toCurrency) => {
          return fromCurrency === toCurrency ? value : undefined;
        });

      const rule = new TestRule({
        exchangeRateDataService,
        key: 'AssetClassClusterRiskEquity',
        languageCode: 'en'
      });

      const grouped = rule.groupCurrentHoldingsByAttribute(
        [
          createHolding({
            marketPrice: 100,
            quantity: 2
          }),
          createHolding({
            assetProfile: {
              ...createHolding().assetProfile,
              currency: 'USD',
              symbol: 'NVDA'
            },
            marketPrice: 125,
            quantity: 2
          })
        ],
        'assetProfile.assetClass',
        'IDR'
      );

      expect(grouped).toEqual([
        {
          groupKey: AssetClass.EQUITY,
          investment: 200,
          value: 200
        }
      ]);
    });
  });
});
