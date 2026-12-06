import { AccessService } from '@ghostfolio/api/services/access/access.service';
import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import { SubscriptionService } from '@ghostfolio/api/services/subscription/subscription.service';
import { DEFAULT_CURRENCY } from '@ghostfolio/common/config';
import { AccessSettings, UserSettings } from '@ghostfolio/common/interfaces';
import { hasPermission, permissions } from '@ghostfolio/common/permissions';
import {
  getScopesOfAccess,
  getScopesOfOwnAccess,
  getScopesOfUnrestrictedImpersonation
} from '@ghostfolio/common/scopes';
import type {
  ImpersonationContext,
  UserWithSettings
} from '@ghostfolio/common/types';

import { Injectable } from '@nestjs/common';
import { Access, AccessType } from '@prisma/client';

@Injectable()
export class ImpersonationService {
  public constructor(
    private readonly accessService: AccessService,
    private readonly configurationService: ConfigurationService,
    private readonly prismaService: PrismaService,
    private readonly subscriptionService: SubscriptionService
  ) {}

  /**
   * Gives the context of the identifier. The types are the kinds of access
   * which the caller accepts as a credential of its own, hence a caller which
   * has no authenticated user has to name them. An empty list rejects every
   * identifier, so that an access can never be a credential by accident.
   *
   * An access tagged as OAuth-managed is rejected unless `allowOAuthAccess` is
   * set, so its database UUID can never be used directly as a static token.
   */
  public resolve(params: {
    allowOAuthAccess?: boolean;
    impersonationId?: string;
    types?: AccessType[];
    user: UserWithSettings;
  }): Promise<ImpersonationContext>;
  public resolve(params: {
    allowOAuthAccess?: boolean;
    impersonationId?: string;
    types?: AccessType[];
    user?: UserWithSettings;
  }): Promise<
    | (ImpersonationContext & { isActive: true })
    | (Omit<ImpersonationContext, 'isActive' | 'userId'> & {
        isActive: false;
        userId?: string;
      })
  >;
  public async resolve({
    allowOAuthAccess,
    impersonationId,
    types,
    user
  }: {
    allowOAuthAccess?: boolean;
    impersonationId?: string;
    types?: AccessType[];
    user?: UserWithSettings;
  }): Promise<
    | (ImpersonationContext & { isActive: true })
    | (Omit<ImpersonationContext, 'isActive' | 'userId'> & {
        isActive: false;
        userId?: string;
      })
  > {
    const { access, userId: impersonatedUserId } =
      await this.validateImpersonation({
        allowOAuthAccess,
        impersonationId,
        types,
        user
      });

    if (!impersonatedUserId) {
      return {
        authenticatedUserSubscription: user?.subscription,
        isActive: false,
        scopes: getScopesOfOwnAccess(),
        userId: user?.id,
        userSettings: user?.settings?.settings ?? {},
        userSubscription: user?.subscription
      };
    }

    const isSubscriptionEnabled = this.configurationService.get(
      'ENABLE_FEATURE_SUBSCRIPTION'
    );

    const impersonatedUser = await this.prismaService.user.findUnique({
      include: { settings: true, subscriptions: isSubscriptionEnabled },
      where: { id: impersonatedUserId }
    });

    const settings = impersonatedUser?.settings?.settings as UserSettings;

    return {
      accessId: impersonationId,
      authenticatedUserSubscription: user?.subscription,
      isActive: true,
      // An access which has not been granted explicitly originates from the
      // permission to impersonate all users
      scopes: access
        ? getScopesOfAccess(access)
        : getScopesOfUnrestrictedImpersonation(),
      userId: impersonatedUserId,
      userSettings: {
        ...(settings ?? {}),
        baseCurrency: settings?.baseCurrency ?? DEFAULT_CURRENCY
      },
      userSubscription:
        isSubscriptionEnabled && impersonatedUser
          ? await this.subscriptionService.getSubscription({
              createdAt: impersonatedUser.createdAt,
              subscriptions: impersonatedUser.subscriptions ?? []
            })
          : undefined
    };
  }

  private async validateImpersonation({
    allowOAuthAccess,
    impersonationId,
    types,
    user
  }: {
    allowOAuthAccess?: boolean;
    impersonationId?: string;
    types?: AccessType[];
    user?: UserWithSettings;
  }): Promise<{ access?: Access; userId: string | null }> {
    if (!impersonationId) {
      return { userId: null };
    }

    if (user) {
      const accessObject = await this.prismaService.access.findFirst({
        where: {
          granteeUserId: user.id,
          id: impersonationId
        }
      });

      if (accessObject?.userId && !this.accessService.isExpired(accessObject)) {
        await this.accessService.updateLastUsedAt(accessObject);

        return { access: accessObject, userId: accessObject.userId };
      } else if (
        !accessObject &&
        hasPermission(user.permissions, permissions.impersonateAllUsers)
      ) {
        // The identifier is a user id in this case, hence verify its existence
        const impersonatedUser = await this.prismaService.user.findUnique({
          select: { id: true },
          where: { id: impersonationId }
        });

        return { userId: impersonatedUser?.id ?? null };
      }
    } else if (types?.length) {
      const accessObject = await this.prismaService.access.findFirst({
        where: {
          id: impersonationId,
          type: { in: types }
        }
      });

      const settings = accessObject?.settings as AccessSettings | null;
      const isOAuthAccess = Boolean(settings?.oauth);

      if (
        accessObject?.userId &&
        !this.accessService.isExpired(accessObject) &&
        (allowOAuthAccess || !isOAuthAccess)
      ) {
        await this.accessService.updateLastUsedAt(accessObject);

        return { access: accessObject, userId: accessObject.userId };
      }
    }

    return { userId: null };
  }
}
