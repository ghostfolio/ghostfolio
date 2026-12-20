import { createMcpAuthorizationMiddleware } from '@ghostfolio/api/middlewares/mcp-authorization.middleware';
import { AccessService } from '@ghostfolio/api/services/access/access.service';
import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { ImpersonationService } from '@ghostfolio/api/services/impersonation/impersonation.service';
import { RedisCacheService } from '@ghostfolio/api/services/redis-cache/redis-cache.service';
import { UserService } from '@ghostfolio/api/services/user/user.service';
import { scopes } from '@ghostfolio/common/scopes';
import type { ImpersonationContext } from '@ghostfolio/common/types';

import { HttpException, HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import ms from 'ms';
import { createHash } from 'node:crypto';

import { OAuthClientMetadata } from './interfaces/oauth-client-metadata.interface';
import { OAuthAuthorizeService } from './oauth-authorize.service';
import { OAuthClientService } from './oauth-client.service';
import { OAuthMetadataController } from './oauth-metadata.controller';
import { OAuthStorageService } from './oauth-storage.service';
import { OAuthTokenController } from './oauth-token.controller';
import { OAuthTokenService } from './oauth-token.service';

interface StoredAccessRecord {
  alias?: string;
  expiresAt: Date;
  id: string;
  oauthRefreshTokenHash?: string | null;
  scopes: string[];
  settings: Record<string, unknown>;
  type: 'MCP' | 'PRIVATE' | 'PUBLIC';
  userId: string;
}

describe('MCP OAuth 2.1 flow', () => {
  const clientId = 'https://client.example.com/client.json';
  const codeVerifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
  const codeChallenge = createHash('sha256')
    .update(codeVerifier)
    .digest('base64url');
  const redirectUri = 'http://127.0.0.1:6274/callback';
  const rootUrl = 'https://ghostfolio.example.com';
  const resource = `${rootUrl}/mcp`;
  const userId = 'user-123';

  const clientMetadata: OAuthClientMetadata = {
    client_id: clientId,
    client_name: 'Example MCP Client',
    grant_types: ['authorization_code', 'refresh_token'],
    redirect_uris: [redirectUri],
    response_types: ['code']
  };

  let accessStore: Map<string, StoredAccessRecord>;
  let authorizeService: OAuthAuthorizeService;
  let mcpAuthMiddleware: ReturnType<typeof createMcpAuthorizationMiddleware>;
  let metadataController: OAuthMetadataController;
  let nextAccessSeq: number;
  let redisStore: Map<string, string>;
  let tokenController: OAuthTokenController;
  let tokenService: OAuthTokenService;

  function createMockResponse() {
    const headers: Record<string, string> = {};
    const json = jest.fn();
    const send = jest.fn();
    const status = jest.fn().mockReturnValue({ json, send });
    const setHeader = jest.fn((key: string, value: string) => {
      headers[key.toLowerCase()] = value;
    });

    return {
      headers,
      json,
      response: { json, send, setHeader, status } as unknown as Response,
      send,
      setHeader,
      status
    };
  }

  function createMockRequest(authorizationHeader?: string) {
    return {
      headers: authorizationHeader
        ? { authorization: authorizationHeader }
        : {},
      method: 'POST',
      url: '/mcp'
    } as unknown as Request & {
      impersonationOfBearerToken?: ImpersonationContext;
    };
  }

  async function completeAuthorizationGrant({
    state = 'state-xyz'
  }: {
    state?: string;
  } = {}) {
    const preview = await authorizeService.preview({
      client_id: clientId,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      redirect_uri: redirectUri,
      resource,
      response_type: 'code',
      state
    });

    expect('clientId' in preview).toBe(true);

    const { redirectUrl } = await authorizeService.consent(
      {
        approved: true,
        client_id: clientId,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
        expiresAt: new Date(Date.now() + ms('1 day')).toISOString(),
        redirect_uri: redirectUri,
        resource,
        response_type: 'code',
        scopes: [scopes.portfolioRead],
        state
      },
      userId
    );

    const parsedRedirect = new URL(redirectUrl);
    const code = parsedRedirect.searchParams.get('code');

    expect(code).toBeTruthy();
    expect(parsedRedirect.searchParams.get('state')).toBe(state);
    expect(parsedRedirect.searchParams.get('iss')).toBe(rootUrl);

    const { response } = createMockResponse();

    return tokenController.token(
      {
        code,
        resource,
        client_id: clientId,
        code_verifier: codeVerifier,
        grant_type: 'authorization_code',
        redirect_uri: redirectUri
      },
      response
    );
  }

  beforeEach(() => {
    accessStore = new Map();
    nextAccessSeq = 1;
    redisStore = new Map();

    const configurationService = {
      get: jest.fn((key: string) => {
        switch (key) {
          case 'ENABLE_FEATURE_MCP':
          case 'ENABLE_FEATURE_MCP_OAUTH':
            return true;
          case 'ROOT_URL':
            return rootUrl;
          default:
            return false;
        }
      })
    } as unknown as ConfigurationService;

    const redisCacheService = {
      get: jest.fn(async (key: string) => redisStore.get(key) ?? null),
      remove: jest.fn(async (key: string) => {
        redisStore.delete(key);
      }),
      removeIfExists: jest.fn(async (key: string) => redisStore.delete(key)),
      set: jest.fn(async (key: string, value: string) => {
        redisStore.set(key, value);
      })
    } as unknown as RedisCacheService;

    const accessService = {
      access: jest.fn(
        async (where: { oauthRefreshTokenHash?: string; type?: string }) => {
          for (const record of accessStore.values()) {
            if (
              where.oauthRefreshTokenHash &&
              record.oauthRefreshTokenHash === where.oauthRefreshTokenHash &&
              (!where.type || record.type === where.type)
            ) {
              return record;
            }
          }

          return null;
        }
      ),
      createAccess: jest.fn(async (data: Prisma.AccessCreateInput) => {
        const id = `access-uuid-${nextAccessSeq++}`;
        const record: StoredAccessRecord = {
          id,
          alias: data.alias ?? undefined,
          expiresAt:
            data.expiresAt instanceof Date
              ? data.expiresAt
              : new Date(data.expiresAt ?? Date.now()),
          oauthRefreshTokenHash: data.oauthRefreshTokenHash ?? null,
          scopes: Array.isArray(data.scopes) ? (data.scopes as string[]) : [],
          settings: (data.settings as Record<string, unknown>) ?? {},
          type: data.type ?? 'MCP',
          userId: data.user.connect?.id ?? userId
        };

        accessStore.set(id, record);

        return record;
      }),
      deleteAccessIfExists: jest.fn(async (id: string) => {
        accessStore.delete(id);
      }),
      isExpired: jest.fn(({ expiresAt }: { expiresAt: Date | null }) =>
        Boolean(expiresAt && expiresAt.getTime() <= Date.now())
      ),
      rotateOAuthRefreshToken: jest.fn(
        async ({
          id,
          newRefreshTokenHash,
          oldRefreshTokenHash
        }: {
          id: string;
          newRefreshTokenHash: string;
          oldRefreshTokenHash: string;
        }) => {
          const record = accessStore.get(id);

          if (record?.oauthRefreshTokenHash !== oldRefreshTokenHash) {
            return 0;
          }

          record.oauthRefreshTokenHash = newRefreshTokenHash;

          return 1;
        }
      )
    } as unknown as AccessService;

    const oauthClientService = {
      getClient: jest.fn().mockResolvedValue(clientMetadata),
      validateRedirectUri: jest.fn((client: OAuthClientMetadata, uri: string) =>
        client.redirect_uris.includes(uri)
      )
    } as unknown as OAuthClientService;

    const oauthStorageService = new OAuthStorageService(redisCacheService);

    metadataController = new OAuthMetadataController(configurationService);
    authorizeService = new OAuthAuthorizeService(
      configurationService,
      oauthClientService,
      oauthStorageService
    );
    tokenService = new OAuthTokenService(
      accessService,
      configurationService,
      oauthClientService,
      oauthStorageService
    );
    tokenController = new OAuthTokenController(
      configurationService,
      tokenService
    );

    const impersonationService = {
      resolve: jest.fn(
        async ({
          allowOAuthAccess,
          impersonationId,
          types
        }: {
          allowOAuthAccess?: boolean;
          impersonationId?: string;
          types?: string[];
        }) => {
          if (!impersonationId) {
            return { isActive: false };
          }

          const record = accessStore.get(impersonationId);

          if (
            !record ||
            types?.includes(record.type) === false ||
            (!allowOAuthAccess && Boolean(record.settings?.oauth))
          ) {
            return { isActive: false };
          }

          return {
            isActive: true,
            scopes: record.scopes,
            userId: record.userId,
            userSettings: {}
          };
        }
      )
    } as unknown as ImpersonationService;

    const userService = {
      isDailyRequestLimitExceeded: jest.fn().mockResolvedValue(false),
      updateAnalytics: jest.fn(),
      user: jest.fn().mockResolvedValue({
        id: userId,
        role: 'USER'
      })
    } as unknown as UserService;

    mcpAuthMiddleware = createMcpAuthorizationMiddleware({
      configurationService,
      impersonationService,
      oauthTokenService: tokenService,
      userService
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('completes discovery, consent, token exchange, authenticated MCP call, and static UUID compatibility', async () => {
    const unauthReq = createMockRequest();
    const unauthRes = createMockResponse();
    const unauthNext = jest.fn() as NextFunction;

    await mcpAuthMiddleware(unauthReq, unauthRes.response, unauthNext);

    expect(unauthNext).not.toHaveBeenCalled();
    expect(unauthRes.status).toHaveBeenCalledWith(StatusCodes.UNAUTHORIZED);
    expect(unauthRes.headers['www-authenticate']).toContain(
      `resource_metadata="${rootUrl}/.well-known/oauth-protected-resource/mcp"`
    );

    const protectedResource = metadataController.getProtectedResourceMetadata();
    const authServer = metadataController.getAuthorizationServerMetadata();

    expect(protectedResource.resource).toBe(resource);
    expect(protectedResource.authorization_servers).toEqual([rootUrl]);
    expect(authServer.authorization_endpoint).toBe(
      `${rootUrl}/oauth/authorize`
    );
    expect(authServer.token_endpoint).toBe(`${rootUrl}/api/v1/oauth/token`);
    expect(authServer.code_challenge_methods_supported).toEqual(['S256']);
    expect(authServer.authorization_response_iss_parameter_supported).toBe(
      true
    );

    const tokenResponse = await completeAuthorizationGrant();

    expect(tokenResponse.token_type).toBe('Bearer');
    expect(tokenResponse.access_token).toMatch(/^gfoa_/);
    expect(tokenResponse.refresh_token).toBeTruthy();
    expect(accessStore.size).toBe(1);

    const oauthReq = createMockRequest(`Bearer ${tokenResponse.access_token}`);
    const oauthRes = createMockResponse();
    const oauthNext = jest.fn() as NextFunction;

    await mcpAuthMiddleware(oauthReq, oauthRes.response, oauthNext);

    expect(oauthNext).toHaveBeenCalledTimes(1);
    expect(oauthReq.impersonationOfBearerToken).toEqual(
      expect.objectContaining({
        isActive: true,
        userId
      })
    );

    const staticId = '11111111-2222-3333-4444-555555555555';
    accessStore.set(staticId, {
      expiresAt: new Date(Date.now() + ms('1 day')),
      id: staticId,
      scopes: [scopes.portfolioRead],
      settings: {},
      type: 'MCP',
      userId
    });

    const staticReq = createMockRequest(`Bearer ${staticId}`);
    const staticRes = createMockResponse();
    const staticNext = jest.fn() as NextFunction;

    await mcpAuthMiddleware(staticReq, staticRes.response, staticNext);

    expect(staticNext).toHaveBeenCalledTimes(1);
    expect(staticReq.impersonationOfBearerToken).toEqual(
      expect.objectContaining({ isActive: true })
    );
  });

  it('rejects the id of an OAuth access as a static bearer token', async () => {
    await completeAuthorizationGrant();

    const [accessId] = Array.from(accessStore.keys());
    const request = createMockRequest(`Bearer ${accessId}`);
    const { response, status } = createMockResponse();
    const next = jest.fn() as NextFunction;

    await mcpAuthMiddleware(request, response, next);

    expect(next).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(StatusCodes.UNAUTHORIZED);
  });

  it('rotates refresh tokens and revokes access on refresh token replay', async () => {
    const initialTokens = await completeAuthorizationGrant();
    const { response: refreshRes } = createMockResponse();

    const rotatedTokens = await tokenController.token(
      {
        resource,
        client_id: clientId,
        grant_type: 'refresh_token',
        refresh_token: initialTokens.refresh_token
      },
      refreshRes
    );

    expect(rotatedTokens.access_token).not.toBe(initialTokens.access_token);
    expect(rotatedTokens.refresh_token).not.toBe(initialTokens.refresh_token);

    // New access token works on /mcp
    const mcpReq = createMockRequest(`Bearer ${rotatedTokens.access_token}`);
    const mcpRes = createMockResponse();
    const mcpNext = jest.fn() as NextFunction;

    await mcpAuthMiddleware(mcpReq, mcpRes.response, mcpNext);

    expect(mcpNext).toHaveBeenCalledTimes(1);

    // Replay old refresh token after grace period -> revokes Access
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 10_000);

    const { response: replayRes } = createMockResponse();

    await expect(
      tokenController.token(
        {
          resource,
          client_id: clientId,
          grant_type: 'refresh_token',
          refresh_token: initialTokens.refresh_token
        },
        replayRes
      )
    ).rejects.toThrow(HttpException);

    nowSpy.mockRestore();

    expect(accessStore.size).toBe(0);

    // Active access token is immediately rejected after replay revocation
    const revokedReq = createMockRequest(
      `Bearer ${rotatedTokens.access_token}`
    );
    const revokedRes = createMockResponse();
    const revokedNext = jest.fn() as NextFunction;

    await mcpAuthMiddleware(revokedReq, revokedRes.response, revokedNext);

    expect(revokedNext).not.toHaveBeenCalled();
    expect(revokedRes.status).toHaveBeenCalledWith(StatusCodes.UNAUTHORIZED);
  });

  it('immediately rejects access and refresh tokens when the Access record is deleted', async () => {
    const tokens = await completeAuthorizationGrant();
    const [accessId] = Array.from(accessStore.keys());

    // Simulate user deleting the Access record in My Ghostfolio -> Access
    accessStore.delete(accessId);

    // Active access token is rejected on /mcp
    const mcpReq = createMockRequest(`Bearer ${tokens.access_token}`);
    const mcpRes = createMockResponse();
    const mcpNext = jest.fn() as NextFunction;

    await mcpAuthMiddleware(mcpReq, mcpRes.response, mcpNext);

    expect(mcpNext).not.toHaveBeenCalled();
    expect(mcpRes.status).toHaveBeenCalledWith(StatusCodes.UNAUTHORIZED);

    // Refresh token exchange fails with 400 invalid_grant
    const { response: refreshRes } = createMockResponse();

    let caughtError: unknown;

    try {
      await tokenController.token(
        {
          resource,
          client_id: clientId,
          grant_type: 'refresh_token',
          refresh_token: tokens.refresh_token
        },
        refreshRes
      );
    } catch (error) {
      caughtError = error;
    }

    expect(caughtError).toBeInstanceOf(HttpException);
    expect((caughtError as HttpException).getStatus()).toBe(
      HttpStatus.BAD_REQUEST
    );
    expect((caughtError as HttpException).getResponse()).toEqual(
      expect.objectContaining({ error: 'invalid_grant' })
    );
  });
});
