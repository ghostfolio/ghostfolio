import { RedisCacheService } from '@ghostfolio/api/services/redis-cache/redis-cache.service';

import ms from 'ms';
import { createHash } from 'node:crypto';

import { OAuthAuthorizationCode } from './interfaces/oauth-authorization-code.interface';
import { OAuthStoredToken } from './interfaces/oauth-stored-token.interface';
import { OAuthStorageService } from './oauth-storage.service';

describe('OAuthStorageService', () => {
  let redisCacheService: jest.Mocked<
    Pick<RedisCacheService, 'get' | 'removeIfExists' | 'set'>
  >;
  let service: OAuthStorageService;
  let store: Map<string, { expiresAt: number; value: string }>;

  const sampleAuthCode: OAuthAuthorizationCode = {
    clientId: 'https://client.example.com/client.json',
    codeChallenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    codeChallengeMethod: 'S256',
    expiresAt: '2027-01-01T00:00:00.000Z',
    redirectUri: 'https://client.example.com/callback',
    resource: 'https://ghostfol.io/mcp',
    scopes: ['portfolio:read'],
    userId: 'user-123'
  };

  beforeEach(() => {
    store = new Map();

    redisCacheService = {
      get: jest.fn((key: string) => {
        const entry = store.get(key);

        if (!entry) {
          return Promise.resolve(undefined);
        }

        if (Date.now() >= entry.expiresAt) {
          store.delete(key);
          return Promise.resolve(undefined);
        }

        return Promise.resolve(entry.value);
      }),
      removeIfExists: jest.fn((key: string) => {
        return Promise.resolve(store.delete(key));
      }),
      set: jest.fn((key: string, value: string, ttl?: number) => {
        store.set(key, {
          expiresAt: Date.now() + (ttl ?? ms('5 minutes')),
          value
        });
        return Promise.resolve(value);
      })
    };

    service = new OAuthStorageService(
      redisCacheService as unknown as RedisCacheService
    );
  });

  it('stores authorization code keyed by SHA-256 hash with default 5-minute TTL', async () => {
    const expectedHash = createHash('sha256').update('abc123').digest('hex');

    await service.storeAuthorizationCode('abc123', sampleAuthCode);

    expect(redisCacheService.set).toHaveBeenCalledWith(
      `oauth:code:${expectedHash}`,
      JSON.stringify(sampleAuthCode),
      ms('5 minutes')
    );
  });

  it('consumes authorization code once and returns null on second consumption', async () => {
    const expectedHash = createHash('sha256')
      .update('single-use-code')
      .digest('hex');

    await service.storeAuthorizationCode('single-use-code', sampleAuthCode);

    const first = await service.consumeAuthorizationCode('single-use-code');
    const second = await service.consumeAuthorizationCode('single-use-code');

    expect(first).toEqual(sampleAuthCode);
    expect(second).toBeNull();
    expect(redisCacheService.removeIfExists).toHaveBeenCalledWith(
      `oauth:code:${expectedHash}`
    );
  });

  it('gives the authorization code to only one of several parallel calls', async () => {
    await service.storeAuthorizationCode('parallel-code', sampleAuthCode);

    const results = await Promise.all([
      service.consumeAuthorizationCode('parallel-code'),
      service.consumeAuthorizationCode('parallel-code')
    ]);

    expect(results).toEqual([sampleAuthCode, null]);
  });

  it('returns null if the authorization code cannot be removed', async () => {
    await service.storeAuthorizationCode('locked-code', sampleAuthCode);
    redisCacheService.removeIfExists.mockResolvedValueOnce(false);

    const result = await service.consumeAuthorizationCode('locked-code');

    expect(result).toBeNull();
  });

  it('returns null when consuming a non-existent code', async () => {
    const result = await service.consumeAuthorizationCode('missing-code');

    expect(result).toBeNull();
    expect(redisCacheService.removeIfExists).not.toHaveBeenCalled();
  });

  it('returns null after the authorization code TTL expires', async () => {
    jest.useFakeTimers();

    try {
      await service.storeAuthorizationCode(
        'expiring-code',
        sampleAuthCode,
        1000
      );

      jest.advanceTimersByTime(1001);

      const result = await service.consumeAuthorizationCode('expiring-code');
      expect(result).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  describe('Access tokens and replay markers', () => {
    const sampleTokenData: OAuthStoredToken = {
      accessId: 'access-123',
      clientId: 'https://client.example.com/client.json',
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
      resource: 'https://ghostfol.io/mcp',
      scopes: ['portfolio:read'],
      userId: 'user-123'
    };

    it('stores and retrieves access tokens keyed by SHA-256 hash', async () => {
      const rawToken = 'gfoa_raw-secret-access-token';
      const expectedHash = createHash('sha256').update(rawToken).digest('hex');

      await service.storeAccessToken(rawToken, sampleTokenData, ms('1 hour'));

      expect(redisCacheService.set).toHaveBeenCalledWith(
        `oauth:access-token:${expectedHash}`,
        JSON.stringify(sampleTokenData),
        ms('1 hour')
      );

      expect(await service.getAccessToken(rawToken)).toEqual(sampleTokenData);
      expect(await service.getAccessToken('gfoa_unknown')).toBeNull();
    });

    it('marks and retrieves used authorization codes keyed by SHA-256 hash', async () => {
      const rawCode = 'used-auth-code';
      const expectedHash = createHash('sha256').update(rawCode).digest('hex');

      await service.markAuthorizationCodeUsed(rawCode, {
        accessId: 'access-123'
      });

      expect(redisCacheService.set).toHaveBeenCalledWith(
        `oauth:used-code:${expectedHash}`,
        JSON.stringify({ accessId: 'access-123' }),
        ms('5 minutes')
      );

      expect(await service.getUsedAuthorizationCode(rawCode)).toEqual({
        accessId: 'access-123'
      });
      expect(await service.getUsedAuthorizationCode('unknown-code')).toBeNull();
    });

    it('returns null when used authorization code entry contains invalid JSON', async () => {
      const rawCode = 'corrupt-code';
      const expectedHash = createHash('sha256').update(rawCode).digest('hex');

      store.set(`oauth:used-code:${expectedHash}`, {
        expiresAt: Date.now() + ms('5 minutes'),
        value: '{invalid-json'
      });

      expect(await service.getUsedAuthorizationCode(rawCode)).toBeNull();
    });

    it('marks and retrieves used refresh token hashes', async () => {
      const tokenHash = createHash('sha256')
        .update('gfor_rotated-token')
        .digest('hex');
      const rotatedAt = Date.now();

      await service.markRefreshTokenUsed(
        tokenHash,
        { accessId: 'access-123', rotatedAt },
        ms('30 days')
      );

      expect(redisCacheService.set).toHaveBeenCalledWith(
        `oauth:used-refresh-token:${tokenHash}`,
        JSON.stringify({ accessId: 'access-123', rotatedAt }),
        ms('30 days')
      );

      expect(await service.getUsedRefreshToken(tokenHash)).toEqual({
        accessId: 'access-123',
        rotatedAt
      });
      expect(await service.getUsedRefreshToken('unknown-hash')).toBeNull();
    });

    it('returns null when used refresh token entry contains invalid JSON', async () => {
      const tokenHash = 'corrupt-hash';

      store.set(`oauth:used-refresh-token:${tokenHash}`, {
        expiresAt: Date.now() + ms('1 hour'),
        value: '{invalid-json'
      });

      expect(await service.getUsedRefreshToken(tokenHash)).toBeNull();
    });
  });
});
