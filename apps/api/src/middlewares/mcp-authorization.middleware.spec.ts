import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { ImpersonationService } from '@ghostfolio/api/services/impersonation/impersonation.service';
import { UserService } from '@ghostfolio/api/services/user/user.service';
import { HEADER_KEY_TOKEN } from '@ghostfolio/common/config';

import {
  OAuthError,
  OAuthErrorCode,
  OAuthTokenVerifier
} from '@modelcontextprotocol/server';
import { Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';

import { createMcpAuthorizationMiddleware } from './mcp-authorization.middleware';

describe('createMcpAuthorizationMiddleware', () => {
  let configurationService: ConfigurationService;
  let impersonationService: ImpersonationService;
  let mockConfig: Record<string, any>;
  let mockRequest: Partial<Request>;
  let mockResponse: Partial<Response>;
  let nextFunction: jest.Mock;
  let userService: UserService;

  beforeEach(() => {
    mockConfig = {
      ENABLE_FEATURE_MCP: true,
      ENABLE_FEATURE_MCP_OAUTH: false,
      ENABLE_FEATURE_SUBSCRIPTION: false,
      ROOT_URL: 'http://localhost:3333'
    };

    configurationService = {
      get: jest.fn((key: string) => {
        return mockConfig[key];
      })
    } as unknown as ConfigurationService;

    impersonationService = {
      resolve: jest.fn()
    } as unknown as ImpersonationService;

    userService = {
      isDailyRequestLimitExceeded: jest.fn(),
      updateAnalytics: jest.fn(),
      user: jest.fn()
    } as unknown as UserService;

    mockRequest = {
      headers: {}
    };

    mockResponse = {
      json: jest.fn().mockReturnThis(),
      setHeader: jest.fn().mockReturnThis(),
      status: jest.fn().mockReturnThis()
    };

    nextFunction = jest.fn();
  });

  it('returns 401 challenge with only realm when token is missing and OAuth is disabled', async () => {
    mockConfig.ENABLE_FEATURE_MCP_OAUTH = false;
    jest.mocked(impersonationService.resolve).mockResolvedValueOnce({
      isActive: false
    } as any);

    const middleware = createMcpAuthorizationMiddleware({
      configurationService,
      impersonationService,
      userService
    });

    await middleware(
      mockRequest as Request,
      mockResponse as Response,
      nextFunction
    );

    expect(mockResponse.status).toHaveBeenCalledWith(StatusCodes.UNAUTHORIZED);
    expect(mockResponse.setHeader).toHaveBeenCalledWith(
      'WWW-Authenticate',
      'Bearer realm="Ghostfolio"'
    );
    expect(nextFunction).not.toHaveBeenCalled();
  });

  it('returns 401 challenge with resource_metadata when token is missing and OAuth is enabled', async () => {
    mockConfig.ENABLE_FEATURE_MCP_OAUTH = true;
    jest.mocked(impersonationService.resolve).mockResolvedValueOnce({
      isActive: false
    } as any);

    const middleware = createMcpAuthorizationMiddleware({
      configurationService,
      impersonationService,
      userService
    });

    await middleware(
      mockRequest as Request,
      mockResponse as Response,
      nextFunction
    );

    expect(mockResponse.status).toHaveBeenCalledWith(StatusCodes.UNAUTHORIZED);
    expect(mockResponse.setHeader).toHaveBeenCalledWith(
      'WWW-Authenticate',
      'Bearer realm="Ghostfolio", resource_metadata="http://localhost:3333/.well-known/oauth-protected-resource/mcp"'
    );
    expect(nextFunction).not.toHaveBeenCalled();
  });

  it('returns 401 with invalid_token when token is invalid and OAuth is enabled', async () => {
    mockConfig.ENABLE_FEATURE_MCP_OAUTH = true;
    mockRequest.headers = {
      [HEADER_KEY_TOKEN.toLowerCase()]: 'Bearer invalid-token'
    };

    jest.mocked(impersonationService.resolve).mockResolvedValueOnce({
      isActive: false
    } as any);

    const middleware = createMcpAuthorizationMiddleware({
      configurationService,
      impersonationService,
      userService
    });

    await middleware(
      mockRequest as Request,
      mockResponse as Response,
      nextFunction
    );

    expect(mockResponse.status).toHaveBeenCalledWith(StatusCodes.UNAUTHORIZED);
    expect(mockResponse.setHeader).toHaveBeenCalledWith(
      'WWW-Authenticate',
      'Bearer realm="Ghostfolio", resource_metadata="http://localhost:3333/.well-known/oauth-protected-resource/mcp", error="invalid_token", error_description="The access cannot be resolved"'
    );
    expect(nextFunction).not.toHaveBeenCalled();
  });

  it('calls next() when access resolves successfully', async () => {
    const impersonation = {
      isActive: true,
      userId: 'test-user-id'
    };

    mockRequest.headers = {
      [HEADER_KEY_TOKEN.toLowerCase()]: 'Bearer valid-access-id'
    };

    jest
      .mocked(impersonationService.resolve)
      .mockResolvedValueOnce(impersonation as any);

    const middleware = createMcpAuthorizationMiddleware({
      configurationService,
      impersonationService,
      userService
    });

    await middleware(
      mockRequest as any,
      mockResponse as Response,
      nextFunction
    );

    expect(nextFunction).toHaveBeenCalled();
    expect((mockRequest as any).impersonationOfBearerToken).toBe(impersonation);
  });

  describe('with OAuth opaque access tokens', () => {
    let oauthTokenService: jest.Mocked<OAuthTokenVerifier>;

    beforeEach(() => {
      mockConfig.ENABLE_FEATURE_MCP_OAUTH = true;
      oauthTokenService = {
        verifyAccessToken: jest.fn()
      };
    });

    it('verifies a valid gfoa_ bearer token and resolves impersonation with allowOAuthAccess', async () => {
      const impersonation = {
        accessId: 'oauth-access-id',
        isActive: true,
        userId: 'test-user-id'
      };

      mockRequest.headers = {
        [HEADER_KEY_TOKEN.toLowerCase()]: 'Bearer gfoa_valid-token'
      };

      oauthTokenService.verifyAccessToken.mockResolvedValueOnce({
        clientId: 'https://client.example.com/client.json',
        expiresAt: Math.floor(Date.now() / 1000) + 3600,
        extra: {
          accessId: 'oauth-access-id',
          userId: 'test-user-id'
        },
        resource: new URL('http://localhost:3333/mcp'),
        scopes: ['portfolio:read'],
        token: 'gfoa_valid-token'
      });

      jest
        .mocked(impersonationService.resolve)
        .mockResolvedValueOnce(impersonation as any);

      const middleware = createMcpAuthorizationMiddleware({
        configurationService,
        impersonationService,
        oauthTokenService,
        userService
      });

      await middleware(
        mockRequest as any,
        mockResponse as Response,
        nextFunction
      );

      expect(impersonationService.resolve).toHaveBeenCalledWith({
        allowOAuthAccess: true,
        impersonationId: 'oauth-access-id',
        types: ['MCP']
      });
      expect(nextFunction).toHaveBeenCalled();
      expect((mockRequest as any).impersonationOfBearerToken).toBe(
        impersonation
      );
    });

    it('normalizes extra whitespace in the Bearer header before verifying an OAuth token', async () => {
      const impersonation = {
        accessId: 'oauth-access-id',
        isActive: true,
        scopes: ['portfolio:read'],
        userId: 'test-user-id'
      };

      mockRequest.headers = {
        [HEADER_KEY_TOKEN.toLowerCase()]: 'Bearer  gfoa_valid-token'
      };

      oauthTokenService.verifyAccessToken.mockResolvedValueOnce({
        clientId: 'https://client.example.com/client.json',
        expiresAt: Math.floor(Date.now() / 1000) + 3600,
        extra: {
          accessId: 'oauth-access-id',
          userId: 'test-user-id'
        },
        resource: new URL('http://localhost:3333/mcp'),
        scopes: ['portfolio:read'],
        token: 'gfoa_valid-token'
      });

      jest
        .mocked(impersonationService.resolve)
        .mockResolvedValueOnce(impersonation as any);

      const middleware = createMcpAuthorizationMiddleware({
        configurationService,
        impersonationService,
        oauthTokenService,
        userService
      });

      await middleware(
        mockRequest as any,
        mockResponse as Response,
        nextFunction
      );

      expect(oauthTokenService.verifyAccessToken).toHaveBeenCalledWith(
        'gfoa_valid-token'
      );
      expect(nextFunction).toHaveBeenCalled();
    });

    it('returns 401 challenge via bearerAuthChallengeResponse when OAuth token is invalid', async () => {
      mockRequest.headers = {
        [HEADER_KEY_TOKEN.toLowerCase()]: 'Bearer gfoa_bad-token'
      };

      oauthTokenService.verifyAccessToken.mockRejectedValueOnce(
        new OAuthError(OAuthErrorCode.InvalidToken, 'Invalid access token')
      );

      const middleware = createMcpAuthorizationMiddleware({
        configurationService,
        impersonationService,
        oauthTokenService,
        userService
      });

      await middleware(
        mockRequest as any,
        mockResponse as Response,
        nextFunction
      );

      expect(mockResponse.status).toHaveBeenCalledWith(
        StatusCodes.UNAUTHORIZED
      );
      expect(mockResponse.setHeader).toHaveBeenCalledWith(
        'WWW-Authenticate',
        expect.stringContaining(
          'resource_metadata="http://localhost:3333/.well-known/oauth-protected-resource/mcp"'
        )
      );
      expect(nextFunction).not.toHaveBeenCalled();
    });

    it('returns 401 when the linked OAuth Access record was revoked', async () => {
      mockRequest.headers = {
        [HEADER_KEY_TOKEN.toLowerCase()]: 'Bearer gfoa_revoked-access-token'
      };

      oauthTokenService.verifyAccessToken.mockResolvedValueOnce({
        clientId: 'https://client.example.com/client.json',
        expiresAt: Math.floor(Date.now() / 1000) + 3600,
        extra: {
          accessId: 'deleted-access-id',
          userId: 'test-user-id'
        },
        resource: new URL('http://localhost:3333/mcp'),
        scopes: ['portfolio:read'],
        token: 'gfoa_revoked-access-token'
      });

      jest.mocked(impersonationService.resolve).mockResolvedValueOnce({
        isActive: false
      } as any);

      const middleware = createMcpAuthorizationMiddleware({
        configurationService,
        impersonationService,
        oauthTokenService,
        userService
      });

      await middleware(
        mockRequest as any,
        mockResponse as Response,
        nextFunction
      );

      expect(mockResponse.status).toHaveBeenCalledWith(
        StatusCodes.UNAUTHORIZED
      );
      expect(nextFunction).not.toHaveBeenCalled();
    });

    it('does not verify the token if OAuth is disabled', async () => {
      mockConfig.ENABLE_FEATURE_MCP_OAUTH = false;
      mockRequest.headers = {
        [HEADER_KEY_TOKEN.toLowerCase()]: 'Bearer gfoa_valid-token'
      };
      jest.mocked(impersonationService.resolve).mockResolvedValueOnce({
        isActive: false
      } as any);

      const middleware = createMcpAuthorizationMiddleware({
        configurationService,
        impersonationService,
        oauthTokenService,
        userService
      });

      await middleware(
        mockRequest as any,
        mockResponse as Response,
        nextFunction
      );

      expect(oauthTokenService.verifyAccessToken).not.toHaveBeenCalled();
      expect(mockResponse.status).toHaveBeenCalledWith(
        StatusCodes.UNAUTHORIZED
      );
    });

    it('returns 401 for a token of another resource', async () => {
      mockRequest.headers = {
        [HEADER_KEY_TOKEN.toLowerCase()]: 'Bearer gfoa_other-resource'
      };
      oauthTokenService.verifyAccessToken.mockResolvedValueOnce({
        clientId: 'https://client.example.com/client.json',
        expiresAt: Math.floor(Date.now() / 1000) + 3600,
        extra: { accessId: 'oauth-access-id' },
        resource: new URL('https://other.example.com/mcp'),
        scopes: ['portfolio:read'],
        token: 'gfoa_other-resource'
      });

      const middleware = createMcpAuthorizationMiddleware({
        configurationService,
        impersonationService,
        oauthTokenService,
        userService
      });

      await middleware(
        mockRequest as any,
        mockResponse as Response,
        nextFunction
      );

      expect(impersonationService.resolve).not.toHaveBeenCalled();
      expect(mockResponse.status).toHaveBeenCalledWith(
        StatusCodes.UNAUTHORIZED
      );
    });

    it('passes an unexpected error to the error handler', async () => {
      const error = new Error('Database is not available');

      mockRequest.headers = {
        [HEADER_KEY_TOKEN.toLowerCase()]: 'Bearer gfoa_valid-token'
      };
      oauthTokenService.verifyAccessToken.mockRejectedValueOnce(error);

      const middleware = createMcpAuthorizationMiddleware({
        configurationService,
        impersonationService,
        oauthTokenService,
        userService
      });

      await middleware(
        mockRequest as any,
        mockResponse as Response,
        nextFunction
      );

      expect(nextFunction).toHaveBeenCalledWith(error);
    });
  });
});
