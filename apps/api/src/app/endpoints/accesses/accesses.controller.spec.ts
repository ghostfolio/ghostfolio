import { AccessService } from '@ghostfolio/api/services/access/access.service';
import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import type { RequestWithUser } from '@ghostfolio/common/types';

import { AccessController } from './access.controller';
import { AccessesController } from './accesses.controller';

describe.each([AccessController, AccessesController])('%p', (Controller) => {
  it('does not overwrite the settings of an access which OAuth created', async () => {
    const access = {
      id: 'access-uuid-1',
      oauthRefreshTokenHash: 'secret-refresh-token-hash',
      scopes: [],
      settings: {
        oauth: { clientId: 'https://client.example.com/client.json' }
      },
      type: 'MCP',
      userId: 'user-123'
    };

    const update = jest.fn().mockResolvedValue(access);

    const controller = new Controller(
      new AccessService({
        access: { findFirst: jest.fn().mockResolvedValue(access), update }
      } as unknown as PrismaService),
      {
        get: (key: string) => key === 'ENABLE_FEATURE_MCP'
      } as unknown as ConfigurationService,
      { user: { id: 'user-123' } } as RequestWithUser
    );

    const response = await controller.updateAccess(
      { alias: 'New name', expiresAt: '2099-01-01', id: access.id },
      access.id
    );

    const [{ data }] = update.mock.calls[0];

    expect(data.settings).toBeUndefined();
    expect(response).not.toHaveProperty('oauthRefreshTokenHash');

    if (Controller === AccessesController) {
      expect(response.settings).toEqual({
        oauth: { clientId: 'https://client.example.com/client.json' }
      });
    }
  });
});
