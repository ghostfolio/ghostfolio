import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import { PropertyService } from '@ghostfolio/api/services/property/property.service';
import { SubscriptionType } from '@ghostfolio/common/enums';

import {
  BadRequestException,
  InternalServerErrorException
} from '@nestjs/common';
import { Prisma, Subscription } from '@prisma/client';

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

  describe('handleStripeWebhook and createSubscriptionViaStripe', () => {
    let configValues: Record<string, unknown>;
    let prismaService: {
      subscription: {
        create: jest.Mock<
          Promise<{ id: string }>,
          [
            {
              data: {
                expiresAt: Date;
                price: number;
                stripeCheckoutSessionId?: string;
                user: { connect: { id: string } };
              };
            }
          ]
        >;
        findUnique: jest.Mock;
      };
      user: { findUnique: jest.Mock };
    };
    let stripeMock: {
      checkout: { sessions: { retrieve: jest.Mock } };
      webhooks: { constructEvent: jest.Mock };
    };
    let webhookService: SubscriptionService;

    const paidSession = {
      amount_total: 4800,
      client_reference_id: 'user-123',
      id: 'cs_test_123',
      metadata: {
        subscriptionOffer: JSON.stringify({ durationExtension: '7 days' })
      },
      payment_status: 'paid',
      status: 'complete'
    };

    beforeEach(() => {
      configValues = {
        ENABLE_FEATURE_SUBSCRIPTION: true,
        STRIPE_SECRET_KEY: 'sk_test_123',
        STRIPE_WEBHOOK_SECRET: 'whsec_test_123'
      };

      const configurationService = {
        get: jest.fn((key: string) => configValues[key])
      } as unknown as ConfigurationService;

      prismaService = {
        subscription: {
          create: jest.fn().mockResolvedValue({ id: 'sub-1' }),
          findUnique: jest.fn().mockResolvedValue(null)
        },
        user: {
          findUnique: jest.fn().mockResolvedValue({ id: 'user-123' })
        }
      };

      webhookService = new SubscriptionService(
        configurationService,
        prismaService as unknown as PrismaService,
        propertyService
      );

      stripeMock = {
        checkout: {
          sessions: {
            retrieve: jest.fn().mockResolvedValue(paidSession)
          }
        },
        webhooks: {
          constructEvent: jest.fn().mockReturnValue({
            data: { object: paidSession },
            type: 'checkout.session.completed'
          })
        }
      };

      (webhookService as unknown as { stripe: typeof stripeMock }).stripe =
        stripeMock;
    });

    it('fails closed with 500 when STRIPE_WEBHOOK_SECRET is missing or empty', async () => {
      configValues.STRIPE_WEBHOOK_SECRET = '';

      await expect(
        webhookService.handleStripeWebhook({
          rawBody: Buffer.from('{}'),
          signature: 't=1,v1=sig'
        })
      ).rejects.toThrow(InternalServerErrorException);

      expect(stripeMock.webhooks.constructEvent).not.toHaveBeenCalled();
    });

    it('throws BadRequestException (400) when rawBody or signature is missing or invalid', async () => {
      await expect(
        webhookService.handleStripeWebhook({
          rawBody: undefined,
          signature: 't=1,v1=sig'
        })
      ).rejects.toThrow(BadRequestException);

      stripeMock.webhooks.constructEvent.mockImplementation(() => {
        throw new Error('Invalid signature');
      });

      await expect(
        webhookService.handleStripeWebhook({
          rawBody: Buffer.from('{}'),
          signature: 't=1,v1=bad'
        })
      ).rejects.toThrow(BadRequestException);
    });

    it('verifies signature and creates subscription for paid checkout.session.completed', async () => {
      const rawBody = Buffer.from('{"id":"evt_1"}');

      await expect(
        webhookService.handleStripeWebhook({
          rawBody,
          signature: 't=1,v1=valid'
        })
      ).resolves.toEqual({ received: true });

      expect(stripeMock.webhooks.constructEvent).toHaveBeenCalledWith(
        rawBody,
        't=1,v1=valid',
        'whsec_test_123'
      );
      expect(stripeMock.checkout.sessions.retrieve).toHaveBeenCalledWith(
        'cs_test_123'
      );
      expect(prismaService.user.findUnique).toHaveBeenCalledWith({
        select: { id: true },
        where: { id: 'user-123' }
      });
      const createCall = prismaService.subscription.create.mock.calls[0]?.[0];

      expect(createCall?.data.expiresAt).toBeInstanceOf(Date);
      expect(createCall?.data.price).toBe(48);
      expect(createCall?.data.stripeCheckoutSessionId).toBe('cs_test_123');
      expect(createCall?.data.user).toEqual({ connect: { id: 'user-123' } });
    });

    it('treats P2002 as idempotent success only when stripeCheckoutSessionId already exists', async () => {
      const p2002Error = new Prisma.PrismaClientKnownRequestError('Unique', {
        clientVersion: '7.10.1',
        code: 'P2002'
      });
      prismaService.subscription.create.mockRejectedValueOnce(p2002Error);
      prismaService.subscription.findUnique.mockResolvedValueOnce({
        id: 'existing-sub'
      });

      await expect(
        webhookService.handleStripeWebhook({
          rawBody: Buffer.from('{}'),
          signature: 't=1,v1=valid'
        })
      ).resolves.toEqual({ received: true });

      expect(prismaService.subscription.findUnique).toHaveBeenCalledWith({
        select: { id: true },
        where: { stripeCheckoutSessionId: 'cs_test_123' }
      });
    });

    it('rethrows P2002 when no matching stripeCheckoutSessionId record exists', async () => {
      const p2002Error = new Prisma.PrismaClientKnownRequestError('Unique', {
        clientVersion: '7.10.1',
        code: 'P2002'
      });
      prismaService.subscription.create.mockRejectedValueOnce(p2002Error);
      prismaService.subscription.findUnique.mockResolvedValueOnce(null);

      await expect(
        webhookService.handleStripeWebhook({
          rawBody: Buffer.from('{}'),
          signature: 't=1,v1=valid'
        })
      ).rejects.toThrow(p2002Error);
    });

    it('rethrows P2002 when error.meta.target points to an unrelated constraint', async () => {
      const p2002Error = new Prisma.PrismaClientKnownRequestError('Unique', {
        clientVersion: '7.10.1',
        code: 'P2002',
        meta: { target: ['otherField'] }
      });
      prismaService.subscription.create.mockRejectedValueOnce(p2002Error);

      await expect(
        webhookService.handleStripeWebhook({
          rawBody: Buffer.from('{}'),
          signature: 't=1,v1=valid'
        })
      ).rejects.toThrow(p2002Error);

      expect(prismaService.subscription.findUnique).not.toHaveBeenCalled();
    });

    it('ignores malformed or invalid durationExtension metadata without failing', async () => {
      stripeMock.checkout.sessions.retrieve.mockResolvedValueOnce({
        ...paidSession,
        metadata: { subscriptionOffer: '{not-valid-json' }
      });

      await expect(
        webhookService.handleStripeWebhook({
          rawBody: Buffer.from('{}'),
          signature: 't=1,v1=valid'
        })
      ).resolves.toEqual({ received: true });

      const firstCreate = prismaService.subscription.create.mock.calls[0]?.[0];
      expect(Number.isNaN(firstCreate?.data.expiresAt.getTime())).toBe(false);

      stripeMock.checkout.sessions.retrieve.mockResolvedValueOnce({
        ...paidSession,
        metadata: {
          subscriptionOffer: JSON.stringify({ durationExtension: 'invalid' })
        }
      });

      await expect(
        webhookService.handleStripeWebhook({
          rawBody: Buffer.from('{}'),
          signature: 't=1,v1=valid'
        })
      ).resolves.toEqual({ received: true });

      const secondCreate = prismaService.subscription.create.mock.calls[1]?.[0];
      expect(Number.isNaN(secondCreate?.data.expiresAt.getTime())).toBe(false);
    });

    it('rethrows unexpected database errors on webhook so Stripe retries', async () => {
      prismaService.subscription.create.mockRejectedValueOnce(
        new Error('DB connection lost')
      );

      await expect(
        webhookService.handleStripeWebhook({
          rawBody: Buffer.from('{}'),
          signature: 't=1,v1=valid'
        })
      ).rejects.toThrow('DB connection lost');
    });

    it('preserves existing redirect callback behavior by catching errors and returning undefined', async () => {
      stripeMock.checkout.sessions.retrieve.mockRejectedValueOnce(
        new Error('Stripe timeout')
      );

      await expect(
        webhookService.createSubscriptionViaStripe('cs_test_123')
      ).resolves.toBeUndefined();
    });

    it('ignores unsupported events and unpaid checkout sessions', async () => {
      stripeMock.webhooks.constructEvent.mockReturnValueOnce({
        data: { object: { id: 'pi_1' } },
        type: 'payment_intent.succeeded'
      });

      await expect(
        webhookService.handleStripeWebhook({
          rawBody: Buffer.from('{}'),
          signature: 't=1,v1=valid'
        })
      ).resolves.toEqual({ received: true });

      stripeMock.webhooks.constructEvent.mockReturnValueOnce({
        data: { object: { ...paidSession, payment_status: 'unpaid' } },
        type: 'checkout.session.completed'
      });

      await expect(
        webhookService.handleStripeWebhook({
          rawBody: Buffer.from('{}'),
          signature: 't=1,v1=valid'
        })
      ).resolves.toEqual({ received: true });

      expect(prismaService.subscription.create).not.toHaveBeenCalled();
    });
  });
});
