import { LOOPBACK_HOSTNAMES } from '@ghostfolio/api/helper/mcp-oauth.helper';
import {
  assertSafeExternalUrl,
  fetchJsonWithSsrfGuard
} from '@ghostfolio/api/helper/ssrf-guard.helper';
import { RedisCacheService } from '@ghostfolio/api/services/redis-cache/redis-cache.service';

import { OAuthError, OAuthErrorCode } from '@modelcontextprotocol/server';
import { Injectable } from '@nestjs/common';
import ms from 'ms';

import { OAuthClientMetadata } from './interfaces/oauth-client-metadata.interface';

const FORBIDDEN_SHARED_SECRET_AUTH_METHODS = new Set([
  'client_secret_basic',
  'client_secret_jwt',
  'client_secret_post'
]);
const LOOPBACK_PORT_PATTERN =
  /^(http:\/\/(?:127\.0\.0\.1|\[::1\]|localhost)):\d+(?=[/?]|$)/;

@Injectable()
export class OAuthClientService {
  private static readonly CACHE_KEY_PREFIX = 'oauth:client:';
  private static readonly CACHE_TTL_MS = ms('1 hour');

  public constructor(private readonly redisCacheService: RedisCacheService) {}

  public async getClient(clientId: string): Promise<OAuthClientMetadata> {
    const parsedClientUrl = assertSafeExternalUrl(clientId);

    if (
      clientId.includes('#') ||
      parsedClientUrl.href !== clientId ||
      parsedClientUrl.pathname === '/'
    ) {
      throw new OAuthError(
        OAuthErrorCode.InvalidClientMetadata,
        'Client ID URL must be normalized and contain a path, but no fragment'
      );
    }

    const cacheKey = `${OAuthClientService.CACHE_KEY_PREFIX}${clientId}`;
    const cached = await this.redisCacheService.get(cacheKey);

    if (cached) {
      try {
        return JSON.parse(cached) as OAuthClientMetadata;
      } catch {
        // Ignore corrupted cache entry and refetch
      }
    }

    const rawMetadata = await fetchJsonWithSsrfGuard<unknown>(clientId);
    const metadata = this.parseClientMetadata(rawMetadata, clientId);

    await this.redisCacheService.set(
      cacheKey,
      JSON.stringify(metadata),
      OAuthClientService.CACHE_TTL_MS
    );

    return metadata;
  }

  public validateRedirectUri(
    client: OAuthClientMetadata,
    redirectUri: string
  ): boolean {
    return (
      this.isValidRedirectUri(redirectUri) &&
      client.redirect_uris.some((registeredUri) => {
        return (
          this.removeLoopbackPort(registeredUri) ===
          this.removeLoopbackPort(redirectUri)
        );
      })
    );
  }

  private isValidRedirectUri(uri: unknown): uri is string {
    if (typeof uri !== 'string') {
      return false;
    }

    try {
      const { hostname, password, protocol, username } = new URL(uri);

      return (
        !password &&
        !uri.includes('#') &&
        !username &&
        (protocol === 'https:' ||
          (protocol === 'http:' && LOOPBACK_HOSTNAMES.has(hostname)))
      );
    } catch {
      return false;
    }
  }

  private parseClientMetadata(
    raw: unknown,
    expectedClientId: string
  ): OAuthClientMetadata {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new OAuthError(
        OAuthErrorCode.InvalidClientMetadata,
        'Client metadata must be a JSON object'
      );
    }

    const data = raw as Record<string, unknown>;

    if (data.client_id !== expectedClientId) {
      throw new OAuthError(
        OAuthErrorCode.InvalidClientMetadata,
        'Client metadata client_id does not match requested client_id'
      );
    }

    if (
      typeof data.client_name !== 'string' ||
      data.client_name.trim().length === 0
    ) {
      throw new OAuthError(
        OAuthErrorCode.InvalidClientMetadata,
        'Client metadata must include a non-empty client_name'
      );
    }

    if (
      !Array.isArray(data.redirect_uris) ||
      data.redirect_uris.length === 0 ||
      !data.redirect_uris.every((uri) => this.isValidRedirectUri(uri))
    ) {
      throw new OAuthError(
        OAuthErrorCode.InvalidClientMetadata,
        'Client metadata must include a non-empty array of valid redirect_uris'
      );
    }

    if (Object.keys(data).some((key) => key.startsWith('client_secret'))) {
      throw new OAuthError(
        OAuthErrorCode.InvalidClientMetadata,
        'Client metadata must not contain client_secret properties'
      );
    }

    const grantTypes =
      data.grant_types === undefined
        ? ['authorization_code']
        : this.parseStringArray(data.grant_types, 'grant_types');

    const responseTypes =
      data.response_types === undefined
        ? ['code']
        : this.parseStringArray(data.response_types, 'response_types');

    this.validateTokenEndpointAuthMethods(data);

    return {
      client_id: data.client_id,
      client_name: data.client_name,
      grant_types: grantTypes,
      redirect_uris: data.redirect_uris,
      response_types: responseTypes
    };
  }

  private parseStringArray(value: unknown, fieldName: string): string[] {
    if (
      !Array.isArray(value) ||
      value.length === 0 ||
      !value.every((item) => typeof item === 'string' && item.trim().length > 0)
    ) {
      throw new OAuthError(
        OAuthErrorCode.InvalidClientMetadata,
        `Client metadata ${fieldName} must be a non-empty array of strings`
      );
    }

    return value as string[];
  }

  private removeLoopbackPort(uri: string) {
    return uri.replace(LOOPBACK_PORT_PATTERN, '$1');
  }

  private validateTokenEndpointAuthMethods(data: Record<string, unknown>) {
    if (data.token_endpoint_auth_methods_supported !== undefined) {
      const supportedMethods = this.parseStringArray(
        data.token_endpoint_auth_methods_supported,
        'token_endpoint_auth_methods_supported'
      );

      if (
        supportedMethods.some((method) =>
          FORBIDDEN_SHARED_SECRET_AUTH_METHODS.has(method)
        )
      ) {
        throw new OAuthError(
          OAuthErrorCode.InvalidClientMetadata,
          'Client metadata token_endpoint_auth_methods_supported must not include shared-secret methods'
        );
      }

      if (!supportedMethods.includes('none')) {
        throw new OAuthError(
          OAuthErrorCode.InvalidClientMetadata,
          'Client metadata token_endpoint_auth_methods_supported must include none'
        );
      }

      if (
        data.token_endpoint_auth_method !== undefined &&
        (typeof data.token_endpoint_auth_method !== 'string' ||
          !supportedMethods.includes(data.token_endpoint_auth_method))
      ) {
        throw new OAuthError(
          OAuthErrorCode.InvalidClientMetadata,
          'Client metadata token_endpoint_auth_method must be included in token_endpoint_auth_methods_supported'
        );
      }

      return;
    }

    if (
      data.token_endpoint_auth_method !== undefined &&
      data.token_endpoint_auth_method !== 'none'
    ) {
      throw new OAuthError(
        OAuthErrorCode.InvalidClientMetadata,
        'Client metadata token_endpoint_auth_method must be none'
      );
    }
  }
}
