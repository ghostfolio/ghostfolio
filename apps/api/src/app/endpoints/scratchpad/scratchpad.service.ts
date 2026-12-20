import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import { ScratchpadResponse } from '@ghostfolio/common/interfaces';

import { Injectable } from '@nestjs/common';

@Injectable()
export class ScratchpadService {
  public constructor(private readonly prismaService: PrismaService) {}

  public async getScratchpad({
    userId
  }: {
    userId: string;
  }): Promise<ScratchpadResponse> {
    const scratchpad = await this.prismaService.scratchpad.findUnique({
      where: { userId }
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
