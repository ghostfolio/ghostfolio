import {
  getMcpResourceUrl,
  hashToken,
  normalizeResourceUrl,
  sanitizeClientName
} from '@ghostfolio/api/helper/mcp-oauth.helper';
import { AccessService } from '@ghostfolio/api/services/access/access.service';
import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { AccessSettings } from '@ghostfolio/common/interfaces';
import { getScopesOfAccess } from '@ghostfolio/common/scopes';

import {
  AuthInfo,
  OAuthError,
  OAuthErrorCode,
  OAuthTokenVerifier
} from '@modelcontextprotocol/server';
import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import ms from 'ms';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import { OAuthTokenDto } from './dto/oauth-token.dto';
import { OAuthClientMetadata } from './interfaces/oauth-client-metadata.interface';
import { OAuthStoredToken } from './interfaces/oauth-stored-token.interface';
import { OAuthTokenResponse } from './interfaces/oauth-token-response.interface';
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

@Injectable()
export class OAuthTokenService implements OAuthTokenVerifier {
  private static readonly ACCESS_TOKEN_TTL_MS = ms('1 hour');
  private static readonly REFRESH_REPLAY_GRACE_PERIOD_MS = ms('5 seconds');
  private static readonly USED_REFRESH_TOKEN_MAX_TTL_MS = ms('30 days');

  private readonly logger = new Logger(OAuthTokenService.name);

  public constructor(
    private readonly accessService: AccessService,
    private readonly configurationService: ConfigurationService,
    private readonly oauthClientService: OAuthClientService,
    private readonly oauthStorageService: OAuthStorageService
  ) {}

  /**
   * Exchanges a single-use authorization code for an opaque access token (and
   * a durable DB-backed refresh token when the client metadata allows
   * `refresh_token`), revoking the created Access on code replay (OAuth 2.1
   * §4.1.3).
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

    if (dto.resource) {
      this.assertMatchingResource(dto.resource, expectedResource);
    }

    const authorizationCode =
      await this.oauthStorageService.consumeAuthorizationCode(dto.code);

    if (!authorizationCode) {
      const usedAuthorizationCode =
        await this.oauthStorageService.getUsedAuthorizationCode(dto.code);

      if (usedAuthorizationCode) {
        this.logger.warn(
          `Revoking MCP OAuth access ${usedAuthorizationCode.accessId} due to authorization code replay`
        );
        await this.accessService.deleteAccessIfExists(
          usedAuthorizationCode.accessId
        );

        throw new OAuthError(
          OAuthErrorCode.InvalidGrant,
          'Authorization code has already been used'
        );
      }

      throw new OAuthError(
        OAuthErrorCode.InvalidGrant,
        'Authorization code is invalid or expired'
      );
    }

    if (
      authorizationCode.clientId !== dto.client_id ||
      authorizationCode.redirectUri !== dto.redirect_uri ||
      normalizeResourceUrl(authorizationCode.resource) !== expectedResource
    ) {
      throw new OAuthError(
        OAuthErrorCode.InvalidGrant,
        'Authorization code does not match request parameters'
      );
    }

    if (
      authorizationCode.codeChallengeMethod !== 'S256' ||
      !this.verifyPkceS256(dto.code_verifier, authorizationCode.codeChallenge)
    ) {
      throw new OAuthError(
        OAuthErrorCode.InvalidGrant,
        'Invalid PKCE code_verifier'
      );
    }

    const accessExpiresAt = new Date(authorizationCode.expiresAt);

    if (this.accessService.isExpired({ expiresAt: accessExpiresAt })) {
      throw new OAuthError(
        OAuthErrorCode.InvalidGrant,
        'Authorization code grants an access that has expired'
      );
    }

    const grantedScopes = getScopesOfAccess({
      scopes: authorizationCode.scopes,
      type: 'MCP'
    });

    if (grantedScopes.length === 0) {
      throw new OAuthError(
        OAuthErrorCode.InvalidScope,
        'No valid MCP scopes granted'
      );
    }

    let client: OAuthClientMetadata;

    try {
      client = await this.oauthClientService.getClient(dto.client_id);
    } catch (error) {
      this.logger.warn(
        `Failed to load MCP OAuth client metadata during token exchange: ${error instanceof Error ? error.message : String(error)}`
      );

      throw new OAuthError(
        OAuthErrorCode.InvalidClient,
        'Unable to verify client metadata'
      );
    }

    if (
      !client.grant_types.includes('authorization_code') ||
      !client.response_types.includes('code')
    ) {
      throw new OAuthError(
        OAuthErrorCode.UnauthorizedClient,
        'Client is not authorized for authorization_code grant'
      );
    }

    const supportsRefreshToken = client.grant_types.includes('refresh_token');
    const refreshToken = supportsRefreshToken
      ? this.generateOpaqueToken(REFRESH_TOKEN_PREFIX)
      : undefined;
    const oauthRefreshTokenHash = refreshToken
      ? hashToken(refreshToken)
      : undefined;

    const settings: AccessSettings = {
      oauth: {
        clientId: client.client_id
      }
    };

    const access = await this.accessService.createAccess({
      oauthRefreshTokenHash,
      alias: sanitizeClientName(client.client_name),
      expiresAt: accessExpiresAt,
      scopes: grantedScopes,
      settings: settings as Prisma.InputJsonValue,
      type: 'MCP',
      user: {
        connect: {
          id: authorizationCode.userId
        }
      }
    });

    let accessToken: string;
    let accessTokenTtlMs: number;

    try {
      ({ accessToken, accessTokenTtlMs } = await this.issueAccessToken({
        accessExpiresAt: access.expiresAt,
        accessId: access.id,
        clientId: client.client_id,
        resource: expectedResource,
        scopes: grantedScopes,
        userId: authorizationCode.userId
      }));
    } catch (error) {
      try {
        await this.accessService.deleteAccessIfExists(access.id);
      } catch (rollbackError) {
        this.logger.warn(
          `Failed to roll back MCP OAuth access ${access.id} after token issuance failure: ${rollbackError instanceof Error ? rollbackError.message : String(rollbackError)}`
        );
      }

      throw error;
    }

    try {
      await this.oauthStorageService.markAuthorizationCodeUsed(dto.code, {
        accessId: access.id
      });
    } catch (error) {
      this.logger.warn(
        `Failed to record authorization code replay marker for MCP OAuth access ${access.id}: ${error instanceof Error ? error.message : String(error)}`
      );
    }

    return {
      access_token: accessToken,
      expires_in: Math.floor(accessTokenTtlMs / 1000),
      ...(refreshToken ? { refresh_token: refreshToken } : {}),
      scope: grantedScopes.join(' '),
      token_type: 'Bearer'
    };
  }

  /**
   * Validates a DB-backed refresh token, stores a fresh access token, and
   * atomically rotates `Access.oauthRefreshTokenHash` via a conditional update.
   * Reusing a rotated refresh token past the grace window revokes the Access
   * record (OAuth 2.1 §4.3.1).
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

    if (dto.resource) {
      this.assertMatchingResource(dto.resource, expectedResource);
    }

    const oldRefreshTokenHash = hashToken(dto.refresh_token);
    const access = await this.accessService.access({
      oauthRefreshTokenHash: oldRefreshTokenHash,
      type: 'MCP'
    });

    if (!access) {
      const usedRefreshToken =
        await this.oauthStorageService.getUsedRefreshToken(oldRefreshTokenHash);

      if (
        usedRefreshToken &&
        Date.now() - usedRefreshToken.rotatedAt >
          OAuthTokenService.REFRESH_REPLAY_GRACE_PERIOD_MS
      ) {
        this.logger.warn(
          `Revoking MCP OAuth access ${usedRefreshToken.accessId} due to refresh token replay`
        );
        await this.accessService.deleteAccessIfExists(
          usedRefreshToken.accessId
        );
      }

      throw new OAuthError(
        OAuthErrorCode.InvalidGrant,
        'Refresh token is invalid or expired'
      );
    }

    const oauthClientId = (access.settings as AccessSettings)?.oauth?.clientId;

    if (oauthClientId !== dto.client_id) {
      throw new OAuthError(
        OAuthErrorCode.InvalidGrant,
        'Refresh token does not match request parameters'
      );
    }

    if (this.accessService.isExpired(access)) {
      throw new OAuthError(
        OAuthErrorCode.InvalidGrant,
        'Associated access has been revoked or expired'
      );
    }

    const grantedScopes = getScopesOfAccess({
      scopes: access.scopes,
      type: 'MCP'
    });

    if (grantedScopes.length === 0) {
      throw new OAuthError(
        OAuthErrorCode.InvalidScope,
        'No valid MCP scopes granted'
      );
    }

    const newRefreshToken = this.generateOpaqueToken(REFRESH_TOKEN_PREFIX);
    const newRefreshTokenHash = hashToken(newRefreshToken);

    const { accessToken, accessTokenTtlMs, remainingMs } =
      await this.issueAccessToken({
        accessExpiresAt: access.expiresAt,
        accessId: access.id,
        clientId: dto.client_id,
        resource: expectedResource,
        scopes: grantedScopes,
        userId: access.userId
      });

    const rotatedCount = await this.accessService.rotateOAuthRefreshToken({
      newRefreshTokenHash,
      oldRefreshTokenHash,
      id: access.id
    });

    if (rotatedCount !== 1) {
      throw new OAuthError(
        OAuthErrorCode.InvalidGrant,
        'Refresh token is invalid or expired'
      );
    }

    try {
      await this.oauthStorageService.markRefreshTokenUsed(
        oldRefreshTokenHash,
        {
          accessId: access.id,
          rotatedAt: Date.now()
        },
        Math.min(remainingMs, OAuthTokenService.USED_REFRESH_TOKEN_MAX_TTL_MS)
      );
    } catch (error) {
      this.logger.warn(
        `Failed to record refresh token replay marker for MCP OAuth access ${access.id}: ${error instanceof Error ? error.message : String(error)}`
      );
    }

    return {
      access_token: accessToken,
      expires_in: Math.floor(accessTokenTtlMs / 1000),
      refresh_token: newRefreshToken,
      scope: grantedScopes.join(' '),
      token_type: 'Bearer'
    };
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
      token,
      clientId: stored.clientId,
      expiresAt: stored.expiresAt,
      extra: {
        accessId: stored.accessId,
        userId: stored.userId
      },
      resource: new URL(stored.resource),
      scopes: stored.scopes
    };
  }

  private assertMatchingResource(
    resource: string,
    expectedResource: string
  ): void {
    const normalized = normalizeResourceUrl(resource);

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

  private async issueAccessToken({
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
  }): Promise<{
    accessToken: string;
    accessTokenTtlMs: number;
    remainingMs: number;
  }> {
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
    const accessToken = this.generateOpaqueToken(OAUTH_ACCESS_TOKEN_PREFIX);

    const accessTokenData: OAuthStoredToken = {
      accessId,
      clientId,
      resource,
      scopes,
      userId,
      expiresAt: Math.floor((now + accessTokenTtlMs) / 1000)
    };

    await this.oauthStorageService.storeAccessToken(
      accessToken,
      accessTokenData,
      accessTokenTtlMs
    );

    return {
      accessToken,
      accessTokenTtlMs,
      remainingMs
    };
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
