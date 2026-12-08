import { AccessService } from '@ghostfolio/api/services/access/access.service';
import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { RedisCacheService } from '@ghostfolio/api/services/redis-cache/redis-cache.service';
import { scopes } from '@ghostfolio/common/scopes';

import { OAuthError, OAuthErrorCode } from '@modelcontextprotocol/server';
import { BadRequestException, Logger } from '@nestjs/common';

import { OAuthAuthorizeConsentDto } from './dto/oauth-authorize-consent.dto';
import { OAuthAuthorizePreviewDto } from './dto/oauth-authorize-preview.dto';
import { OAuthClientMetadata } from './interfaces/oauth-client-metadata.interface';
import { OAuthAuthorizeService } from './oauth-authorize.service';
import { OAuthClientService } from './oauth-client.service';
import { OAuthStorageService } from './oauth-storage.service';
import { OAuthTokenService } from './oauth-token.service';

describe('OAuthAuthorizeService', () => {
  const clientId = 'https://client.example.com/client.json';
  const codeChallenge = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
  const redirectUri = 'http://127.0.0.1:6274/callback';
  const rootUrl = 'https://ghostfolio.example.com';
  const userId = 'user-123';

  const validClient: OAuthClientMetadata = {
    client_id: clientId,
    client_name: 'MCP Inspector',
    grant_types: ['authorization_code', 'refresh_token'],
    redirect_uris: ['http://127.0.0.1/callback'],
    response_types: ['code']
  };

  let configurationService: ConfigurationService;
  let oauthClientService: jest.Mocked<
    Pick<OAuthClientService, 'getClient' | 'validateRedirectUri'>
  >;
  let oauthStorageService: jest.Mocked<
    Pick<OAuthStorageService, 'storeAuthorizationCode'>
  >;
  let service: OAuthAuthorizeService;

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation();

    configurationService = {
      get: jest.fn((key: string) => {
        if (key === 'ROOT_URL') {
          return rootUrl;
        }

        return undefined;
      })
    } as unknown as ConfigurationService;

    oauthClientService = {
      getClient: jest.fn().mockResolvedValue(validClient),
      validateRedirectUri: jest.fn().mockReturnValue(true)
    };

    oauthStorageService = {
      storeAuthorizationCode: jest.fn().mockResolvedValue(undefined)
    };

    service = new OAuthAuthorizeService(
      configurationService,
      oauthClientService as unknown as OAuthClientService,
      oauthStorageService as unknown as OAuthStorageService
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const validPreviewDto: OAuthAuthorizePreviewDto = {
    client_id: clientId,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    redirect_uri: redirectUri,
    resource: `${rootUrl}/mcp`,
    response_type: 'code',
    state: 'opaque-state-123'
  };

  describe('preview', () => {
    it('returns verified client metadata and localhost flag for a valid request', async () => {
      const result = await service.preview(validPreviewDto);

      expect(result).toEqual({
        clientId,
        redirectUri,
        clientName: 'MCP Inspector',
        isLocalhostRedirect: true,
        redirectHost: '127.0.0.1:6274'
      });
    });

    it('sanitizes control characters and truncates client_name in preview', async () => {
      oauthClientService.getClient.mockResolvedValueOnce({
        ...validClient,
        client_name: `\u0000Evil\n\rClient\t${'x'.repeat(120)}`
      });

      const result = await service.preview(validPreviewDto);

      expect('clientName' in result && result.clientName).toBe(
        `Evil Client ${'x'.repeat(88)}`
      );
    });

    it('returns isLocalhostRedirect=false for non-loopback HTTPS redirect URIs', async () => {
      const httpsRedirect = 'https://app.example.com/oauth/callback';

      const result = await service.preview({
        ...validPreviewDto,
        redirect_uri: httpsRedirect
      });

      expect(result).toEqual({
        clientId,
        clientName: 'MCP Inspector',
        isLocalhostRedirect: false,
        redirectHost: 'app.example.com',
        redirectUri: httpsRedirect
      });
    });

    it('throws a generic 400 error without leaking internal CIMD errors', async () => {
      oauthClientService.getClient.mockRejectedValueOnce(
        new OAuthError(
          OAuthErrorCode.InvalidClientMetadata,
          'Resolved IP 169.254.169.254 is blocked'
        )
      );

      await expect(service.preview(validPreviewDto)).rejects.toThrow(
        new BadRequestException('Unable to verify client metadata')
      );
    });

    it('rethrows non-OAuthError failures from client metadata lookup', async () => {
      const error = new Error('Redis connection lost');

      oauthClientService.getClient.mockRejectedValueOnce(error);

      await expect(service.preview(validPreviewDto)).rejects.toBe(error);
    });

    it('throws 400 and never redirects when redirect_uri is not registered', async () => {
      oauthClientService.validateRedirectUri.mockReturnValueOnce(false);

      await expect(
        service.preview({
          ...validPreviewDto,
          response_type: 'token'
        })
      ).rejects.toThrow(new BadRequestException('Invalid redirect_uri'));
    });

    it('returns redirect error for invalid_request when response_type is missing', async () => {
      const result = await service.preview({
        ...validPreviewDto,
        response_type: undefined
      });

      expect('redirectUrl' in result).toBe(true);
      const url = new URL((result as { redirectUrl: string }).redirectUrl);

      expect(url.searchParams.get('error')).toBe('invalid_request');
      expect(url.searchParams.get('iss')).toBe(rootUrl);
      expect(url.searchParams.get('state')).toBe('opaque-state-123');
    });

    it('returns redirect error for unsupported_response_type after verifying client and redirect_uri', async () => {
      const result = await service.preview({
        ...validPreviewDto,
        redirect_uri: 'http://127.0.0.1:6274/callback?existing=1',
        response_type: 'token'
      });

      expect('redirectUrl' in result).toBe(true);
      const url = new URL((result as { redirectUrl: string }).redirectUrl);

      expect(url.searchParams.get('existing')).toBe('1');
      expect(url.searchParams.get('error')).toBe('unsupported_response_type');
      expect(url.searchParams.get('iss')).toBe(rootUrl);
      expect(url.searchParams.get('state')).toBe('opaque-state-123');
    });

    it('returns redirect error for missing or invalid PKCE code_challenge', async () => {
      const result = await service.preview({
        ...validPreviewDto,
        code_challenge: 'too-short'
      });

      expect('redirectUrl' in result).toBe(true);
      const url = new URL((result as { redirectUrl: string }).redirectUrl);

      expect(url.searchParams.get('error')).toBe('invalid_request');
      expect(url.searchParams.get('state')).toBe('opaque-state-123');
    });

    it.each([undefined, 'plain'])(
      'returns redirect error for invalid_request when code_challenge_method is %s',
      async (codeChallengeMethod) => {
        const result = await service.preview({
          ...validPreviewDto,
          code_challenge_method: codeChallengeMethod
        });

        expect('redirectUrl' in result).toBe(true);
        const url = new URL((result as { redirectUrl: string }).redirectUrl);

        expect(url.searchParams.get('error')).toBe('invalid_request');
        expect(url.searchParams.get('state')).toBe('opaque-state-123');
      }
    );

    it('returns redirect error for mismatched resource indicator', async () => {
      const result = await service.preview({
        ...validPreviewDto,
        resource: 'https://other.example.com/mcp'
      });

      expect('redirectUrl' in result).toBe(true);
      const url = new URL((result as { redirectUrl: string }).redirectUrl);

      expect(url.searchParams.get('error')).toBe('invalid_target');
      expect(url.searchParams.get('state')).toBe('opaque-state-123');
    });

    it('returns redirect error when client does not support authorization_code grant', async () => {
      oauthClientService.getClient.mockResolvedValueOnce({
        ...validClient,
        grant_types: ['client_credentials']
      });

      const result = await service.preview(validPreviewDto);

      expect('redirectUrl' in result).toBe(true);
      const url = new URL((result as { redirectUrl: string }).redirectUrl);

      expect(url.searchParams.get('error')).toBe('unauthorized_client');
    });
  });

  describe('consent', () => {
    const futureDate = '2099-01-01T23:59:59.999Z';

    const validApproveDto: OAuthAuthorizeConsentDto = {
      ...validPreviewDto,
      approved: true,
      expiresAt: futureDate,
      scopes: [scopes.accountRead, scopes.portfolioRead]
    };

    it('stores a single-use authorization code and returns redirectUrl with code and state on approval', async () => {
      const result = await service.consent(validApproveDto, userId);

      expect(oauthStorageService.storeAuthorizationCode).toHaveBeenCalledTimes(
        1
      );
      const [storedCode, storedData] =
        oauthStorageService.storeAuthorizationCode.mock.calls[0];

      expect(storedCode.length).toBeGreaterThanOrEqual(32);
      expect(storedData).toEqual({
        clientId,
        codeChallenge,
        redirectUri,
        userId,
        codeChallengeMethod: 'S256',
        expiresAt: futureDate,
        resource: `${rootUrl}/mcp`,
        scopes: [scopes.accountRead, scopes.portfolioRead]
      });

      const url = new URL(result.redirectUrl);

      expect(url.origin).toBe('http://127.0.0.1:6274');
      expect(url.pathname).toBe('/callback');
      expect(url.searchParams.get('code')).toBe(storedCode);
      expect(url.searchParams.get('iss')).toBe(rootUrl);
      expect(url.searchParams.get('state')).toBe('opaque-state-123');
    });

    it('issues a code which the token endpoint exchanges for an access', async () => {
      const store = new Map<string, string>();
      const redisCacheService = {
        get: jest.fn(async (key: string) => store.get(key)),
        removeIfExists: jest.fn(async (key: string) => store.delete(key)),
        set: jest.fn(async (key: string, value: string) => {
          store.set(key, value);
        })
      };
      const storageService = new OAuthStorageService(
        redisCacheService as unknown as RedisCacheService
      );
      const accessService = {
        createAccess: jest.fn().mockResolvedValue({
          expiresAt: new Date(futureDate),
          id: 'access-123'
        }),
        isExpired: jest.fn().mockReturnValue(false)
      };

      const authorizeService = new OAuthAuthorizeService(
        configurationService,
        oauthClientService as unknown as OAuthClientService,
        storageService
      );
      const tokenService = new OAuthTokenService(
        accessService as unknown as AccessService,
        configurationService,
        oauthClientService as unknown as OAuthClientService,
        storageService
      );

      const { redirectUrl } = await authorizeService.consent(
        validApproveDto,
        userId
      );
      const url = new URL(redirectUrl);

      expect(url.searchParams.get('iss')).toBe(rootUrl);

      const tokenResponse = await tokenService.exchangeAuthorizationCode({
        client_id: clientId,
        code: url.searchParams.get('code') ?? undefined,
        // Code verifier of RFC 7636 (Appendix B) for codeChallenge above
        code_verifier: 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk',
        grant_type: 'authorization_code',
        redirect_uri: redirectUri,
        resource: `${rootUrl}/mcp`
      });

      expect(tokenResponse.access_token).toMatch(/^gfoa_/);
      expect(tokenResponse.refresh_token).toMatch(/^gfor_/);
      expect(accessService.createAccess).toHaveBeenCalledWith(
        expect.objectContaining({
          alias: 'MCP Inspector',
          expiresAt: new Date(futureDate),
          scopes: [scopes.accountRead, scopes.portfolioRead]
        })
      );
    });

    it('returns access_denied redirectUrl without storing a code when denied', async () => {
      const result = await service.consent(
        {
          ...validPreviewDto,
          approved: false
        },
        userId
      );

      expect(oauthStorageService.storeAuthorizationCode).not.toHaveBeenCalled();

      const url = new URL(result.redirectUrl);

      expect(url.searchParams.get('error')).toBe('access_denied');
      expect(url.searchParams.get('iss')).toBe(rootUrl);
      expect(url.searchParams.get('state')).toBe('opaque-state-123');
    });

    it('rejects approval when no valid MCP scopes are provided', async () => {
      await expect(
        service.consent(
          {
            ...validApproveDto,
            scopes: []
          },
          userId
        )
      ).rejects.toThrow(
        new BadRequestException('At least one valid MCP scope is required')
      );

      expect(oauthStorageService.storeAuthorizationCode).not.toHaveBeenCalled();
    });
  });
});
