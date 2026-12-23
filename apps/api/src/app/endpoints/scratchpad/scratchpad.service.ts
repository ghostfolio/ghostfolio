import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import { SubscriptionType } from '@ghostfolio/common/enums';
import { ScratchpadResponse } from '@ghostfolio/common/interfaces';
import type { UserWithSettings } from '@ghostfolio/common/types';

import { Injectable } from '@nestjs/common';

@Injectable()
export class ScratchpadService {
  public constructor(
    private readonly configurationService: ConfigurationService,
    private readonly prismaService: PrismaService
  ) {}

  /**
   * Gives an empty content for a user with the Basic subscription, while the
   * content stays in the database
   */
  public async getScratchpad({
    user
  }: {
    user: UserWithSettings;
  }): Promise<ScratchpadResponse> {
    if (
      this.configurationService.get('ENABLE_FEATURE_SUBSCRIPTION') &&
      user.subscription?.type === SubscriptionType.Basic
    ) {
      return { content: '' };
    }

    const scratchpad = await this.prismaService.scratchpad.findUnique({
      where: { userId: user.id }
    });

    return { content: scratchpad?.content ?? '' };
  }

  /**
   * Keeps the content as it is. An empty content deletes the scratchpad, so
   * that each row stands for a user with a content
   */
  public async updateScratchpad({
    content,
    userId
  }: {
    content: string;
    userId: string;
  }): Promise<void> {
    if (content === '') {
      await this.prismaService.scratchpad.deleteMany({ where: { userId } });

      return;
    }

    await this.prismaService.scratchpad.upsert({
      create: { content, userId },
      update: { content },
      where: { userId }
    });
  }
}
