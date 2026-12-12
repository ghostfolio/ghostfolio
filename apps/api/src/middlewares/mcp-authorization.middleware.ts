import { OAUTH_ACCESS_TOKEN_PREFIX } from '@ghostfolio/api/app/endpoints/oauth/oauth-token.service';
import { getAccessIdOfBearerToken } from '@ghostfolio/api/helper/bearer-token.helper';
import {
  getMcpProtectedResourceMetadataUrl,
  getMcpResourceUrl,
  isMcpOAuthEnabled
} from '@ghostfolio/api/helper/mcp-oauth.helper';
import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { ImpersonationService } from '@ghostfolio/api/services/impersonation/impersonation.service';
import { UserService } from '@ghostfolio/api/services/user/user.service';
import { HEADER_KEY_TOKEN, MCP_REALM } from '@ghostfolio/common/config';
import { hasRole } from '@ghostfolio/common/permissions';
import type { ImpersonationContext } from '@ghostfolio/common/types';

import {
  bearerAuthChallengeResponse,
  OAuthError,
  OAuthErrorCode,
  OAuthTokenVerifier,
  verifyBearerToken
} from '@modelcontextprotocol/server';
import { RequestClient } from '@prisma/client';
import { NextFunction, Request, Response } from 'express';
import { getReasonPhrase, StatusCodes } from 'http-status-codes';

/**
 * Authenticates a request of a client of the model context protocol before the
 * transport reads it. The specification tells a server to answer an
 * unauthorized request with the status 401 and a challenge, hence the answer
 * cannot come from a guard: a guard runs while the transport dispatches the
 * message and can no longer set the status of the response.
 *
 * The challenge names the protected resource metadata (RFC 9728) only if the
 * authorization with OAuth 2.1 is enabled. Otherwise, a client which reads the
 * challenge asks the user for the identifier of the access instead of starting
 * a flow which would fail. When OAuth 2.1 is enabled, opaque `gfoa_` bearer
 * tokens are verified via `@modelcontextprotocol/server`'s `verifyBearerToken`
 * and resolved to their linked MCP access, while static access UUIDs remain
 * supported for backward compatibility.
 *
 * With the subscription, the user who granted the access has the same limits
 * as with the other clients: an inactive user and a user who exceeds the daily
 * request limit get the status 429, which also has to come from here.
 *
 * An authorized request is counted in the analytics of the user who granted
 * the access, as the strategies do for the requests of the other clients.
 */
export function createMcpAuthorizationMiddleware({
  configurationService,
  impersonationService,
  oauthTokenService,
  userService
}: {
  configurationService: ConfigurationService;
  impersonationService: ImpersonationService;
  oauthTokenService?: OAuthTokenVerifier;
  userService: UserService;
}) {
  return async (
    request: Request & { impersonationOfBearerToken?: ImpersonationContext },
    response: Response,
    next: NextFunction
  ) => {
    const authorizationHeader = request.headers[
      HEADER_KEY_TOKEN.toLowerCase()
    ] as string | undefined;
    const bearerToken = getAccessIdOfBearerToken(authorizationHeader);

    let impersonation: ImpersonationContext;

    if (
      isMcpOAuthEnabled(configurationService) &&
      oauthTokenService &&
      bearerToken?.startsWith(OAUTH_ACCESS_TOKEN_PREFIX)
    ) {
      const resourceMetadataUrl =
        getMcpProtectedResourceMetadataUrl(configurationService);

      try {
        const authInfo = await verifyBearerToken(`Bearer ${bearerToken}`, {
          resourceMetadataUrl,
          expectedResource: getMcpResourceUrl(configurationService),
          verifier: oauthTokenService
        });

        const accessId = authInfo.extra?.accessId as string | undefined;

        const resolvedImpersonation = await impersonationService.resolve({
          allowOAuthAccess: true,
          impersonationId: accessId,
          types: ['MCP']
        });

        if (!resolvedImpersonation.isActive) {
          return sendOAuthChallengeResponse({
            resourceMetadataUrl,
            response,
            error: new OAuthError(
              OAuthErrorCode.InvalidToken,
              'The access cannot be resolved'
            )
          });
        }

        impersonation = resolvedImpersonation;
      } catch (error) {
        if (!(error instanceof OAuthError)) {
          return next(error);
        }

        return sendOAuthChallengeResponse({
          error,
          resourceMetadataUrl,
          response
        });
      }
    } else {
      const resolvedImpersonation = await impersonationService.resolve({
        impersonationId: bearerToken,
        types: ['MCP']
      });

      if (!resolvedImpersonation.isActive) {
        return sendUnauthorizedResponse({
          configurationService,
          response,
          accessId: bearerToken
        });
      }

      impersonation = resolvedImpersonation;
    }

    if (configurationService.get('ENABLE_FEATURE_SUBSCRIPTION')) {
      const user = await userService.user({ id: impersonation.userId });

      if (!user) {
        return sendUnauthorizedResponse({
          configurationService,
          response,
          accessId: bearerToken
        });
      }

      const isRequestLimitExceeded =
        hasRole(user, 'INACTIVE') ||
        (await userService.isDailyRequestLimitExceeded({ user }));

      if (isRequestLimitExceeded) {
        return response.status(StatusCodes.TOO_MANY_REQUESTS).json({
          error: getReasonPhrase(StatusCodes.TOO_MANY_REQUESTS),
          message:
            'The request limit of the user who granted the access is exceeded'
        });
      }

      await userService.updateAnalytics({
        requestClient: RequestClient.MCP,
        userId: impersonation.userId
      });
    }

    // The guard of the route reads the resolved context from the same request,
    // hence the access is looked up once
    request.impersonationOfBearerToken = impersonation;

    return next();
  };
}

async function sendOAuthChallengeResponse({
  error,
  resourceMetadataUrl,
  response
}: {
  error: unknown;
  resourceMetadataUrl: string;
  response: Response;
}) {
  const challengeResponse = bearerAuthChallengeResponse(error, {
    resourceMetadataUrl
  });
  const wwwAuthenticate = challengeResponse.headers.get('WWW-Authenticate');

  if (wwwAuthenticate) {
    response.setHeader('WWW-Authenticate', wwwAuthenticate);
  }

  return response
    .status(challengeResponse.status)
    .json(await challengeResponse.json());
}

function sendUnauthorizedResponse({
  accessId,
  configurationService,
  response
}: {
  accessId?: string;
  configurationService: ConfigurationService;
  response: Response;
}) {
  const parameters = [`realm="${MCP_REALM}"`];

  if (isMcpOAuthEnabled(configurationService)) {
    parameters.push(
      `resource_metadata="${getMcpProtectedResourceMetadataUrl(configurationService)}"`
    );
  }

  if (accessId) {
    parameters.push(
      'error="invalid_token"',
      'error_description="The access cannot be resolved"'
    );
  }

  response.setHeader('WWW-Authenticate', `Bearer ${parameters.join(', ')}`);

  return response.status(StatusCodes.UNAUTHORIZED).json({
    error: getReasonPhrase(StatusCodes.UNAUTHORIZED),
    message: 'A valid access is required as a bearer token'
  });
}
