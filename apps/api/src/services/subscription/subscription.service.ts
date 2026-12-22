import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import { PropertyService } from '@ghostfolio/api/services/property/property.service';
import {
  DEFAULT_LANGUAGE_CODE,
  PROPERTY_STRIPE_CONFIG,
  SUBSCRIPTION_RENEWAL_OFFER_PERIOD,
  SUPPORTED_LANGUAGE_CODES
} from '@ghostfolio/common/config';
import { SubscriptionType } from '@ghostfolio/common/enums';
import { parseDate } from '@ghostfolio/common/helper';
import {
  CreateStripeCheckoutSessionResponse,
  SubscriptionOffer
} from '@ghostfolio/common/interfaces';
import {
  SubscriptionOfferKey,
  UserWithSettings
} from '@ghostfolio/common/types';

import { utc } from '@date-fns/utc';
import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger
} from '@nestjs/common';
import { Prisma, Subscription } from '@prisma/client';
import { addHours, addMilliseconds, endOfDay, isBefore } from 'date-fns';
import ms, { StringValue } from 'ms';
import Stripe from 'stripe';

@Injectable()
export class SubscriptionService {
  private readonly logger = new Logger(SubscriptionService.name);

  private stripe: Stripe;

  public constructor(
    private readonly configurationService: ConfigurationService,
    private readonly prismaService: PrismaService,
    private readonly propertyService: PropertyService
  ) {
    if (this.configurationService.get('ENABLE_FEATURE_SUBSCRIPTION')) {
      this.stripe = new Stripe(
        this.configurationService.get('STRIPE_SECRET_KEY'),
        {
          apiVersion: '2026-11-18.endive'
        }
      );
    }
  }

  public async createStripeCheckoutSession({
    couponId,
    priceId,
    user
  }: {
    couponId?: string;
    priceId: string;
    user: UserWithSettings;
  }): Promise<CreateStripeCheckoutSessionResponse> {
    if (user.subscription?.type === SubscriptionType.Premium) {
      throw new BadRequestException('User has an active subscription');
    }

    const subscriptionOffer = user.subscription?.offer;

    if (!priceId || subscriptionOffer?.priceId !== priceId) {
      throw new BadRequestException('Invalid priceId');
    }

    if (subscriptionOffer.couponId !== couponId) {
      throw new BadRequestException('Invalid couponId');
    }

    const stripeCheckoutSessionCreateParams: Stripe.Checkout.SessionCreateParams =
      {
        allowed_payment_method_types: ['card'],
        cancel_url: `${this.configurationService.get('ROOT_URL')}/${
          user.settings?.settings?.language ?? DEFAULT_LANGUAGE_CODE
        }/account`,
        client_reference_id: user.id,
        line_items: [
          {
            price: subscriptionOffer.priceId,
            quantity: 1
          }
        ],
        locale: this.getStripeLocale(user.settings?.settings?.language),
        metadata: { subscriptionOffer: JSON.stringify(subscriptionOffer) },
        mode: 'payment',
        success_url: `${this.configurationService.get(
          'ROOT_URL'
        )}/api/v1/subscription/stripe/callback?checkoutSessionId={CHECKOUT_SESSION_ID}`
      };

    if (subscriptionOffer.couponId) {
      stripeCheckoutSessionCreateParams.discounts = [
        {
          coupon: subscriptionOffer.couponId
        }
      ];
    }

    const session = await this.stripe.checkout.sessions.create(
      stripeCheckoutSessionCreateParams
    );

    if (!session.url) {
      throw new Error(`Stripe Checkout Session '${session.id}' is missing url`);
    }

    return {
      sessionUrl: session.url
    };
  }

  public async createSubscription({
    duration = '1 year',
    durationExtension,
    price,
    stripeCheckoutSessionId,
    userId
  }: {
    duration?: StringValue;
    durationExtension?: StringValue;
    price: number;
    stripeCheckoutSessionId?: string;
    userId: string;
  }) {
    let expiresAt = addMilliseconds(new Date(), ms(duration));

    if (durationExtension) {
      expiresAt = addMilliseconds(expiresAt, ms(durationExtension));
    }

    await this.prismaService.subscription.create({
      data: {
        expiresAt,
        price,
        stripeCheckoutSessionId,
        user: {
          connect: {
            id: userId
          }
        }
      }
    });
  }

  public async createSubscriptionViaStripe(aCheckoutSessionId: string) {
    try {
      return await this.fulfillStripeCheckoutSession(aCheckoutSessionId);
    } catch (error) {
      this.logger.error(error);
    }
  }

  public async handleStripeWebhook({
    rawBody,
    signature
  }: {
    rawBody?: Buffer;
    signature?: string;
  }) {
    const webhookSecret = this.configurationService.get(
      'STRIPE_WEBHOOK_SECRET'
    );

    if (!this.stripe || !webhookSecret) {
      throw new InternalServerErrorException(
        'Stripe webhook is not configured'
      );
    }

    if (!rawBody || !Buffer.isBuffer(rawBody) || !signature) {
      throw new BadRequestException(
        'Missing Stripe webhook payload or signature'
      );
    }

    let event: Stripe.Event;

    try {
      event = this.stripe.webhooks.constructEvent(
        rawBody,
        signature,
        webhookSecret
      );
    } catch (error) {
      this.logger.warn(
        `Stripe webhook signature verification failed: ${error instanceof Error ? error.message : String(error)}`
      );

      throw new BadRequestException('Invalid Stripe webhook signature');
    }

    if (
      event.type === 'checkout.session.completed' ||
      event.type === 'checkout.session.async_payment_succeeded'
    ) {
      const session = event.data.object;

      if (session.payment_status === 'paid') {
        const userId = await this.fulfillStripeCheckoutSession(session.id);

        this.logger.log(
          `Subscription for user '${userId}' has been created via Stripe webhook`
        );
      }
    }

    return { received: true };
  }

  public async getSubscription({
    createdAt,
    subscriptions
  }: {
    createdAt: UserWithSettings['createdAt'];
    subscriptions: Subscription[];
  }): Promise<UserWithSettings['subscription']> {
    if (subscriptions.length > 0) {
      const { expiresAt, price } = subscriptions.reduce((a, b) => {
        return new Date(a.expiresAt) > new Date(b.expiresAt) ? a : b;
      });

      const { createdAt: subscribedAt } = subscriptions.reduce((a, b) => {
        return new Date(a.createdAt) < new Date(b.createdAt) ? a : b;
      });

      // The renewal offer is valid until the end of the day in the last time
      // zone (UTC-12), so that the day is complete in each time zone
      const renewalOfferExpiresAt = addHours(
        endOfDay(
          addMilliseconds(expiresAt, SUBSCRIPTION_RENEWAL_OFFER_PERIOD),
          { in: utc }
        ),
        12
      );

      let offerKey: SubscriptionOfferKey =
        price && isBefore(new Date(), renewalOfferExpiresAt)
          ? 'renewal'
          : 'default';

      if (createdAt && isBefore(createdAt, parseDate('2023-01-01')!)) {
        offerKey = 'renewal-early-bird-2023';
      } else if (createdAt && isBefore(createdAt, parseDate('2024-01-01')!)) {
        offerKey = 'renewal-early-bird-2024';
      } else if (createdAt && isBefore(createdAt, parseDate('2025-12-01')!)) {
        offerKey = 'renewal-early-bird-2025';
      }

      const offer = await this.getSubscriptionOffer({
        key: offerKey
      });

      if (offer?.couponId && offerKey === 'renewal') {
        offer.expiresAt = renewalOfferExpiresAt;
      }

      return {
        offer,
        subscribedAt,
        expiresAt: isBefore(new Date(), expiresAt) ? expiresAt : undefined,
        type: isBefore(new Date(), expiresAt)
          ? SubscriptionType.Premium
          : SubscriptionType.Basic
      };
    } else {
      const offer = await this.getSubscriptionOffer({
        key: 'default'
      });

      return {
        offer,
        type: SubscriptionType.Basic
      };
    }
  }

  public async getSubscriptionOffer({
    key
  }: {
    key: SubscriptionOfferKey;
  }): Promise<SubscriptionOffer | undefined> {
    if (!this.configurationService.get('ENABLE_FEATURE_SUBSCRIPTION')) {
      return undefined;
    }

    const offers: {
      [offer in SubscriptionOfferKey]: SubscriptionOffer;
    } =
      (await this.propertyService.getByKey<any>(PROPERTY_STRIPE_CONFIG)) ?? {};

    return {
      ...offers[key],
      isRenewal: key.startsWith('renewal')
    };
  }

  private getStripeLocale(
    languageCode?: string
  ): Stripe.Checkout.SessionCreateParams.Locale {
    const unsupportedLanguageCodes: Record<
      Exclude<
        (typeof SUPPORTED_LANGUAGE_CODES)[number],
        // Extract keeps only the Stripe locales that Ghostfolio supports.
        // This also removes OtherString, which matches every string.
        Extract<
          Stripe.Checkout.SessionCreateParams.Locale,
          (typeof SUPPORTED_LANGUAGE_CODES)[number]
        >
      >,
      true
    > = {
      ca: true,
      uk: true
    };

    if (
      languageCode &&
      (SUPPORTED_LANGUAGE_CODES as readonly string[]).includes(languageCode) &&
      !(languageCode in unsupportedLanguageCodes)
    ) {
      return languageCode as Stripe.Checkout.SessionCreateParams.Locale;
    }

    return DEFAULT_LANGUAGE_CODE;
  }

  private async fulfillStripeCheckoutSession(aCheckoutSessionId: string) {
    const session =
      await this.stripe.checkout.sessions.retrieve(aCheckoutSessionId);

    if (session.payment_status !== 'paid' || session.status !== 'complete') {
      throw new Error(
        `Stripe Checkout Session '${aCheckoutSessionId}' has not been paid (status=${session.status}, payment_status=${session.payment_status})`
      );
    }

    if (!session.client_reference_id) {
      throw new Error(
        `Stripe Checkout Session '${aCheckoutSessionId}' is missing client_reference_id`
      );
    }

    const user = await this.prismaService.user.findUnique({
      select: { id: true },
      where: { id: session.client_reference_id }
    });

    if (!user) {
      throw new Error(
        `User '${session.client_reference_id}' for Stripe Checkout Session '${session.id}' was not found`
      );
    }

    const durationExtension = this.parseDurationExtension(session.metadata);

    try {
      await this.createSubscription({
        durationExtension,
        price: (session.amount_total ?? 0) / 100,
        stripeCheckoutSessionId: session.id,
        userId: user.id
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const target = error.meta?.target;
        const isStripeCheckoutSessionConflict =
          target === undefined ||
          (Array.isArray(target) &&
            target.includes('stripeCheckoutSessionId')) ||
          (typeof target === 'string' &&
            target.includes('stripeCheckoutSessionId'));

        if (isStripeCheckoutSessionConflict) {
          const existingSubscription =
            await this.prismaService.subscription.findUnique({
              select: { id: true },
              where: { stripeCheckoutSessionId: session.id }
            });

          if (existingSubscription) {
            this.logger.log(
              `Stripe Checkout Session '${session.id}' has already been redeemed`
            );

            return user.id;
          }
        }
      }

      throw error;
    }

    return user.id;
  }

  private parseDurationExtension(
    metadata?: Stripe.Metadata | null
  ): StringValue | undefined {
    const rawSubscriptionOffer = metadata?.subscriptionOffer;

    if (!rawSubscriptionOffer) {
      return undefined;
    }

    let parsed: unknown;

    try {
      parsed = JSON.parse(rawSubscriptionOffer);
    } catch {
      this.logger.warn(
        'Ignoring malformed subscriptionOffer metadata on Stripe Checkout Session'
      );

      return undefined;
    }

    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !('durationExtension' in parsed)
    ) {
      return undefined;
    }

    const { durationExtension } = parsed as { durationExtension?: unknown };

    if (typeof durationExtension !== 'string' || !durationExtension) {
      return undefined;
    }

    try {
      const durationMs = ms(durationExtension as StringValue);

      if (typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs > 0) {
        return durationExtension as StringValue;
      }
    } catch {}

    this.logger.warn(
      `Ignoring invalid durationExtension '${durationExtension}' on Stripe Checkout Session`
    );

    return undefined;
  }
}
