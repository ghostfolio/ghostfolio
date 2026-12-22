import { CustomThrottlerGuard } from '@ghostfolio/api/guards/custom-throttler.guard';
import { ImpersonationWriteGuard } from '@ghostfolio/api/guards/impersonation-write.guard';
import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { PropertyService } from '@ghostfolio/api/services/property/property.service';
import { SubscriptionService } from '@ghostfolio/api/services/subscription/subscription.service';

import {
  BadRequestException,
  InternalServerErrorException,
  VersioningType
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';

import { SubscriptionController } from './subscription.controller';

describe('SubscriptionController (Stripe Webhook & Raw Body)', () => {
  let app: NestExpressApplication;
  let subscriptionService: {
    createStripeCheckoutSession: jest.Mock;
    createSubscription: jest.Mock;
    createSubscriptionViaStripe: jest.Mock;
    handleStripeWebhook: jest.Mock<
      Promise<{ received: boolean }>,
      [{ rawBody?: Buffer; signature?: string }]
    >;
  };
  let baseUrl: string;

  beforeEach(async () => {
    subscriptionService = {
      createStripeCheckoutSession: jest.fn(),
      createSubscription: jest.fn(),
      createSubscriptionViaStripe: jest.fn(),
      handleStripeWebhook: jest.fn().mockResolvedValue({ received: true })
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [SubscriptionController],
      providers: [
        {
          provide: ConfigurationService,
          useValue: { get: jest.fn() }
        },
        {
          provide: PropertyService,
          useValue: {}
        },
        {
          provide: SubscriptionService,
          useValue: subscriptionService
        },
        {
          provide: APP_GUARD,
          useClass: ImpersonationWriteGuard
        }
      ]
    })
      .overrideGuard(CustomThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleRef.createNestApplication<NestExpressApplication>({
      rawBody: true
    });
    app.enableVersioning({
      defaultVersion: '1',
      type: VersioningType.URI
    });
    app.setGlobalPrefix('api');
    app.useBodyParser('json', { limit: '10mb' });

    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  afterEach(async () => {
    await app?.close();
  });

  it('passes exact raw Buffer bytes through Express 10mb JSON parser to handleStripeWebhook', async () => {
    // Non-canonical whitespace and key ordering to prove raw bytes are not re-serialized
    const rawPayload =
      '{"id":"evt_raw_1",   "type": "checkout.session.completed",\n  "data": {"object": {"id": "cs_123"}}}';

    const response = await fetch(`${baseUrl}/api/v1/subscription/stripe/webhook`, {
      body: rawPayload,
      headers: {
        'content-type': 'application/json',
        'stripe-signature': 't=123,v1=abc'
      },
      method: 'POST'
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ received: true });

    expect(subscriptionService.handleStripeWebhook).toHaveBeenCalledTimes(1);
    const callArg = subscriptionService.handleStripeWebhook.mock.calls[0]?.[0];
    expect(Buffer.isBuffer(callArg?.rawBody)).toBe(true);
    expect(callArg?.rawBody?.toString('utf8')).toBe(rawPayload);
    expect(callArg?.signature).toBe('t=123,v1=abc');
  });

  it('returns 400 when handleStripeWebhook throws BadRequestException', async () => {
    subscriptionService.handleStripeWebhook.mockRejectedValueOnce(
      new BadRequestException('Invalid Stripe webhook signature')
    );

    const response = await fetch(`${baseUrl}/api/v1/subscription/stripe/webhook`, {
      body: '{"id":"evt_bad"}',
      headers: {
        'content-type': 'application/json',
        'stripe-signature': 't=123,v1=bad'
      },
      method: 'POST'
    });

    expect(response.status).toBe(400);
  });

  it('returns 500 when handleStripeWebhook throws InternalServerErrorException', async () => {
    subscriptionService.handleStripeWebhook.mockRejectedValueOnce(
      new InternalServerErrorException('Stripe webhook is not configured')
    );

    const response = await fetch(`${baseUrl}/api/v1/subscription/stripe/webhook`, {
      body: '{"id":"evt_err"}',
      headers: {
        'content-type': 'application/json',
        'stripe-signature': 't=123,v1=abc'
      },
      method: 'POST'
    });

    expect(response.status).toBe(500);
  });
});
