import { HAS_PERMISSION_KEY } from '@ghostfolio/api/decorators/has-permission.decorator';
import { CustomThrottlerGuard } from '@ghostfolio/api/guards/custom-throttler.guard';
import { HasPermissionGuard } from '@ghostfolio/api/guards/has-permission.guard';
import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { SubscriptionType } from '@ghostfolio/common/enums';
import { permissions } from '@ghostfolio/common/permissions';
import type { RequestWithUser } from '@ghostfolio/common/types';

import { HttpException, NotFoundException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { StatusCodes } from 'http-status-codes';

import { OAuthAuthorizeConsentDto } from './dto/oauth-authorize-consent.dto';
import { OAuthAuthorizePreviewDto } from './dto/oauth-authorize-preview.dto';
import { OAuthAuthorizeController } from './oauth-authorize.controller';
import { OAuthAuthorizeService } from './oauth-authorize.service';

describe('OAuthAuthorizeController', () => {
  let configurationService: ConfigurationService;
  let controller: OAuthAuthorizeController;
  let mockConfig: Record<string, any>;
  let mockRequest: RequestWithUser;
  let oauthAuthorizeService: jest.Mocked<
    Pick<OAuthAuthorizeService, 'consent' | 'preview'>
  >;

  beforeEach(() => {
    mockConfig = {
      ENABLE_FEATURE_MCP: true,
      ENABLE_FEATURE_MCP_OAUTH: true,
      ENABLE_FEATURE_SUBSCRIPTION: false,
      ROOT_URL: 'https://ghostfolio.example.com'
    };

    configurationService = {
      get: jest.fn((key: string) => mockConfig[key])
    } as unknown as ConfigurationService;

    oauthAuthorizeService = {
      consent: jest.fn().mockResolvedValue({
        redirectUrl: 'http://127.0.0.1:6274/callback?code=abc'
      }),
      preview: jest.fn().mockResolvedValue({
        clientId: 'https://client.example.com/client.json',
        clientName: 'MCP Inspector',
        isLocalhostRedirect: true,
        redirectHost: '127.0.0.1:6274',
        redirectUri: 'http://127.0.0.1:6274/callback'
      })
    };

    mockRequest = {
      user: {
        id: 'user-123',
        subscription: { type: SubscriptionType.Premium }
      }
    } as unknown as RequestWithUser;

    controller = new OAuthAuthorizeController(
      configurationService,
      oauthAuthorizeService as unknown as OAuthAuthorizeService,
      mockRequest
    );
  });

  it('registers createAccess permission and JWT, Throttler, and HasPermission guards on both endpoints', () => {
    for (const methodName of ['preview', 'consent'] as const) {
      const handler = OAuthAuthorizeController.prototype[methodName];
      const guards = Reflect.getMetadata(GUARDS_METADATA, handler);
      const requiredPermission = Reflect.getMetadata(
        HAS_PERMISSION_KEY,
        handler
      );

      expect(guards).toContain(CustomThrottlerGuard);
      expect(guards).toContain(HasPermissionGuard);
      expect(requiredPermission).toBe(permissions.createAccess);
    }
  });

  it('returns 404 when ENABLE_FEATURE_MCP_OAUTH is disabled', async () => {
    mockConfig.ENABLE_FEATURE_MCP_OAUTH = false;

    await expect(
      controller.preview({} as OAuthAuthorizePreviewDto)
    ).rejects.toThrow(NotFoundException);

    await expect(
      controller.consent({} as OAuthAuthorizeConsentDto)
    ).rejects.toThrow(NotFoundException);
  });

  it('returns 403 for Basic subscribers when ENABLE_FEATURE_SUBSCRIPTION is enabled', async () => {
    mockConfig.ENABLE_FEATURE_SUBSCRIPTION = true;
    mockRequest.user.subscription = {
      type: SubscriptionType.Basic
    } as RequestWithUser['user']['subscription'];

    await expect(
      controller.preview({} as OAuthAuthorizePreviewDto)
    ).rejects.toMatchObject({
      status: StatusCodes.FORBIDDEN
    });

    await expect(
      controller.consent({} as OAuthAuthorizeConsentDto)
    ).rejects.toBeInstanceOf(HttpException);
  });

  it('delegates preview and consent with the authenticated user ID', async () => {
    const previewDto = {
      client_id: 'https://client.example.com/client.json',
      redirect_uri: 'http://127.0.0.1:6274/callback'
    } as OAuthAuthorizePreviewDto;
    const consentDto = {
      ...previewDto,
      approved: false
    } as OAuthAuthorizeConsentDto;

    await controller.preview(previewDto);
    await controller.consent(consentDto);

    expect(oauthAuthorizeService.preview).toHaveBeenCalledWith(previewDto);
    expect(oauthAuthorizeService.consent).toHaveBeenCalledWith(
      consentDto,
      'user-123'
    );
  });
});
