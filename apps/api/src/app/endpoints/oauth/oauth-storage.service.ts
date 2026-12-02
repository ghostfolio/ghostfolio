import { RedisCacheService } from '@ghostfolio/api/services/redis-cache/redis-cache.service';

import { Injectable } from '@nestjs/common';
import ms from 'ms';
import { createHash } from 'node:crypto';

import { OAuthAuthorizationCode } from './interfaces/oauth-authorization-code.interface';
import { OAuthStoredToken } from './interfaces/oauth-stored-token.interface';
import { OAuthUsedAuthorizationCode } from './interfaces/oauth-used-authorization-code.interface';
import { OAuthUsedRefreshToken } from './interfaces/oauth-used-refresh-token.interface';

@Injectable()
export class OAuthStorageService {
  private static readonly ACCESS_TOKEN_KEY_PREFIX = 'oauth:access-token:';
  private static readonly CODE_KEY_PREFIX = 'oauth:code:';
  private static readonly DEFAULT_TTL_MS = ms('5 minutes');
  private static readonly USED_CODE_KEY_PREFIX = 'oauth:used-code:';
  private static readonly USED_REFRESH_TOKEN_KEY_PREFIX =
    'oauth:used-refresh-token:';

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
   * Looks up a previously exchanged authorization code by its SHA-256 hash for
   * replay detection (OAuth 2.1 §4.1.3).
   */
  public async getUsedAuthorizationCode(
    code: string
  ): Promise<OAuthUsedAuthorizationCode | null> {
    const raw = await this.redisCacheService.get(this.getUsedCodeKey(code));

    if (!raw) {
      return null;
    }

    try {
      return JSON.parse(raw) as OAuthUsedAuthorizationCode;
    } catch {
      return null;
    }
  }

  /**
   * Looks up a previously rotated refresh token hash for replay detection
   * (OAuth 2.1 §4.3.1).
   */
  public async getUsedRefreshToken(
    tokenHash: string
  ): Promise<OAuthUsedRefreshToken | null> {
    const raw = await this.redisCacheService.get(
      this.getUsedRefreshTokenKey(tokenHash)
    );

    if (!raw) {
      return null;
    }

    try {
      return JSON.parse(raw) as OAuthUsedRefreshToken;
    } catch {
      return null;
    }
  }

  /**
   * Records a SHA-256 hashed authorization code after a successful exchange so
   * replay attempts can revoke the associated Access record.
   */
  public async markAuthorizationCodeUsed(
    code: string,
    data: OAuthUsedAuthorizationCode,
    ttlMs: number = OAuthStorageService.DEFAULT_TTL_MS
  ): Promise<void> {
    await this.redisCacheService.set(
      this.getUsedCodeKey(code),
      JSON.stringify(data),
      ttlMs
    );
  }

  /**
   * Records a rotated refresh token hash so replay attempts after the grace
   * period can revoke the associated Access record.
   */
  public async markRefreshTokenUsed(
    tokenHash: string,
    data: OAuthUsedRefreshToken,
    ttlMs: number
  ): Promise<void> {
    await this.redisCacheService.set(
      this.getUsedRefreshTokenKey(tokenHash),
      JSON.stringify(data),
      ttlMs
    );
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

  private getAccessTokenKey(token: string): string {
    return `${OAuthStorageService.ACCESS_TOKEN_KEY_PREFIX}${this.hashToken(token)}`;
  }

  private getCodeKey(code: string): string {
    return `${OAuthStorageService.CODE_KEY_PREFIX}${code}`;
  }

  private getUsedCodeKey(code: string): string {
    return `${OAuthStorageService.USED_CODE_KEY_PREFIX}${this.hashToken(code)}`;
  }

  private getUsedRefreshTokenKey(tokenHash: string): string {
    return `${OAuthStorageService.USED_REFRESH_TOKEN_KEY_PREFIX}${tokenHash}`;
  }

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
