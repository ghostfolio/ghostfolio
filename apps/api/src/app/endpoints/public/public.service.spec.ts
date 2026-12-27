import { parseRequiredDate } from '@ghostfolio/api/helper/date.test-utils';
import { AccessService } from '@ghostfolio/api/services/access/access.service';
import { ActivitiesService } from '@ghostfolio/api/services/activities/activities.service';
import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { PortfolioService } from '@ghostfolio/api/services/portfolio/portfolio.service';
import { UserService } from '@ghostfolio/api/services/user/user.service';
import { PortfolioPosition } from '@ghostfolio/common/interfaces';

import { AssetClass, AssetSubClass, DataSource } from '@prisma/client';

import { PublicService } from './public.service';

function createPublicHolding(
  overrides: Partial<PortfolioPosition> = {}
): PortfolioPosition {
  return {
    activitiesCount: 1,
    allocationInPercentage: 0,
    assetProfile: {
      assetClass: AssetClass.EQUITY,
      assetSubClass: AssetSubClass.STOCK,
      countries: [],
      currency: 'USD',
      dataSource: DataSource.YAHOO,
      holdings: [],
      isin: undefined,
      name: 'NVIDIA',
      sectors: [],
      symbol: 'NVDA',
      url: undefined
    },
    dividend: 0,
    grossPerformance: 0,
    grossPerformancePercent: 0,
    grossPerformancePercentWithCurrencyEffect: 0,
    grossPerformanceWithCurrencyEffect: 0,
    investment: 0,
    marketPrice: 125,
    netPerformance: 0,
    netPerformancePercent: 0,
    netPerformancePercentWithCurrencyEffect: 0,
    netPerformanceWithCurrencyEffect: 0,
    quantity: 2,
    valueInBaseCurrency: undefined,
    ...overrides
  };
}

function createPublicService(holdings: PortfolioPosition[]) {
  const accessService = {
    access: jest.fn().mockResolvedValue({
      alias: 'Public Portfolio',
      id: 'access-1',
      settings: {},
      userId: 'user-1'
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
      createdAt: parseRequiredDate('2025-06-10'),
      markets: undefined
    }),
    getPerformance: jest.fn().mockResolvedValue({
      performance: {
        netPerformancePercentageWithCurrencyEffect: 0
      }
    })
  } as unknown as PortfolioService;

  const userService = {
    user: jest.fn().mockResolvedValue({
      id: 'user-1',
      settings: {
        settings: {
          baseCurrency: 'IDR'
        }
      }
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
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('getPublicPortfolio', () => {
    it('computes 0 allocation instead of NaN when no holdings have exchange rates', async () => {
      const publicService = createPublicService([createPublicHolding()]);

      const response = await publicService.getPublicPortfolio('access-1');

      expect(response.holdings).toHaveLength(1);
      expect(response.holdings[0].allocationInPercentage).toBe(0);
      expect(response.holdings[0].valueInPercentage).toBe(0);
    });

    it('calculates holding percentages solely from holding valueInBaseCurrency', async () => {
      const publicService = createPublicService([
        createPublicHolding({ valueInBaseCurrency: 300 }),
        createPublicHolding({
          assetProfile: {
            ...createPublicHolding().assetProfile,
            symbol: 'AAPL'
          },
          valueInBaseCurrency: 700
        })
      ]);

      const response = await publicService.getPublicPortfolio('access-1');

      expect(response.holdings[0].allocationInPercentage).toBe(0.3);
      expect(response.holdings[1].allocationInPercentage).toBe(0.7);
    });

    it('gives allocations which add up to 1 if a holding has no market price', async () => {
      const publicService = createPublicService([
        createPublicHolding({
          marketPrice: 150,
          quantity: 10,
          valueInBaseCurrency: 1500
        }),
        createPublicHolding({
          marketPrice: 1,
          quantity: 10,
          valueInBaseCurrency: 500
        })
      ]);

      const { holdings } = await publicService.getPublicPortfolio('access-1');

      expect(
        holdings.map(({ allocationInPercentage, valueInPercentage }) => {
          return [allocationInPercentage, valueInPercentage];
        })
      ).toEqual([
        [0.75, 0.75],
        [0.25, 0.25]
      ]);
    });

    it('gives an allocation of 0 if the holdings have no value', async () => {
      const publicService = createPublicService([
        createPublicHolding({ valueInBaseCurrency: 0 })
      ]);

      const { holdings } = await publicService.getPublicPortfolio('access-1');

      expect(holdings[0].allocationInPercentage).toBe(0);
    });
  });
});
