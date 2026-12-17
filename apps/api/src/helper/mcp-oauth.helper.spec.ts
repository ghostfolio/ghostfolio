import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';

import { createHash } from 'node:crypto';

import {
  getMcpAuthorizationServerMetadata,
  getMcpOAuthBaseUrl,
  getMcpProtectedResourceMetadataUrl,
  getMcpResourceUrl,
  getNormalizedMcpResourceUrl,
  hashToken,
  isMcpOAuthEnabled,
  isValidMcpOAuthIssuerUrl,
  normalizeResourceUrl,
  sanitizeClientName
} from './mcp-oauth.helper';

describe('mcp-oauth.helper', () => {
  let configurationService: ConfigurationService;
  let mockConfig: Record<string, any>;

  beforeEach(() => {
    mockConfig = {
      ENABLE_FEATURE_MCP: true,
      ENABLE_FEATURE_MCP_OAUTH: true,
      ROOT_URL: 'http://localhost:3333'
    };

    configurationService = {
      get: jest.fn((key: string) => {
        return mockConfig[key];
      })
    } as unknown as ConfigurationService;
  });

  describe('getMcpAuthorizationServerMetadata', () => {
    it('returns RFC 8414 authorization server metadata', () => {
      mockConfig.ROOT_URL = 'http://localhost:3333/';

      expect(getMcpAuthorizationServerMetadata(configurationService)).toEqual({
        authorization_endpoint: 'http://localhost:3333/oauth/authorize',
        authorization_response_iss_parameter_supported: true,
        client_id_metadata_document_supported: true,
        code_challenge_methods_supported: ['S256'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        issuer: 'http://localhost:3333',
        response_types_supported: ['code'],
        token_endpoint: 'http://localhost:3333/api/v1/oauth/token',
        token_endpoint_auth_methods_supported: ['none']
      });
    });
  });

  describe('getMcpOAuthBaseUrl', () => {
    it('returns the root URL without trailing slashes', () => {
      mockConfig.ROOT_URL = 'https://ghostfol.io///';

      expect(getMcpOAuthBaseUrl(configurationService)).toBe(
        'https://ghostfol.io'
      );
    });
  });

  describe('getMcpProtectedResourceMetadataUrl', () => {
    it('returns the full protected resource metadata URL', () => {
      mockConfig.ROOT_URL = 'http://localhost:3333/';

      expect(getMcpProtectedResourceMetadataUrl(configurationService)).toBe(
        'http://localhost:3333/.well-known/oauth-protected-resource/mcp'
      );
    });
  });

  describe('getMcpResourceUrl', () => {
    it('returns the resource URL as a URL instance', () => {
      mockConfig.ROOT_URL = 'http://localhost:3333/';

      expect(getMcpResourceUrl(configurationService)).toEqual(
        new URL('http://localhost:3333/mcp')
      );
    });
  });

  describe('getNormalizedMcpResourceUrl', () => {
    it('returns the resource URL without a trailing slash', () => {
      mockConfig.ROOT_URL = 'http://localhost:3333/';

      expect(getNormalizedMcpResourceUrl(configurationService)).toBe(
        'http://localhost:3333/mcp'
      );
    });
  });

  describe('hashToken', () => {
    it('returns the hex-encoded SHA-256 hash of a token', () => {
      const token = 'gfor_sample-refresh-token';

      expect(hashToken(token)).toBe(
        createHash('sha256').update(token).digest('hex')
      );
    });
  });

  describe('isMcpOAuthEnabled', () => {
    it('returns true when both ENABLE_FEATURE_MCP and ENABLE_FEATURE_MCP_OAUTH are true', () => {
      mockConfig.ENABLE_FEATURE_MCP = true;
      mockConfig.ENABLE_FEATURE_MCP_OAUTH = true;

      expect(isMcpOAuthEnabled(configurationService)).toBe(true);
    });

    it('returns false when ENABLE_FEATURE_MCP is false', () => {
      mockConfig.ENABLE_FEATURE_MCP = false;
      mockConfig.ENABLE_FEATURE_MCP_OAUTH = true;

      expect(isMcpOAuthEnabled(configurationService)).toBe(false);
    });

    it('returns false when ENABLE_FEATURE_MCP_OAUTH is false', () => {
      mockConfig.ENABLE_FEATURE_MCP = true;
      mockConfig.ENABLE_FEATURE_MCP_OAUTH = false;

      expect(isMcpOAuthEnabled(configurationService)).toBe(false);
    });

    it('returns false when ROOT_URL is not valid as the issuer', () => {
      mockConfig.ENABLE_FEATURE_MCP = true;
      mockConfig.ENABLE_FEATURE_MCP_OAUTH = true;
      mockConfig.ROOT_URL = 'http://192.168.1.10:3333';

      expect(isMcpOAuthEnabled(configurationService)).toBe(false);
    });
  });

  describe('isValidMcpOAuthIssuerUrl', () => {
    it.each([
      'http://127.0.0.1:3333',
      'http://localhost:3333/',
      'https://192.168.1.10:3333',
      'https://ghostfol.io'
    ])('returns true for %s', (rootUrl) => {
      mockConfig.ROOT_URL = rootUrl;

      expect(isValidMcpOAuthIssuerUrl(configurationService)).toBe(true);
    });

    it.each([
      'http://0.0.0.0:3333',
      'http://192.168.1.10:3333',
      'http://[::1]:3333',
      'http://ghostfolio.local'
    ])('returns false for %s', (rootUrl) => {
      mockConfig.ROOT_URL = rootUrl;

      expect(isValidMcpOAuthIssuerUrl(configurationService)).toBe(false);
    });
  });

  describe('normalizeResourceUrl', () => {
    it('strips a trailing slash from a valid URL', () => {
      expect(normalizeResourceUrl('https://ghostfol.io/mcp/')).toBe(
        'https://ghostfol.io/mcp'
      );
    });

    it('returns null for malformed URLs or URLs with fragments', () => {
      expect(normalizeResourceUrl('not-a-url')).toBeNull();
      expect(normalizeResourceUrl('https://ghostfol.io/mcp#frag')).toBeNull();
    });
  });

  describe('sanitizeClientName', () => {
    it('strips control and format characters, normalizes whitespace, and caps at 100 code points', () => {
      expect(
        sanitizeClientName(`  \u0000MCP\n\tClient\u007f ${'a'.repeat(120)}`)
      ).toBe(`MCP Client ${'a'.repeat(89)}`);
      expect(sanitizeClientName('Claude \u202Eedoc\u202C')).toBe('Claude edoc');
      expect(sanitizeClientName('Cl\u200Baude')).toBe('Claude');
      expect(sanitizeClientName('A\u0085B\u009bC')).toBe('A B C');
      expect(sanitizeClientName(`${'a'.repeat(99)}😀`)).toBe(
        `${'a'.repeat(99)}😀`
      );
    });

    it('falls back to MCP Client when empty after sanitization', () => {
      expect(sanitizeClientName('\u0000\n\r\t   ')).toBe('MCP Client');
    });
  });
});
