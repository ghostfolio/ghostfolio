import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';

import { AccessService } from './access.service';

describe('AccessService', () => {
  let prismaService: {
    access: {
      deleteMany: jest.Mock;
      updateMany: jest.Mock;
    };
  };
  let service: AccessService;

  beforeEach(() => {
    prismaService = {
      access: {
        deleteMany: jest.fn(),
        updateMany: jest.fn()
      }
    };

    service = new AccessService(prismaService as unknown as PrismaService);
  });

  it('deletes an access idempotently via deleteAccessIfExists', async () => {
    prismaService.access.deleteMany.mockResolvedValueOnce({ count: 1 });

    const count = await service.deleteAccessIfExists('access-uuid-1');

    expect(count).toBe(1);
    expect(prismaService.access.deleteMany).toHaveBeenCalledWith({
      where: { id: 'access-uuid-1' }
    });
  });

  it('rotates oauthRefreshTokenHash atomically via conditional updateMany', async () => {
    prismaService.access.updateMany.mockResolvedValueOnce({ count: 1 });

    const count = await service.rotateOAuthRefreshToken({
      id: 'access-uuid-1',
      newRefreshTokenHash: 'new-hash',
      oldRefreshTokenHash: 'old-hash'
    });

    expect(count).toBe(1);
    expect(prismaService.access.updateMany).toHaveBeenCalledWith({
      data: {
        oauthRefreshTokenHash: 'new-hash'
      },
      where: {
        id: 'access-uuid-1',
        oauthRefreshTokenHash: 'old-hash'
      }
    });
  });
});
