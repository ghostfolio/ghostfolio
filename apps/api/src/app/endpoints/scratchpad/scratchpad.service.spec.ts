import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import { SubscriptionType } from '@ghostfolio/common/enums';
import type { UserWithSettings } from '@ghostfolio/common/types';

import { ScratchpadService } from './scratchpad.service';

describe('ScratchpadService', () => {
  const content = 'Buy & hold';

  let findUnique: jest.Mock;

  function getScratchpad({
    isSubscriptionEnabled,
    subscriptionType
  }: {
    isSubscriptionEnabled: boolean;
    subscriptionType?: SubscriptionType;
  }) {
    const scratchpadService = new ScratchpadService(
      {
        get: jest.fn().mockReturnValue(isSubscriptionEnabled)
      } as unknown as ConfigurationService,
      { scratchpad: { findUnique } } as unknown as PrismaService
    );

    return scratchpadService.getScratchpad({
      user: {
        id: 'user-id',
        subscription: subscriptionType ? { type: subscriptionType } : undefined
      } as UserWithSettings
    });
  }

  beforeEach(() => {
    findUnique = jest.fn().mockResolvedValue({ content });
  });

  describe('getScratchpad', () => {
    it('Gives the content for a Premium subscription', async () => {
      expect(
        await getScratchpad({
          isSubscriptionEnabled: true,
          subscriptionType: SubscriptionType.Premium
        })
      ).toEqual({ content });

      expect(findUnique).toHaveBeenCalledWith({ where: { userId: 'user-id' } });
    });

    it('Gives the content if the subscription is disabled', async () => {
      expect(await getScratchpad({ isSubscriptionEnabled: false })).toEqual({
        content
      });
    });

    it('Gives an empty content for a Basic subscription', async () => {
      expect(
        await getScratchpad({
          isSubscriptionEnabled: true,
          subscriptionType: SubscriptionType.Basic
        })
      ).toEqual({ content: '' });

      expect(findUnique).not.toHaveBeenCalled();
    });

    it('Gives an empty content without a scratchpad', async () => {
      findUnique.mockResolvedValue(null);

      expect(await getScratchpad({ isSubscriptionEnabled: false })).toEqual({
        content: ''
      });
    });
  });
});
