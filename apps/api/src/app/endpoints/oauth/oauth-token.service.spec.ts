import { AccessService } from '@ghostfolio/api/services/access/access.service';
import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { scopes } from '@ghostfolio/common/scopes';
import { AccessWithGranteeUser } from '@ghostfolio/common/types';

import { OAuthError, OAuthErrorCode } from '@modelcontextprotocol/server';
import { Access } from '@prisma/client';
import { addDays, addMinutes, subDays } from 'date-fns';
import ms from 'ms';
import { createHash } from 'node:crypto';

import { OAuthAuthorizationCode } from './interfaces/oauth-authorization-code.interface';
import { OAuthClientMetadata } from './interfaces/oauth-client-metadata.interface';
import { OAuthClientService } from './oauth-client.service';
import { OAuthStorageService } from './oauth-storage.service';
import {
  OAUTH_ACCESS_TOKEN_PREFIX,
  OAuthTokenService
} from './oauth-token.service';

describe('OAuthTokenService', () => {
  let accessService: jest.Mocked<
    Pick<
      AccessService,
      | 'access'
      | 'createAccess'
      | 'deleteAccessIfExists'
      | 'isExpired'
      | 'rotateOAuthRefreshToken'
    >
  >;
  let configurationService: ConfigurationService;
  let oauthClientService: jest.Mocked<Pick<OAuthClientService, 'getClient'>>;
  let oauthStorageService: jest.Mocked<
    Pick<
      OAuthStorageService,
      | 'consumeAuthorizationCode'
      | 'getAccessToken'
      | 'getUsedAuthorizationCode'
      | 'getUsedRefreshToken'
      | 'markAuthorizationCodeUsed'
      | 'markRefreshTokenUsed'
      | 'storeAccessToken'
    >
  >;
  let service: OAuthTokenService;

  const codeVerifier = 'a'.repeat(64);
  const codeChallenge = createHash('sha256')
    .update(codeVerifier)
    .digest('base64url');
  const clientId = 'https://client.example.com/client.json';
  const redirectUri = 'http://127.0.0.1:4321/callback';
  const resource = 'https://ghostfol.io/mcp';
  const userId = 'user-123';

  const validClient: OAuthClientMetadata = {
    client_id: clientId,
    client_name: 'VS Code MCP',
    grant_types: ['authorization_code', 'refresh_token', 'device_code'],
    redirect_uris: [redirectUri],
    response_types: ['code']
  };

  const validAuthCode: OAuthAuthorizationCode = {
    clientId,
    codeChallenge,
    codeChallengeMethod: 'S256',
    expiresAt: addDays(new Date(), 30).toISOString(),
    redirectUri,
    resource,
    scopes: [scopes.portfolioRead, scopes.accountRead],
    userId
  };

  const validRequest = {
    client_id: clientId,
    code: 'valid-code',
    code_verifier: codeVerifier,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri,
    resource
  };

  beforeEach(() => {
    accessService = {
      access: jest.fn(),
      createAccess: jest.fn(),
      deleteAccessIfExists: jest.fn().mockResolvedValue(1),
      isExpired: jest.fn().mockReturnValue(false),
      rotateOAuthRefreshToken: jest.fn().mockResolvedValue(1)
    };

    configurationService = {
      get: jest.fn((key: string) => {
        if (key === 'ROOT_URL') {
          return 'https://ghostfol.io';
        }

        return undefined;
      })
    } as unknown as ConfigurationService;

    oauthClientService = {
      getClient: jest.fn().mockResolvedValue(validClient)
    };

    oauthStorageService = {
      consumeAuthorizationCode: jest.fn().mockResolvedValue(validAuthCode),
      getAccessToken: jest.fn(),
      getUsedAuthorizationCode: jest.fn().mockResolvedValue(null),
      getUsedRefreshToken: jest.fn().mockResolvedValue(null),
      markAuthorizationCodeUsed: jest.fn().mockResolvedValue(undefined),
      markRefreshTokenUsed: jest.fn().mockResolvedValue(undefined),
      storeAccessToken: jest.fn().mockResolvedValue(undefined)
    };

    service = new OAuthTokenService(
      accessService as unknown as AccessService,
      configurationService,
      oauthClientService as unknown as OAuthClientService,
      oauthStorageService as unknown as OAuthStorageService
    );
  });

  describe('exchangeAuthorizationCode', () => {
    it('creates an OAuth-tagged MCP Access record with oauthRefreshTokenHash and issues opaque tokens', async () => {
      const expiresAt = addDays(new Date(), 30);

      accessService.createAccess.mockResolvedValueOnce({
        expiresAt,
        id: 'access-uuid-1',
        scopes: [scopes.accountRead, scopes.portfolioRead],
        type: 'MCP',
        userId
      } as unknown as Access);

      const response = await service.exchangeAuthorizationCode(validRequest);

      expect(response.token_type).toBe('Bearer');
      expect(response.access_token.startsWith(OAUTH_ACCESS_TOKEN_PREFIX)).toBe(
        true
      );
      expect(response.refresh_token?.startsWith('gfor_')).toBe(true);
      expect(response.expires_in).toBe(3600);
      expect(response.scope).toBe(
        `${scopes.accountRead} ${scopes.portfolioRead}`
      );

      const expectedRefreshTokenHash = createHash('sha256')
        .update(response.refresh_token!)
        .digest('hex');

      expect(accessService.createAccess).toHaveBeenCalledWith(
        expect.objectContaining({
          alias: 'VS Code MCP',
          oauthRefreshTokenHash: expectedRefreshTokenHash,
          scopes: [scopes.accountRead, scopes.portfolioRead],
          settings: {
            oauth: {
              clientId
            }
          },
          type: 'MCP',
          user: {
            connect: {
              id: userId
            }
          }
        })
      );

      expect(oauthStorageService.storeAccessToken).toHaveBeenCalledTimes(1);
      expect(
        oauthStorageService.markAuthorizationCodeUsed
      ).toHaveBeenCalledWith('valid-code', { accessId: 'access-uuid-1' });
    });

    it('omits refresh_token and oauthRefreshTokenHash when client grant_types does not include refresh_token', async () => {
      oauthClientService.getClient.mockResolvedValueOnce({
        ...validClient,
        grant_types: ['authorization_code']
      });
      accessService.createAccess.mockResolvedValueOnce({
        expiresAt: addDays(new Date(), 30),
        id: 'access-uuid-no-refresh',
        scopes: [scopes.accountRead, scopes.portfolioRead],
        type: 'MCP',
        userId
      } as unknown as Access);

      const response = await service.exchangeAuthorizationCode(validRequest);

      expect(response.access_token.startsWith(OAUTH_ACCESS_TOKEN_PREFIX)).toBe(
        true
      );
      expect(response.refresh_token).toBeUndefined();
      expect(accessService.createAccess).toHaveBeenCalledWith(
        expect.objectContaining({
          oauthRefreshTokenHash: undefined
        })
      );
    });

    it('maps client metadata OAuthError to invalid_client with a generic message', async () => {
      oauthClientService.getClient.mockRejectedValueOnce(
        new OAuthError(
          OAuthErrorCode.InvalidClientMetadata,
          'Resolved IP 169.254.169.254 is blocked'
        )
      );

      await expect(
        service.exchangeAuthorizationCode(validRequest)
      ).rejects.toMatchObject({
        code: OAuthErrorCode.InvalidClient,
        message: 'Unable to verify client metadata'
      });
    });

    it('rethrows non-OAuthError failures from client metadata lookup', async () => {
      const redisError = new Error('Redis connection lost');
      oauthClientService.getClient.mockRejectedValueOnce(redisError);

      await expect(
        service.exchangeAuthorizationCode(validRequest)
      ).rejects.toBe(redisError);
    });

    it('sanitizes client_name before storing it as Access.alias', async () => {
      oauthClientService.getClient.mockResolvedValueOnce({
        ...validClient,
        client_name: `\u0000Demo\nClient\t${'z'.repeat(120)}`
      });
      accessService.createAccess.mockResolvedValueOnce({
        expiresAt: addDays(new Date(), 30),
        id: 'access-uuid-sanitized',
        scopes: [scopes.accountRead, scopes.portfolioRead],
        type: 'MCP',
        userId
      } as unknown as Access);

      await service.exchangeAuthorizationCode(validRequest);

      expect(accessService.createAccess).toHaveBeenCalledWith(
        expect.objectContaining({
          alias: `Demo Client ${'z'.repeat(88)}`
        })
      );
    });

    it('revokes the created Access when an already-exchanged authorization code is replayed', async () => {
      oauthStorageService.consumeAuthorizationCode.mockResolvedValueOnce(null);
      oauthStorageService.getUsedAuthorizationCode.mockResolvedValueOnce({
        accessId: 'access-uuid-replayed'
      });

      await expect(
        service.exchangeAuthorizationCode(validRequest)
      ).rejects.toMatchObject({ code: OAuthErrorCode.InvalidGrant });

      expect(accessService.deleteAccessIfExists).toHaveBeenCalledWith(
        'access-uuid-replayed'
      );
      expect(oauthClientService.getClient).not.toHaveBeenCalled();
    });

    it('deletes the created Access if storing the initial access token fails', async () => {
      accessService.createAccess.mockResolvedValueOnce({
        expiresAt: addDays(new Date(), 30),
        id: 'access-uuid-orphan',
        scopes: [scopes.accountRead, scopes.portfolioRead],
        type: 'MCP',
        userId
      } as unknown as Access);
      oauthStorageService.storeAccessToken.mockRejectedValueOnce(
        new Error('Redis unavailable')
      );

      await expect(
        service.exchangeAuthorizationCode(validRequest)
      ).rejects.toThrow('Redis unavailable');

      expect(accessService.deleteAccessIfExists).toHaveBeenCalledWith(
        'access-uuid-orphan'
      );
      expect(
        oauthStorageService.markAuthorizationCodeUsed
      ).not.toHaveBeenCalled();
    });

    it('rejects an authorization code without scopes', async () => {
      oauthStorageService.consumeAuthorizationCode.mockResolvedValueOnce({
        ...validAuthCode,
        scopes: []
      });

      await expect(
        service.exchangeAuthorizationCode(validRequest)
      ).rejects.toMatchObject({ code: OAuthErrorCode.InvalidScope });

      expect(accessService.createAccess).not.toHaveBeenCalled();
    });

    it('rejects an authorization code for an access which has expired', async () => {
      accessService.isExpired.mockReturnValueOnce(true);

      await expect(
        service.exchangeAuthorizationCode(validRequest)
      ).rejects.toMatchObject({ code: OAuthErrorCode.InvalidGrant });

      expect(accessService.isExpired).toHaveBeenCalledWith({
        expiresAt: new Date(validAuthCode.expiresAt)
      });
      expect(accessService.createAccess).not.toHaveBeenCalled();
    });

    it('caps the lifetime of the access token to the expiration of the access', async () => {
      accessService.createAccess.mockResolvedValueOnce({
        expiresAt: addMinutes(new Date(), 10),
        id: 'access-uuid-1'
      } as unknown as Access);

      const { expires_in } =
        await service.exchangeAuthorizationCode(validRequest);

      expect(expires_in).toBeLessThanOrEqual(600);

      const [, , ttl] = oauthStorageService.storeAccessToken.mock.calls[0];

      expect(ttl).toBeLessThanOrEqual(ms('10 minutes'));
    });

    it('rejects when required parameters are missing', async () => {
      await expect(
        service.exchangeAuthorizationCode({
          client_id: clientId,
          grant_type: 'authorization_code'
        })
      ).rejects.toMatchObject({
        code: OAuthErrorCode.InvalidRequest
      });
    });

    it('rejects when resource parameter does not match this MCP server', async () => {
      await expect(
        service.exchangeAuthorizationCode({
          ...validRequest,
          resource: 'https://other-server.example.com/mcp'
        })
      ).rejects.toMatchObject({
        code: OAuthErrorCode.InvalidTarget
      });
    });

    it.each([
      { grant_types: ['client_credentials'] },
      { response_types: ['token'] }
    ])('rejects a client with %j', async (change) => {
      oauthClientService.getClient.mockResolvedValueOnce({
        ...validClient,
        ...change
      });

      await expect(
        service.exchangeAuthorizationCode(validRequest)
      ).rejects.toMatchObject({ code: OAuthErrorCode.UnauthorizedClient });
    });

    it('does not load the client for an unknown authorization code', async () => {
      oauthStorageService.consumeAuthorizationCode.mockResolvedValueOnce(null);

      await expect(
        service.exchangeAuthorizationCode(validRequest)
      ).rejects.toMatchObject({ code: OAuthErrorCode.InvalidGrant });

      expect(oauthClientService.getClient).not.toHaveBeenCalled();
      expect(accessService.deleteAccessIfExists).not.toHaveBeenCalled();
    });

    it('rejects a wrong PKCE code_verifier', async () => {
      await expect(
        service.exchangeAuthorizationCode({
          ...validRequest,
          code_verifier: 'b'.repeat(64)
        })
      ).rejects.toMatchObject({ code: OAuthErrorCode.InvalidGrant });
    });

    it.each(['short', `${'a'.repeat(63)}!`, 'a'.repeat(129)])(
      'rejects the malformed PKCE code_verifier %s',
      async (malformedCodeVerifier) => {
        oauthStorageService.consumeAuthorizationCode.mockResolvedValueOnce({
          ...validAuthCode,
          codeChallenge: createHash('sha256')
            .update(malformedCodeVerifier)
            .digest('base64url')
        });

        await expect(
          service.exchangeAuthorizationCode({
            ...validRequest,
            code_verifier: malformedCodeVerifier
          })
        ).rejects.toMatchObject({ code: OAuthErrorCode.InvalidGrant });
      }
    );

    it.each([
      { clientId: 'https://other.example.com/client.json' },
      { redirectUri: 'http://127.0.0.1:9999/other' },
      { resource: 'https://other.example.com/mcp' }
    ])('rejects an authorization code with %j', async (change) => {
      oauthStorageService.consumeAuthorizationCode.mockResolvedValueOnce({
        ...validAuthCode,
        ...change
      });

      await expect(
        service.exchangeAuthorizationCode(validRequest)
      ).rejects.toMatchObject({ code: OAuthErrorCode.InvalidGrant });

      expect(accessService.createAccess).not.toHaveBeenCalled();
    });
  });

  describe('refreshAccessToken', () => {
    const existingRefreshToken = 'gfor_existing-refresh';
    const existingRefreshTokenHash = createHash('sha256')
      .update(existingRefreshToken)
      .digest('hex');

    const activeAccess = {
      expiresAt: addDays(new Date(), 30),
      id: 'access-uuid-1',
      oauthRefreshTokenHash: existingRefreshTokenHash,
      scopes: [scopes.portfolioRead],
      settings: {
        oauth: {
          clientId
        }
      },
      type: 'MCP',
      userId
    } as unknown as AccessWithGranteeUser;

    it('rotates tokens atomically under the same Access record and records the used hash', async () => {
      const callOrder: string[] = [];

      accessService.access.mockResolvedValueOnce(activeAccess);
      oauthStorageService.storeAccessToken.mockImplementationOnce(async () => {
        callOrder.push('storeAccessToken');
      });
      accessService.rotateOAuthRefreshToken.mockImplementationOnce(async () => {
        callOrder.push('rotateOAuthRefreshToken');
        return 1;
      });

      const response = await service.refreshAccessToken({
        client_id: clientId,
        grant_type: 'refresh_token',
        refresh_token: existingRefreshToken
      });

      expect(response.access_token.startsWith(OAUTH_ACCESS_TOKEN_PREFIX)).toBe(
        true
      );
      expect(response.refresh_token?.startsWith('gfor_')).toBe(true);
      expect(accessService.createAccess).not.toHaveBeenCalled();
      expect(accessService.access).toHaveBeenCalledWith({
        oauthRefreshTokenHash: existingRefreshTokenHash,
        type: 'MCP'
      });

      const expectedNewHash = createHash('sha256')
        .update(response.refresh_token!)
        .digest('hex');

      expect(accessService.rotateOAuthRefreshToken).toHaveBeenCalledWith({
        id: 'access-uuid-1',
        newRefreshTokenHash: expectedNewHash,
        oldRefreshTokenHash: existingRefreshTokenHash
      });
      expect(callOrder).toEqual([
        'storeAccessToken',
        'rotateOAuthRefreshToken'
      ]);
      expect(oauthStorageService.markRefreshTokenUsed).toHaveBeenCalledWith(
        existingRefreshTokenHash,
        expect.objectContaining({
          accessId: 'access-uuid-1',
          rotatedAt: expect.any(Number)
        }),
        expect.any(Number)
      );
    });

    it('rejects when the linked Access record was deleted or hash is unknown', async () => {
      accessService.access.mockResolvedValueOnce(null);

      await expect(
        service.refreshAccessToken({
          client_id: clientId,
          grant_type: 'refresh_token',
          refresh_token: existingRefreshToken
        })
      ).rejects.toMatchObject({
        code: OAuthErrorCode.InvalidGrant
      });

      expect(accessService.deleteAccessIfExists).not.toHaveBeenCalled();
    });

    it('does not revoke Access when a rotated refresh token is replayed within the 5s grace period', async () => {
      accessService.access.mockResolvedValueOnce(null);
      oauthStorageService.getUsedRefreshToken.mockResolvedValueOnce({
        accessId: 'access-uuid-1',
        rotatedAt: Date.now() - ms('2 seconds')
      });

      await expect(
        service.refreshAccessToken({
          client_id: clientId,
          grant_type: 'refresh_token',
          refresh_token: existingRefreshToken
        })
      ).rejects.toMatchObject({
        code: OAuthErrorCode.InvalidGrant
      });

      expect(accessService.deleteAccessIfExists).not.toHaveBeenCalled();
    });

    it('revokes Access when a rotated refresh token is replayed after the 5s grace period', async () => {
      accessService.access.mockResolvedValueOnce(null);
      oauthStorageService.getUsedRefreshToken.mockResolvedValueOnce({
        accessId: 'access-uuid-1',
        rotatedAt: Date.now() - ms('10 seconds')
      });

      await expect(
        service.refreshAccessToken({
          client_id: clientId,
          grant_type: 'refresh_token',
          refresh_token: existingRefreshToken
        })
      ).rejects.toMatchObject({
        code: OAuthErrorCode.InvalidGrant
      });

      expect(accessService.deleteAccessIfExists).toHaveBeenCalledWith(
        'access-uuid-1'
      );
    });

    it('rejects without revoking when a concurrent refresh wins the conditional rotation', async () => {
      accessService.access.mockResolvedValueOnce(activeAccess);
      accessService.rotateOAuthRefreshToken.mockResolvedValueOnce(0);

      await expect(
        service.refreshAccessToken({
          client_id: clientId,
          grant_type: 'refresh_token',
          refresh_token: existingRefreshToken
        })
      ).rejects.toMatchObject({
        code: OAuthErrorCode.InvalidGrant
      });

      expect(accessService.deleteAccessIfExists).not.toHaveBeenCalled();
      expect(oauthStorageService.markRefreshTokenUsed).not.toHaveBeenCalled();
    });

    it('preserves the existing refresh token when a DB lookup error occurs', async () => {
      accessService.access.mockRejectedValueOnce(new Error('DB unavailable'));

      await expect(
        service.refreshAccessToken({
          client_id: clientId,
          grant_type: 'refresh_token',
          refresh_token: existingRefreshToken
        })
      ).rejects.toThrow('DB unavailable');

      expect(accessService.rotateOAuthRefreshToken).not.toHaveBeenCalled();
      expect(accessService.deleteAccessIfExists).not.toHaveBeenCalled();
    });

    it('preserves the existing refresh token when storing the new access token in Redis fails', async () => {
      accessService.access.mockResolvedValueOnce(activeAccess);
      oauthStorageService.storeAccessToken.mockRejectedValueOnce(
        new Error('Redis unavailable')
      );

      await expect(
        service.refreshAccessToken({
          client_id: clientId,
          grant_type: 'refresh_token',
          refresh_token: existingRefreshToken
        })
      ).rejects.toThrow('Redis unavailable');

      expect(accessService.rotateOAuthRefreshToken).not.toHaveBeenCalled();
      expect(oauthStorageService.markRefreshTokenUsed).not.toHaveBeenCalled();
    });

    it('rejects when the linked Access record has expired', async () => {
      accessService.access.mockResolvedValueOnce({
        ...activeAccess,
        expiresAt: subDays(new Date(), 1)
      } as unknown as AccessWithGranteeUser);
      accessService.isExpired.mockReturnValueOnce(true);

      await expect(
        service.refreshAccessToken({
          client_id: clientId,
          grant_type: 'refresh_token',
          refresh_token: existingRefreshToken
        })
      ).rejects.toMatchObject({
        code: OAuthErrorCode.InvalidGrant
      });

      expect(accessService.rotateOAuthRefreshToken).not.toHaveBeenCalled();
    });

    it('rejects when client_id does not match Access settings.oauth.clientId', async () => {
      accessService.access.mockResolvedValueOnce({
        ...activeAccess,
        settings: {
          oauth: {
            clientId: 'https://other.example.com/client.json'
          }
        }
      } as unknown as AccessWithGranteeUser);

      await expect(
        service.refreshAccessToken({
          client_id: clientId,
          grant_type: 'refresh_token',
          refresh_token: existingRefreshToken
        })
      ).rejects.toMatchObject({ code: OAuthErrorCode.InvalidGrant });

      expect(oauthStorageService.storeAccessToken).not.toHaveBeenCalled();
      expect(accessService.rotateOAuthRefreshToken).not.toHaveBeenCalled();
    });

    it('rejects when resource parameter does not match this MCP server', async () => {
      await expect(
        service.refreshAccessToken({
          client_id: clientId,
          grant_type: 'refresh_token',
          refresh_token: existingRefreshToken,
          resource: 'https://other.example.com/mcp'
        })
      ).rejects.toMatchObject({ code: OAuthErrorCode.InvalidTarget });

      expect(accessService.access).not.toHaveBeenCalled();
    });

    it('rejects when the Access has no valid MCP scopes', async () => {
      accessService.access.mockResolvedValueOnce({
        ...activeAccess,
        scopes: []
      } as unknown as AccessWithGranteeUser);

      await expect(
        service.refreshAccessToken({
          client_id: clientId,
          grant_type: 'refresh_token',
          refresh_token: existingRefreshToken
        })
      ).rejects.toMatchObject({ code: OAuthErrorCode.InvalidScope });

      expect(oauthStorageService.storeAccessToken).not.toHaveBeenCalled();
      expect(accessService.rotateOAuthRefreshToken).not.toHaveBeenCalled();
    });

    it('caps the used-refresh-token marker TTL at 30 days for long-lived accesses', async () => {
      accessService.access.mockResolvedValueOnce({
        ...activeAccess,
        expiresAt: addDays(new Date(), 90)
      } as unknown as AccessWithGranteeUser);

      await service.refreshAccessToken({
        client_id: clientId,
        grant_type: 'refresh_token',
        refresh_token: existingRefreshToken
      });

      const [, , ttl] = oauthStorageService.markRefreshTokenUsed.mock.calls[0];

      expect(ttl).toBe(ms('30 days'));
    });

    it('gives the current scopes of the access', async () => {
      accessService.access.mockResolvedValueOnce({
        ...activeAccess,
        scopes: [scopes.watchlistRead]
      } as unknown as AccessWithGranteeUser);

      const { scope } = await service.refreshAccessToken({
        client_id: clientId,
        grant_type: 'refresh_token',
        refresh_token: existingRefreshToken
      });

      expect(scope).toBe(scopes.watchlistRead);
    });
  });

  describe('verifyAccessToken', () => {
    it('returns AuthInfo for a valid stored access token', async () => {
      const expiresAt = Math.floor(Date.now() / 1000) + 3600;

      oauthStorageService.getAccessToken.mockResolvedValueOnce({
        accessId: 'access-uuid-1',
        clientId,
        expiresAt,
        resource,
        scopes: [scopes.portfolioRead],
        userId
      });

      const authInfo = await service.verifyAccessToken('gfoa_valid');

      expect(authInfo).toEqual({
        clientId,
        expiresAt,
        extra: {
          accessId: 'access-uuid-1',
          userId
        },
        resource: new URL(resource),
        scopes: [scopes.portfolioRead],
        token: 'gfoa_valid'
      });
    });

    it('throws OAuthError(InvalidToken) when the access token is not found', async () => {
      oauthStorageService.getAccessToken.mockResolvedValueOnce(null);

      await expect(
        service.verifyAccessToken('gfoa_missing')
      ).rejects.toBeInstanceOf(OAuthError);
      await expect(
        service.verifyAccessToken('gfoa_missing')
      ).rejects.toMatchObject({
        code: OAuthErrorCode.InvalidToken
      });
    });
  });
});
