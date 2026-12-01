import { getMcpResourceUrl } from '@ghostfolio/api/helper/mcp-oauth.helper';
import { AccessService } from '@ghostfolio/api/services/access/access.service';
import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { AccessSettings } from '@ghostfolio/common/interfaces';
import {
  getScopesOfAccess,
  SCOPES_OF_READ_RESTRICTED_ACCESS
} from '@ghostfolio/common/scopes';

import {
  AuthInfo,
  OAuthError,
  OAuthErrorCode,
  OAuthTokenVerifier
} from '@modelcontextprotocol/server';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import ms from 'ms';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import { OAuthTokenDto } from './dto/oauth-token.dto';
import { OAuthStoredToken } from './interfaces/oauth-stored-token.interface';
import { OAuthClientService } from './oauth-client.service';
import { OAuthStorageService } from './oauth-storage.service';

/**
 * Prefix distinguishing opaque OAuth 2.1 access tokens from static MCP access
 * UUIDs in the Authorization header.
 */
export const OAUTH_ACCESS_TOKEN_PREFIX = 'gfoa_';

const PKCE_VERIFIER_PATTERN = /^[A-Za-z0-9\-._~]{43,128}$/;
const REFRESH_TOKEN_PREFIX = 'gfor_';
const TOKEN_ENTROPY_BYTES = 32;

export interface OAuthTokenResponse {
  access_token: string;
  expires_in: number;
  refresh_token: string;
  scope: string;
  token_type: 'Bearer';
}

@Injectable()
export class OAuthTokenService implements OAuthTokenVerifier {
  private static readonly ACCESS_TOKEN_TTL_MS = ms('1 hour');
  private static readonly DEFAULT_ACCESS_TTL_MS = ms('90 days');
  private static readonly REFRESH_TOKEN_TTL_MS = ms('30 days');

  public constructor(
    private readonly accessService: AccessService,
    private readonly configurationService: ConfigurationService,
    private readonly oauthClientService: OAuthClientService,
    private readonly oauthStorageService: OAuthStorageService
  ) {}

  /**
   * Exchanges a single-use authorization code for an opaque access/refresh
   * token pair after verifying the client metadata, RFC 8707 resource, and
   * PKCE S256 code_verifier, creating one OAuth-tagged MCP Access record.
   */
  public async exchangeAuthorizationCode(
    dto: OAuthTokenDto
  ): Promise<OAuthTokenResponse> {
    if (
      !dto.client_id ||
      !dto.code ||
      !dto.code_verifier ||
      !dto.redirect_uri
    ) {
      throw new OAuthError(
        OAuthErrorCode.InvalidRequest,
        'Missing required parameters: client_id, code, code_verifier, and redirect_uri are required'
      );
    }

    const expectedResource = this.getNormalizedExpectedResource();

    if (dto.resource !== undefined) {
      this.assertMatchingResource(dto.resource, expectedResource);
    }

    const client = await this.oauthClientService.getClient(dto.client_id);

    if (
      !client.grant_types.includes('authorization_code') ||
      !client.response_types.includes('code')
    ) {
      throw new OAuthError(
        OAuthErrorCode.UnauthorizedClient,
        'Client is not authorized for authorization_code grant'
      );
    }

    const authCode = await this.oauthStorageService.consumeAuthorizationCode(
      dto.code
    );

    if (!authCode) {
      throw new OAuthError(
        OAuthErrorCode.InvalidGrant,
        'Authorization code is invalid or expired'
      );
    }

    if (
      authCode.clientId !== dto.client_id ||
      authCode.redirectUri !== dto.redirect_uri ||
      this.normalizeResourceUrl(authCode.resource) !== expectedResource
    ) {
      throw new OAuthError(
        OAuthErrorCode.InvalidGrant,
        'Authorization code does not match request parameters'
      );
    }

    if (
      authCode.codeChallengeMethod !== 'S256' ||
      !this.verifyPkceS256(dto.code_verifier, authCode.codeChallenge)
    ) {
      throw new OAuthError(
        OAuthErrorCode.InvalidGrant,
        'Invalid PKCE code_verifier'
      );
    }

    const requestedScopes = authCode.scopes?.length
      ? authCode.scopes
      : [...SCOPES_OF_READ_RESTRICTED_ACCESS];

    const grantedScopes = getScopesOfAccess({
      scopes: requestedScopes,
      type: 'MCP'
    });

    if (grantedScopes.length === 0) {
      throw new OAuthError(
        OAuthErrorCode.InvalidScope,
        'No valid MCP scopes granted'
      );
    }

    const accessExpiresAt = this.resolveAccessExpiresAt(authCode.expiresAt);
    const settings: AccessSettings = {
      oauth: {
        clientId: client.client_id
      }
    };

    const access = await this.accessService.createAccess({
      alias: client.client_name,
      expiresAt: accessExpiresAt,
      scopes: grantedScopes,
      settings: settings as Prisma.InputJsonValue,
      type: 'MCP',
      user: {
        connect: {
          id: authCode.userId
        }
      }
    });

    return this.issueTokenPair({
      accessExpiresAt: access.expiresAt,
      accessId: access.id,
      clientId: client.client_id,
      resource: expectedResource,
      scopes: grantedScopes,
      userId: authCode.userId
    });
  }

  /**
   * Atomically consumes a single-use refresh token and rotates a new token
   * pair under the same MCP Access record, rejecting if the Access was deleted
   * or expired.
   */
  public async refreshAccessToken(
    dto: OAuthTokenDto
  ): Promise<OAuthTokenResponse> {
    if (!dto.client_id || !dto.refresh_token) {
      throw new OAuthError(
        OAuthErrorCode.InvalidRequest,
        'Missing required parameters: client_id and refresh_token are required'
      );
    }

    const expectedResource = this.getNormalizedExpectedResource();

    if (dto.resource !== undefined) {
      this.assertMatchingResource(dto.resource, expectedResource);
    }

    const stored = await this.oauthStorageService.consumeRefreshToken(
      dto.refresh_token
    );

    if (!stored) {
      throw new OAuthError(
        OAuthErrorCode.InvalidGrant,
        'Refresh token is invalid or expired'
      );
    }

    if (
      stored.clientId !== dto.client_id ||
      this.normalizeResourceUrl(stored.resource) !== expectedResource
    ) {
      throw new OAuthError(
        OAuthErrorCode.InvalidGrant,
        'Refresh token does not match request parameters'
      );
    }

    const access = await this.accessService.access({
      id: stored.accessId,
      type: 'MCP'
    });

    if (!access || this.accessService.isExpired(access)) {
      throw new OAuthError(
        OAuthErrorCode.InvalidGrant,
        'Associated access has been revoked or expired'
      );
    }

    const grantedScopes = getScopesOfAccess({
      scopes: access.scopes,
      type: 'MCP'
    });

    return this.issueTokenPair({
      accessExpiresAt: access.expiresAt,
      accessId: access.id,
      clientId: stored.clientId,
      resource: expectedResource,
      scopes: grantedScopes,
      userId: access.userId
    });
  }

  /**
   * Verifies an opaque access token for @modelcontextprotocol/server's
   * verifyBearerToken(), returning AuthInfo with expiresAt in Unix seconds.
   */
  public async verifyAccessToken(token: string): Promise<AuthInfo> {
    const stored = await this.oauthStorageService.getAccessToken(token);

    if (!stored) {
      throw new OAuthError(OAuthErrorCode.InvalidToken, 'Invalid access token');
    }

    return {
      clientId: stored.clientId,
      expiresAt: stored.expiresAt,
      extra: {
        accessId: stored.accessId,
        userId: stored.userId
      },
      resource: new URL(stored.resource),
      scopes: stored.scopes,
      token
    };
  }

  private assertMatchingResource(
    resource: string,
    expectedResource: string
  ): void {
    const normalized = this.normalizeResourceUrl(resource);

    if (!normalized || normalized !== expectedResource) {
      throw new OAuthError(
        OAuthErrorCode.InvalidTarget,
        'Resource parameter does not match this MCP server'
      );
    }
  }

  private generateOpaqueToken(prefix: string): string {
    return `${prefix}${randomBytes(TOKEN_ENTROPY_BYTES).toString('base64url')}`;
  }

  private getNormalizedExpectedResource(): string {
    return getMcpResourceUrl(this.configurationService)
      .toString()
      .replace(/\/$/, '');
  }

  private async issueTokenPair({
    accessExpiresAt,
    accessId,
    clientId,
    resource,
    scopes,
    userId
  }: {
    accessExpiresAt: Date;
    accessId: string;
    clientId: string;
    resource: string;
    scopes: string[];
    userId: string;
  }): Promise<OAuthTokenResponse> {
    const now = Date.now();
    const remainingMs = accessExpiresAt.getTime() - now;

    if (remainingMs <= 0) {
      throw new OAuthError(
        OAuthErrorCode.InvalidGrant,
        'Associated access has expired'
      );
    }

    const accessTokenTtlMs = Math.min(
      OAuthTokenService.ACCESS_TOKEN_TTL_MS,
      remainingMs
    );
    const refreshTokenTtlMs = Math.min(
      OAuthTokenService.REFRESH_TOKEN_TTL_MS,
      remainingMs
    );

    const accessToken = this.generateOpaqueToken(OAUTH_ACCESS_TOKEN_PREFIX);
    const refreshToken = this.generateOpaqueToken(REFRESH_TOKEN_PREFIX);

    const accessTokenData: OAuthStoredToken = {
      accessId,
      clientId,
      expiresAt: Math.floor((now + accessTokenTtlMs) / 1000),
      resource,
      scopes,
      userId
    };

    const refreshTokenData: OAuthStoredToken = {
      accessId,
      clientId,
      expiresAt: Math.floor((now + refreshTokenTtlMs) / 1000),
      resource,
      scopes,
      userId
    };

    await Promise.all([
      this.oauthStorageService.storeAccessToken(
        accessToken,
        accessTokenData,
        accessTokenTtlMs
      ),
      this.oauthStorageService.storeRefreshToken(
        refreshToken,
        refreshTokenData,
        refreshTokenTtlMs
      )
    ]);

    return {
      access_token: accessToken,
      expires_in: Math.floor(accessTokenTtlMs / 1000),
      refresh_token: refreshToken,
      scope: scopes.join(' '),
      token_type: 'Bearer'
    };
  }

  private normalizeResourceUrl(resource: string): string | null {
    try {
      const parsed = new URL(resource);

      if (parsed.hash) {
        return null;
      }

      return parsed.href.replace(/\/$/, '');
    } catch {
      return null;
    }
  }

  private resolveAccessExpiresAt(expiresAt?: string): Date {
    if (expiresAt) {
      const parsed = new Date(expiresAt);

      if (!Number.isNaN(parsed.getTime()) && parsed.getTime() > Date.now()) {
        return parsed;
      }
    }

    return new Date(Date.now() + OAuthTokenService.DEFAULT_ACCESS_TTL_MS);
  }

  private verifyPkceS256(codeVerifier: string, codeChallenge: string): boolean {
    if (!PKCE_VERIFIER_PATTERN.test(codeVerifier)) {
      return false;
    }

    const computed = createHash('sha256')
      .update(codeVerifier)
      .digest('base64url');
    const computedBuffer = Buffer.from(computed, 'utf8');
    const expectedBuffer = Buffer.from(codeChallenge, 'utf8');

    if (computedBuffer.length !== expectedBuffer.length) {
      return false;
    }

    return timingSafeEqual(computedBuffer, expectedBuffer);
  }
}
