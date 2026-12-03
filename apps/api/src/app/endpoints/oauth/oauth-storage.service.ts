import { RedisCacheService } from '@ghostfolio/api/services/redis-cache/redis-cache.service';

import { Injectable } from '@nestjs/common';
import ms from 'ms';
import { createHash } from 'node:crypto';

import { OAuthAuthorizationCode } from './interfaces/oauth-authorization-code.interface';
import { OAuthStoredToken } from './interfaces/oauth-stored-token.interface';

@Injectable()
export class OAuthStorageService {
  private static readonly ACCESS_TOKEN_KEY_PREFIX = 'oauth:access-token:';
  private static readonly CODE_KEY_PREFIX = 'oauth:code:';
  private static readonly DEFAULT_TTL_MS = ms('5 minutes');
  private static readonly REFRESH_TOKEN_KEY_PREFIX = 'oauth:refresh-token:';

  public constructor(private readonly redisCacheService: RedisCacheService) {}

  public async consumeAuthorizationCode(
    code: string
  ): Promise<OAuthAuthorizationCode | null> {
    const key = this.getCodeKey(code);
    const raw = await this.redisCacheService.get(key);

    if (!raw || !(await this.redisCacheService.removeIfExists(key))) {
      return null;
    }

    try {
      return JSON.parse(raw) as OAuthAuthorizationCode;
    } catch {
      return null;
    }
  }

  /**
   * Atomically consumes a single-use refresh token looked up by its SHA-256
   * hash so parallel refresh requests cannot reuse the same token.
   */
  public async consumeRefreshToken(
    token: string
  ): Promise<OAuthStoredToken | null> {
    const key = this.getRefreshTokenKey(token);
    const raw = await this.redisCacheService.get(key);

    if (!raw || !(await this.redisCacheService.removeIfExists(key))) {
      return null;
    }

    try {
      return JSON.parse(raw) as OAuthStoredToken;
    } catch {
      return null;
    }
  }

  /**
   * Looks up an opaque access token by its SHA-256 hash.
   */
  public async getAccessToken(token: string): Promise<OAuthStoredToken | null> {
    const raw = await this.redisCacheService.get(this.getAccessTokenKey(token));

    if (!raw) {
      return null;
    }

    try {
      return JSON.parse(raw) as OAuthStoredToken;
    } catch {
      return null;
    }
  }

  /**
   * Stores access token metadata keyed by the SHA-256 hash of the raw token so
   * plaintext tokens are never persisted in Redis.
   */
  public async storeAccessToken(
    token: string,
    data: OAuthStoredToken,
    ttlMs: number
  ): Promise<void> {
    await this.redisCacheService.set(
      this.getAccessTokenKey(token),
      JSON.stringify(data),
      ttlMs
    );
  }

  public async storeAuthorizationCode(
    code: string,
    data: OAuthAuthorizationCode,
    ttlMs: number = OAuthStorageService.DEFAULT_TTL_MS
  ): Promise<void> {
    await this.redisCacheService.set(
      this.getCodeKey(code),
      JSON.stringify(data),
      ttlMs
    );
  }

  /**
   * Stores refresh token metadata keyed by the SHA-256 hash of the raw token
   * so plaintext tokens are never persisted in Redis.
   */
  public async storeRefreshToken(
    token: string,
    data: OAuthStoredToken,
    ttlMs: number
  ): Promise<void> {
    await this.redisCacheService.set(
      this.getRefreshTokenKey(token),
      JSON.stringify(data),
      ttlMs
    );
  }

  private getAccessTokenKey(token: string): string {
    return `${OAuthStorageService.ACCESS_TOKEN_KEY_PREFIX}${this.hashToken(token)}`;
  }

  private getCodeKey(code: string): string {
    return `${OAuthStorageService.CODE_KEY_PREFIX}${code}`;
  }

  private getRefreshTokenKey(token: string): string {
    return `${OAuthStorageService.REFRESH_TOKEN_KEY_PREFIX}${this.hashToken(token)}`;
  }

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
