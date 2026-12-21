import { PortfolioService } from '@ghostfolio/api/app/portfolio/portfolio.service';
import { AccessService } from '@ghostfolio/api/services/access/access.service';
import { ActivitiesService } from '@ghostfolio/api/services/activities/activities.service';
import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { UserService } from '@ghostfolio/api/services/user/user.service';

import { PublicService } from './public.service';

describe('PublicService', () => {
  const getDetails = jest.fn();

  let publicService: PublicService;

  beforeEach(() => {
    publicService = new PublicService(
      {
        access: jest.fn().mockResolvedValue({ userId: 'user-id' }),
        isExpired: jest.fn().mockReturnValue(false),
        updateLastUsedAt: jest.fn()
      } as unknown as AccessService,
      {
        getActivities: jest.fn().mockResolvedValue({ activities: [] })
      } as unknown as ActivitiesService,
      {
        get: jest.fn().mockReturnValue(false)
      } as unknown as ConfigurationService,
      {
        getDetails,
        getPerformance: jest.fn().mockResolvedValue({ performance: {} })
      } as unknown as PortfolioService,
      {
        user: jest.fn().mockResolvedValue({ id: 'user-id' })
      } as unknown as UserService
    );
  });

  describe('getPublicPortfolio', () => {
    it('gives allocations which add up to 1 if a holding has no market price', async () => {
      getDetails.mockResolvedValue({
        holdings: [
          {
            assetProfile: { symbol: 'AAPL' },
            marketPrice: 150,
            quantity: 10,
            valueInBaseCurrency: 1500
          },
          {
            assetProfile: { symbol: 'GF_PRIVATE_EQUITY' },
            marketPrice: 1,
            quantity: 10,
            valueInBaseCurrency: 500
          }
        ]
      });

      const { holdings } = await publicService.getPublicPortfolio('access-id');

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
      getDetails.mockResolvedValue({
        holdings: [{ assetProfile: { symbol: 'AAPL' }, valueInBaseCurrency: 0 }]
      });

      const { holdings } = await publicService.getPublicPortfolio('access-id');

      expect(holdings[0].allocationInPercentage).toBe(0);
    });
  });
});
