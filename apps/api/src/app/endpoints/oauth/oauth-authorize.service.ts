import {
  getMcpOAuthBaseUrl,
  getNormalizedMcpResourceUrl,
  LOOPBACK_HOSTNAMES,
  normalizeResourceUrl,
  sanitizeClientName
} from '@ghostfolio/api/helper/mcp-oauth.helper';
import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import {
  OAuthAuthorizeConsentResponse,
  OAuthAuthorizePreviewResponse
} from '@ghostfolio/common/interfaces';
import { getScopesOfAccess } from '@ghostfolio/common/scopes';

import { OAuthError } from '@modelcontextprotocol/server';
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { randomBytes } from 'node:crypto';

import { OAuthAuthorizeConsentDto } from './dto/oauth-authorize-consent.dto';
import { OAuthAuthorizePreviewDto } from './dto/oauth-authorize-preview.dto';
import { OAuthClientMetadata } from './interfaces/oauth-client-metadata.interface';
import { OAuthClientService } from './oauth-client.service';
import { OAuthStorageService } from './oauth-storage.service';
import { OAuthAuthorizationRequestValidationResult } from './types/oauth-authorization-request-validation-result.type';

const AUTHORIZATION_CODE_ENTROPY_BYTES = 32;
const PKCE_CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

@Injectable()
export class OAuthAuthorizeService {
  private readonly logger = new Logger(OAuthAuthorizeService.name);

  public constructor(
    private readonly configurationService: ConfigurationService,
    private readonly oauthClientService: OAuthClientService,
    private readonly oauthStorageService: OAuthStorageService
  ) {}

  /**
   * Processes the user's consent decision. Re-validates the full authorization
   * request (never trusting client-side preview state), issues a single-use
   * authorization code on approval, and returns the redirect URL.
   */
  public async consent(
    dto: OAuthAuthorizeConsentDto,
    userId: string
  ): Promise<OAuthAuthorizeConsentResponse> {
    const validation = await this.validateAuthorizationRequest(dto);

    if ('errorRedirectUrl' in validation) {
      return { redirectUrl: validation.errorRedirectUrl };
    }

    if (!dto.approved) {
      return {
        redirectUrl: this.buildRedirectUrl(validation.redirectUri, {
          error: 'access_denied',
          error_description: 'The user denied the authorization request',
          state: dto.state
        })
      };
    }

    const grantedScopes = getScopesOfAccess({
      scopes: dto.scopes ?? [],
      type: 'MCP'
    });

    if (grantedScopes.length === 0) {
      throw new BadRequestException('At least one valid MCP scope is required');
    }

    if (!dto.expiresAt) {
      throw new BadRequestException('expiresAt is required');
    }

    const code = randomBytes(AUTHORIZATION_CODE_ENTROPY_BYTES).toString(
      'base64url'
    );

    await this.oauthStorageService.storeAuthorizationCode(code, {
      userId,
      clientId: validation.client.client_id,
      codeChallenge: validation.codeChallenge,
      codeChallengeMethod: 'S256',
      expiresAt: dto.expiresAt,
      redirectUri: validation.redirectUri,
      resource: validation.expectedResource,
      scopes: grantedScopes
    });

    return {
      redirectUrl: this.buildRedirectUrl(validation.redirectUri, {
        code,
        state: dto.state
      })
    };
  }

  /**
   * Validates an OAuth 2.1 authorization request and returns verified client
   * metadata for the consent screen, or a redirect URL carrying an OAuth error
   * once client_id and redirect_uri are verified (OAuth 2.1 §4.1.2.1).
   */
  public async preview(
    dto: OAuthAuthorizePreviewDto
  ): Promise<OAuthAuthorizePreviewResponse> {
    const validation = await this.validateAuthorizationRequest(dto);

    if ('errorRedirectUrl' in validation) {
      return { redirectUrl: validation.errorRedirectUrl };
    }

    const parsedRedirectUri = new URL(validation.redirectUri);

    return {
      clientId: validation.client.client_id,
      clientName: sanitizeClientName(validation.client.client_name),
      isLocalhostRedirect: LOOPBACK_HOSTNAMES.has(parsedRedirectUri.hostname),
      redirectHost: parsedRedirectUri.host,
      redirectUri: validation.redirectUri
    };
  }

  private buildRedirectUrl(
    redirectUri: string,
    params: Record<string, string | undefined>
  ): string {
    const url = new URL(redirectUri);

    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined) {
        url.searchParams.set(key, value);
      }
    }

    url.searchParams.set('iss', getMcpOAuthBaseUrl(this.configurationService));

    return url.toString();
  }

  /**
   * Enforces OAuth 2.1 §4.1.2.1 validation order: verify client_id and
   * redirect_uri first (failing closed with 400 and never redirecting); once
   * both are verified, return error redirect URLs for invalid request params.
   */
  private async validateAuthorizationRequest(
    dto: OAuthAuthorizePreviewDto
  ): Promise<OAuthAuthorizationRequestValidationResult> {
    let client: OAuthClientMetadata;

    try {
      client = await this.oauthClientService.getClient(dto.client_id);
    } catch (error) {
      if (!(error instanceof OAuthError)) {
        throw error;
      }

      this.logger.warn(
        `Failed to load MCP OAuth client metadata during authorization: ${error.message}`
      );

      throw new BadRequestException('Unable to verify client metadata');
    }

    if (
      !this.oauthClientService.validateRedirectUri(client, dto.redirect_uri)
    ) {
      throw new BadRequestException('Invalid redirect_uri');
    }

    if (
      !client.grant_types.includes('authorization_code') ||
      !client.response_types.includes('code')
    ) {
      return {
        errorRedirectUrl: this.buildRedirectUrl(dto.redirect_uri, {
          error: 'unauthorized_client',
          error_description:
            'Client is not authorized for authorization_code grant',
          state: dto.state
        })
      };
    }

    if (!dto.response_type) {
      return {
        errorRedirectUrl: this.buildRedirectUrl(dto.redirect_uri, {
          error: 'invalid_request',
          error_description: 'Missing required parameter: response_type',
          state: dto.state
        })
      };
    }

    if (dto.response_type !== 'code') {
      return {
        errorRedirectUrl: this.buildRedirectUrl(dto.redirect_uri, {
          error: 'unsupported_response_type',
          error_description: 'Only response_type=code is supported',
          state: dto.state
        })
      };
    }

    if (
      dto.code_challenge_method !== 'S256' ||
      !dto.code_challenge ||
      !PKCE_CHALLENGE_PATTERN.test(dto.code_challenge)
    ) {
      return {
        errorRedirectUrl: this.buildRedirectUrl(dto.redirect_uri, {
          error: 'invalid_request',
          error_description:
            'Valid PKCE code_challenge with S256 method is required',
          state: dto.state
        })
      };
    }

    const expectedResource = getNormalizedMcpResourceUrl(
      this.configurationService
    );

    if (dto.resource) {
      const normalizedResource = normalizeResourceUrl(dto.resource);

      if (!normalizedResource || normalizedResource !== expectedResource) {
        return {
          errorRedirectUrl: this.buildRedirectUrl(dto.redirect_uri, {
            error: 'invalid_target',
            error_description:
              'Resource parameter does not match this MCP server',
            state: dto.state
          })
        };
      }
    }

    return {
      client,
      expectedResource,
      codeChallenge: dto.code_challenge,
      redirectUri: dto.redirect_uri
    };
  }
}
