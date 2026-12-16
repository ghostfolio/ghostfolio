import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import { PropertyService } from '@ghostfolio/api/services/property/property.service';
import { SubscriptionType } from '@ghostfolio/common/enums';

import { Subscription } from '@prisma/client';

import { SubscriptionService } from './subscription.service';

describe('SubscriptionService', () => {
  let propertyService: PropertyService;
  let service: SubscriptionService;

  const stripeConfig = {
    default: { price: 48, priceId: 'price_default' },
    renewal: {
      coupon: 12,
      couponId: 'coupon_renewal',
      price: 48,
      priceId: 'price_default'
    },
    'renewal-early-bird-2025': {
      coupon: 18,
      couponId: 'coupon_renewal_early_bird_2025',
      price: 48,
      priceId: 'price_default'
    }
  };

  const getSubscription = ({
    expiresAt,
    price = 48
  }: {
    expiresAt: Date;
    price?: Subscription['price'];
  }) => {
    const subscription: Subscription = {
      expiresAt,
      price,
      createdAt: new Date('2025-12-17T00:00:00.000Z'),
      id: 'subscription-123',
      stripeCheckoutSessionId: null,
      updatedAt: new Date('2025-12-17T00:00:00.000Z'),
      userId: 'user-123'
    };

    return subscription;
  };

  beforeEach(() => {
    jest.useFakeTimers();

    const configurationService = {
      get: jest.fn((key: string) => {
        if (key === 'ENABLE_FEATURE_SUBSCRIPTION') {
          return true;
        }

        if (key === 'STRIPE_SECRET_KEY') {
          return 'sk_test_123';
        }

        return undefined;
      })
    } as unknown as ConfigurationService;

    propertyService = {
      getByKey: jest.fn().mockResolvedValue(stripeConfig)
    } as unknown as PropertyService;

    service = new SubscriptionService(
      configurationService,
      {} as PrismaService,
      propertyService
    );
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('getSubscription', () => {
    it('gives the renewal offer with its expiry date at the end of the day (UTC-12) 7 days after the expiry of the subscription', async () => {
      jest.setSystemTime(new Date('2026-12-20T00:00:00.000Z'));

      const subscription = await service.getSubscription({
        createdAt: new Date('2025-12-16T00:00:00.000Z'),
        subscriptions: [
          getSubscription({ expiresAt: new Date('2026-12-17T09:13:00.000Z') })
        ]
      });

      expect(subscription?.type).toBe(SubscriptionType.Basic);
      expect(subscription?.offer).toEqual({
        ...stripeConfig.renewal,
        expiresAt: new Date('2026-12-25T11:59:59.999Z'),
        isRenewal: true
      });
    });

    it('gives the renewal offer until the end of the last day (UTC-12) of the renewal period', async () => {
      jest.setSystemTime(new Date('2026-12-25T11:59:59.998Z'));

      const subscription = await service.getSubscription({
        createdAt: new Date('2025-12-16T00:00:00.000Z'),
        subscriptions: [
          getSubscription({ expiresAt: new Date('2026-12-17T09:13:00.000Z') })
        ]
      });

      expect(subscription?.offer).toEqual({
        ...stripeConfig.renewal,
        expiresAt: new Date('2026-12-25T11:59:59.999Z'),
        isRenewal: true
      });
    });

    it('gives the default offer from the end of the last day (UTC-12) of the renewal period', async () => {
      jest.setSystemTime(new Date('2026-12-25T11:59:59.999Z'));

      const subscription = await service.getSubscription({
        createdAt: new Date('2025-12-16T00:00:00.000Z'),
        subscriptions: [
          getSubscription({ expiresAt: new Date('2026-12-17T09:13:00.000Z') })
        ]
      });

      expect(subscription?.offer).toEqual({
        ...stripeConfig.default,
        isRenewal: false
      });
    });

    it('gives the renewal offer with its expiry date to a user with an active subscription', async () => {
      jest.setSystemTime(new Date('2026-12-10T00:00:00.000Z'));

      const subscription = await service.getSubscription({
        createdAt: new Date('2025-12-16T00:00:00.000Z'),
        subscriptions: [
          getSubscription({ expiresAt: new Date('2026-12-17T09:13:00.000Z') })
        ]
      });

      expect(subscription?.expiresAt).toEqual(
        new Date('2026-12-17T09:13:00.000Z')
      );
      expect(subscription?.type).toBe(SubscriptionType.Premium);
      expect(subscription?.offer).toEqual({
        ...stripeConfig.renewal,
        expiresAt: new Date('2026-12-25T11:59:59.999Z'),
        isRenewal: true
      });
    });

    it('gives the renewal offer without expiry date if the renewal offer has no coupon', async () => {
      jest.setSystemTime(new Date('2026-12-20T00:00:00.000Z'));

      jest.spyOn(propertyService, 'getByKey').mockResolvedValue({
        ...stripeConfig,
        renewal: { price: 48, priceId: 'price_renewal' }
      });

      const subscription = await service.getSubscription({
        createdAt: new Date('2025-12-16T00:00:00.000Z'),
        subscriptions: [
          getSubscription({ expiresAt: new Date('2026-12-17T09:13:00.000Z') })
        ]
      });

      expect(subscription?.offer).toEqual({
        isRenewal: true,
        price: 48,
        priceId: 'price_renewal'
      });
    });

    it.each([0, null])(
      'gives the default offer if the price of the subscription is %s',
      async (price) => {
        jest.setSystemTime(new Date('2026-12-20T00:00:00.000Z'));

        const subscription = await service.getSubscription({
          createdAt: new Date('2025-12-16T00:00:00.000Z'),
          subscriptions: [
            getSubscription({
              price,
              expiresAt: new Date('2026-12-17T09:13:00.000Z')
            })
          ]
        });

        expect(subscription?.offer).toEqual({
          ...stripeConfig.default,
          isRenewal: false
        });
      }
    );

    it('gives the early bird offer without expiry date to a user registered before 2025-12-01 also after the end of the renewal period', async () => {
      jest.setSystemTime(new Date('2026-12-26T00:00:00.000Z'));

      const subscription = await service.getSubscription({
        createdAt: new Date('2025-11-30T00:00:00.000Z'),
        subscriptions: [
          getSubscription({ expiresAt: new Date('2026-12-17T00:00:00.000Z') })
        ]
      });

      expect(subscription?.offer).toEqual({
        ...stripeConfig['renewal-early-bird-2025'],
        isRenewal: true
      });
    });
  });
});
