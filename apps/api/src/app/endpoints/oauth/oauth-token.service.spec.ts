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
import { OAuthStoredToken } from './interfaces/oauth-stored-token.interface';
import { OAuthClientService } from './oauth-client.service';
import { OAuthStorageService } from './oauth-storage.service';
import {
  OAUTH_ACCESS_TOKEN_PREFIX,
  OAuthTokenService
} from './oauth-token.service';

describe('OAuthTokenService', () => {
  let accessService: jest.Mocked<
    Pick<AccessService, 'access' | 'createAccess' | 'isExpired'>
  >;
  let configurationService: ConfigurationService;
  let oauthClientService: jest.Mocked<Pick<OAuthClientService, 'getClient'>>;
  let oauthStorageService: jest.Mocked<
    Pick<
      OAuthStorageService,
      | 'consumeAuthorizationCode'
      | 'consumeRefreshToken'
      | 'getAccessToken'
      | 'storeAccessToken'
      | 'storeRefreshToken'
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
      isExpired: jest.fn().mockReturnValue(false)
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
      consumeRefreshToken: jest.fn(),
      getAccessToken: jest.fn(),
      storeAccessToken: jest.fn().mockResolvedValue(undefined),
      storeRefreshToken: jest.fn().mockResolvedValue(undefined)
    };

    service = new OAuthTokenService(
      accessService as unknown as AccessService,
      configurationService,
      oauthClientService as unknown as OAuthClientService,
      oauthStorageService as unknown as OAuthStorageService
    );
  });

  describe('exchangeAuthorizationCode', () => {
    it('creates an OAuth-tagged MCP Access record and issues opaque tokens for a valid PKCE S256 request', async () => {
      const expiresAt = addDays(new Date(), 30);

      accessService.createAccess.mockResolvedValueOnce({
        expiresAt,
        id: 'access-uuid-1',
        scopes: [scopes.accountRead, scopes.portfolioRead],
        type: 'MCP',
        userId
      } as unknown as Access);

      const response = await service.exchangeAuthorizationCode({
        client_id: clientId,
        code: 'valid-code',
        code_verifier: codeVerifier,
        grant_type: 'authorization_code',
        redirect_uri: redirectUri,
        resource
      });

      expect(response.token_type).toBe('Bearer');
      expect(response.access_token.startsWith(OAUTH_ACCESS_TOKEN_PREFIX)).toBe(
        true
      );
      expect(response.refresh_token.startsWith('gfor_')).toBe(true);
      expect(response.expires_in).toBe(3600);
      expect(response.scope).toBe(
        `${scopes.accountRead} ${scopes.portfolioRead}`
      );

      expect(accessService.createAccess).toHaveBeenCalledWith(
        expect.objectContaining({
          alias: 'VS Code MCP',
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
      expect(oauthStorageService.storeRefreshToken).toHaveBeenCalledTimes(1);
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

    it('caps the lifetime of the tokens to the expiration of the access', async () => {
      accessService.createAccess.mockResolvedValueOnce({
        expiresAt: addMinutes(new Date(), 10),
        id: 'access-uuid-1'
      } as unknown as Access);

      const { expires_in } =
        await service.exchangeAuthorizationCode(validRequest);

      expect(expires_in).toBeLessThanOrEqual(600);

      for (const store of [
        oauthStorageService.storeAccessToken,
        oauthStorageService.storeRefreshToken
      ]) {
        const [, , ttl] = store.mock.calls[0];

        expect(ttl).toBeLessThanOrEqual(ms('10 minutes'));
      }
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
          client_id: clientId,
          code: 'valid-code',
          code_verifier: codeVerifier,
          grant_type: 'authorization_code',
          redirect_uri: redirectUri,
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
    const storedRefreshToken: OAuthStoredToken = {
      accessId: 'access-uuid-1',
      clientId,
      expiresAt: Math.floor(Date.now() / 1000) + 86400,
      resource,
      scopes: [scopes.portfolioRead],
      userId
    };

    it('rotates tokens under the same Access record when valid', async () => {
      oauthStorageService.consumeRefreshToken.mockResolvedValueOnce(
        storedRefreshToken
      );
      accessService.access.mockResolvedValueOnce({
        expiresAt: addDays(new Date(), 30),
        id: 'access-uuid-1',
        scopes: [scopes.portfolioRead],
        type: 'MCP',
        userId
      } as unknown as AccessWithGranteeUser);

      const response = await service.refreshAccessToken({
        client_id: clientId,
        grant_type: 'refresh_token',
        refresh_token: 'gfor_existing-refresh'
      });

      expect(response.access_token.startsWith(OAUTH_ACCESS_TOKEN_PREFIX)).toBe(
        true
      );
      expect(response.refresh_token.startsWith('gfor_')).toBe(true);
      expect(accessService.createAccess).not.toHaveBeenCalled();
      expect(oauthStorageService.storeAccessToken).toHaveBeenCalledWith(
        response.access_token,
        expect.objectContaining({ accessId: 'access-uuid-1', userId }),
        expect.any(Number)
      );
    });

    it('rejects when the linked Access record was deleted', async () => {
      oauthStorageService.consumeRefreshToken.mockResolvedValueOnce(
        storedRefreshToken
      );
      accessService.access.mockResolvedValueOnce(null);

      await expect(
        service.refreshAccessToken({
          client_id: clientId,
          grant_type: 'refresh_token',
          refresh_token: 'gfor_existing-refresh'
        })
      ).rejects.toMatchObject({
        code: OAuthErrorCode.InvalidGrant
      });
    });

    it('rejects when the linked Access record has expired', async () => {
      oauthStorageService.consumeRefreshToken.mockResolvedValueOnce(
        storedRefreshToken
      );
      accessService.access.mockResolvedValueOnce({
        expiresAt: subDays(new Date(), 1),
        id: 'access-uuid-1',
        scopes: [scopes.portfolioRead],
        type: 'MCP',
        userId
      } as unknown as AccessWithGranteeUser);
      accessService.isExpired.mockReturnValueOnce(true);

      await expect(
        service.refreshAccessToken({
          client_id: clientId,
          grant_type: 'refresh_token',
          refresh_token: 'gfor_existing-refresh'
        })
      ).rejects.toMatchObject({
        code: OAuthErrorCode.InvalidGrant
      });
    });

    it.each([
      { clientId: 'https://other.example.com/client.json' },
      { resource: 'https://other.example.com/mcp' }
    ])('rejects a refresh token with %j', async (change) => {
      oauthStorageService.consumeRefreshToken.mockResolvedValueOnce({
        ...storedRefreshToken,
        ...change
      });
      accessService.access.mockResolvedValueOnce({
        expiresAt: addDays(new Date(), 30),
        id: 'access-uuid-1',
        scopes: [scopes.portfolioRead]
      } as unknown as AccessWithGranteeUser);

      await expect(
        service.refreshAccessToken({
          client_id: clientId,
          grant_type: 'refresh_token',
          refresh_token: 'gfor_existing-refresh'
        })
      ).rejects.toMatchObject({ code: OAuthErrorCode.InvalidGrant });

      expect(oauthStorageService.storeAccessToken).not.toHaveBeenCalled();
    });

    it('gives the current scopes of the access', async () => {
      oauthStorageService.consumeRefreshToken.mockResolvedValueOnce(
        storedRefreshToken
      );
      accessService.access.mockResolvedValueOnce({
        expiresAt: addDays(new Date(), 30),
        id: 'access-uuid-1',
        scopes: [scopes.watchlistRead]
      } as unknown as AccessWithGranteeUser);

      const { scope } = await service.refreshAccessToken({
        client_id: clientId,
        grant_type: 'refresh_token',
        refresh_token: 'gfor_existing-refresh'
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

    it('throws OAuthError(InvalidToken) when access token is unknown', async () => {
      oauthStorageService.getAccessToken.mockResolvedValueOnce(null);

      await expect(service.verifyAccessToken('gfoa_missing')).rejects.toThrow(
        OAuthError
      );

      oauthStorageService.getAccessToken.mockResolvedValueOnce(null);

      await expect(
        service.verifyAccessToken('gfoa_missing')
      ).rejects.toMatchObject({
        code: OAuthErrorCode.InvalidToken
      });
    });
  });
});
