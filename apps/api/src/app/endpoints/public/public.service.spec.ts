import type { PortfolioService } from '@ghostfolio/api/app/portfolio/portfolio.service';
import type { AccessService } from '@ghostfolio/api/services/access/access.service';
import type { ActivitiesService } from '@ghostfolio/api/services/activities/activities.service';
import type { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import type { UserService } from '@ghostfolio/api/services/user/user.service';
import { PortfolioPosition } from '@ghostfolio/common/interfaces';

import { AssetClass, AssetSubClass, DataSource } from '@prisma/client';

import { PublicService } from './public.service';

function createHolding({
  currency = 'CHF',
  dataSource = DataSource.YAHOO,
  marketPrice,
  quantity,
  symbol,
  valueInBaseCurrency
}: {
  currency?: string;
  dataSource?: DataSource;
  marketPrice: number;
  quantity: number;
  symbol: string;
  valueInBaseCurrency: number;
}) {
  return {
    marketPrice,
    quantity,
    valueInBaseCurrency,
    assetProfile: {
      currency,
      dataSource,
      symbol,
      assetClass: AssetClass.EQUITY,
      assetSubClass: AssetSubClass.STOCK,
      holdings: [],
      name: `Name of ${symbol}`
    },
    dateOfFirstActivity: new Date('2024-01-01'),
    netPerformancePercentWithCurrencyEffect: 0
  } as unknown as PortfolioPosition;
}

function createPublicService(holdings: PortfolioPosition[]) {
  const accessService = {
    access: jest.fn().mockResolvedValue({
      id: 'access-id',
      settings: {},
      type: 'PUBLIC',
      userId: 'user-id'
    }),
    isExpired: jest.fn().mockReturnValue(false),
    updateLastUsedAt: jest.fn().mockResolvedValue(undefined)
  } as unknown as AccessService;

  const activitiesService = {
    getActivities: jest.fn().mockResolvedValue({ activities: [], count: 0 })
  } as unknown as ActivitiesService;

  const configurationService = {
    get: jest.fn().mockReturnValue(false)
  } as unknown as ConfigurationService;

  const portfolioService = {
    getDetails: jest.fn().mockResolvedValue({
      holdings,
      createdAt: new Date('2024-06-01'),
      markets: {}
    }),
    getPerformance: jest.fn().mockResolvedValue({
      performance: { netPerformancePercentageWithCurrencyEffect: 0 }
    })
  } as unknown as PortfolioService;

  const userService = {
    user: jest.fn().mockResolvedValue({
      id: 'user-id',
      settings: { settings: { baseCurrency: 'CHF' } }
    })
  } as unknown as UserService;

  return new PublicService(
    accessService,
    activitiesService,
    configurationService,
    portfolioService,
    userService
  );
}

describe('PublicService', () => {
  describe('getPublicPortfolio', () => {
    it('gives the allocation of each holding as its share of the value of all holdings', async () => {
      const { holdings } = await createPublicService([
        createHolding({
          marketPrice: 150,
          quantity: 10,
          symbol: 'AAPL',
          valueInBaseCurrency: 1500
        }),
        createHolding({
          marketPrice: 50,
          quantity: 10,
          symbol: 'MSFT',
          valueInBaseCurrency: 500
        })
      ]).getPublicPortfolio('access-id');

      expect(
        holdings.map(({ allocationInPercentage }) => {
          return allocationInPercentage;
        })
      ).toEqual([0.75, 0.25]);
    });

    // Without a market price at the end date, the portfolio calculator values
    // a holding at its average price but gives 1 as its market price
    it('gives allocations which add up to 1 if a holding has no market price', async () => {
      const { holdings } = await createPublicService([
        createHolding({
          marketPrice: 150,
          quantity: 10,
          symbol: 'AAPL',
          valueInBaseCurrency: 1500
        }),
        createHolding({
          dataSource: DataSource.MANUAL,
          marketPrice: 1,
          quantity: 10,
          symbol: 'GF_PRIVATE_EQUITY',
          valueInBaseCurrency: 500
        })
      ]).getPublicPortfolio('access-id');

      expect(
        holdings.map(({ allocationInPercentage, valueInPercentage }) => {
          return [allocationInPercentage, valueInPercentage];
        })
      ).toEqual([
        [0.75, 0.75],
        [0.25, 0.25]
      ]);
    });

    // The value of a holding in another currency is converted with the
    // exchange rate of the portfolio snapshot, which can be older than the
    // current exchange rate
    it('gives allocations which add up to 1 if a holding is in another currency', async () => {
      const { holdings } = await createPublicService([
        createHolding({
          currency: 'USD',
          marketPrice: 150,
          quantity: 10,
          symbol: 'AAPL',
          valueInBaseCurrency: 1350
        }),
        createHolding({
          marketPrice: 45,
          quantity: 10,
          symbol: 'NESN.SW',
          valueInBaseCurrency: 450
        })
      ]).getPublicPortfolio('access-id');

      expect(
        holdings.map(({ allocationInPercentage }) => {
          return allocationInPercentage;
        })
      ).toEqual([0.75, 0.25]);
    });

    it('gives an allocation of 0 if the holdings have no value', async () => {
      const { holdings } = await createPublicService([
        createHolding({
          marketPrice: 0,
          quantity: 10,
          symbol: 'AAPL',
          valueInBaseCurrency: 0
        })
      ]).getPublicPortfolio('access-id');

      expect(holdings[0].allocationInPercentage).toBe(0);
    });
  });
});
