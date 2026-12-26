import { WHERE_ACCOUNT_NOT_EXCLUDED } from '@ghostfolio/api/helper/account.helper';
import { WHERE_ACTIVITY_NOT_DRAFT } from '@ghostfolio/api/helper/activity.helper';
import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import { UserService } from '@ghostfolio/api/services/user/user.service';
import {
  INVESTMENT_ACTIVITY_TYPES,
  TAG_ID_EXCLUDE_FROM_ANALYSIS
} from '@ghostfolio/common/config';
import {
  AdminUserResponse,
  AdminUsersResponse
} from '@ghostfolio/common/interfaces';

import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { differenceInDays, min } from 'date-fns';

@Injectable()
export class UsersService {
  public constructor(
    private readonly configurationService: ConfigurationService,
    private readonly prismaService: PrismaService,
    private readonly userService: UserService
  ) {}

  public async getUser(id: string): Promise<AdminUserResponse> {
    const [user] = await this.getUsersWithAnalytics({
      where: { id }
    });

    if (!user) {
      throw new NotFoundException(`User with ID ${id} not found`);
    }

    if (this.configurationService.get('ENABLE_FEATURE_SUBSCRIPTION')) {
      user.subscriptions = await this.prismaService.subscription.findMany({
        orderBy: {
          expiresAt: 'desc'
        },
        where: {
          userId: id
        }
      });
    }

    const [dateOfFirstActivity, holdingCount] = await Promise.all([
      this.getDateOfFirstActivity(id),
      this.getHoldingCount(id)
    ]);

    return { ...user, dateOfFirstActivity, holdingCount };
  }

  public async getUsers({
    skip,
    take = Number.MAX_SAFE_INTEGER
  }: {
    skip?: number;
    take?: number;
  }): Promise<AdminUsersResponse> {
    const [count, users] = await Promise.all([
      this.userService.countUsersWithAnalytics(),
      this.getUsersWithAnalytics({
        skip,
        take
      })
    ]);

    return { count, users };
  }

  private async getDateOfFirstActivity(
    userId: string
  ): Promise<Date | undefined> {
    const [firstAccountBalance, firstActivity] = await Promise.all([
      this.prismaService.accountBalance.aggregate({
        _min: { date: true },
        where: { userId, account: WHERE_ACCOUNT_NOT_EXCLUDED }
      }),
      this.prismaService.order.aggregate({
        _min: { date: true },
        where: this.getWhereActivity(userId)
      })
    ]);

    const dates = [
      firstAccountBalance._min.date,
      firstActivity._min.date
    ].filter((date): date is Date => {
      return date !== null;
    });

    return dates.length > 0 ? min(dates) : undefined;
  }

  private async getHoldingCount(userId: string): Promise<number> {
    return this.prismaService.symbolProfile.count({
      where: {
        activities: {
          some: {
            ...this.getWhereActivity(userId),
            type: { in: INVESTMENT_ACTIVITY_TYPES }
          }
        }
      }
    });
  }

  private async getUsersWithAnalytics({
    skip,
    take,
    where
  }: {
    skip?: number;
    take?: number;
    where?: Prisma.UserWhereInput;
  }): Promise<AdminUsersResponse['users']> {
    let orderBy: Prisma.Enumerable<Prisma.UserOrderByWithRelationInput> = [
      { createdAt: 'desc' }
    ];

    if (this.configurationService.get('ENABLE_FEATURE_SUBSCRIPTION')) {
      orderBy = [
        {
          analytics: {
            lastRequestAt: 'desc'
          }
        }
      ];

      const noAnalyticsCondition: Prisma.UserWhereInput['NOT'] = {
        analytics: null
      };

      if (where) {
        if (where.NOT) {
          where.NOT = { ...where.NOT, ...noAnalyticsCondition };
        } else {
          where.NOT = noAnalyticsCondition;
        }
      } else {
        where = { NOT: noAnalyticsCondition };
      }
    }

    const usersWithAnalytics = await this.prismaService.user.findMany({
      skip,
      take,
      where,
      orderBy: [...orderBy, { id: 'desc' }],
      select: {
        _count: {
          select: { accounts: true, activities: true }
        },
        analytics: {
          select: {
            activityCount: true,
            country: true,
            dataProviderGhostfolioDailyRequests: true,
            lastRequestAt: true,
            lastRequestClient: true
          }
        },
        createdAt: true,
        id: true,
        provider: true,
        role: true,
        subscriptions: {
          orderBy: {
            expiresAt: 'desc'
          },
          take: 1,
          where: {
            expiresAt: {
              gt: new Date()
            }
          }
        }
      }
    });

    return usersWithAnalytics.map(
      ({ _count, analytics, createdAt, id, provider, role, subscriptions }) => {
        const daysSinceRegistration =
          differenceInDays(new Date(), createdAt) + 1;
        const engagement = analytics
          ? analytics.activityCount / daysSinceRegistration
          : undefined;

        const subscription =
          this.configurationService.get('ENABLE_FEATURE_SUBSCRIPTION') &&
          subscriptions?.length > 0
            ? subscriptions[0]
            : undefined;

        return {
          createdAt,
          engagement,
          id,
          provider,
          role,
          subscription,
          accountCount: _count.accounts || 0,
          activityCount: _count.activities || 0,
          country: analytics?.country,
          dailyApiRequests: analytics?.dataProviderGhostfolioDailyRequests ?? 0,
          lastActivity: analytics?.lastRequestAt,
          lastRequestClient: analytics?.lastRequestClient
        };
      }
    );
  }

  private getWhereActivity(userId: string): Prisma.OrderWhereInput {
    return {
      userId,
      AND: [WHERE_ACTIVITY_NOT_DRAFT],
      OR: [{ account: null }, { account: WHERE_ACCOUNT_NOT_EXCLUDED }],
      tags: { none: { id: TAG_ID_EXCLUDE_FROM_ANALYSIS } }
    };
  }
}
