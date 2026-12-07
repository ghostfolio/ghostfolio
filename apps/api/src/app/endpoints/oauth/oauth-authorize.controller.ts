import { HasPermission } from '@ghostfolio/api/decorators/has-permission.decorator';
import { CustomThrottlerGuard } from '@ghostfolio/api/guards/custom-throttler.guard';
import { HasPermissionGuard } from '@ghostfolio/api/guards/has-permission.guard';
import { isMcpOAuthEnabled } from '@ghostfolio/api/helper/mcp-oauth.helper';
import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { SubscriptionType } from '@ghostfolio/common/enums';
import {
  OAuthAuthorizeConsentResponse,
  OAuthAuthorizePreviewResponse
} from '@ghostfolio/common/interfaces';
import { permissions } from '@ghostfolio/common/permissions';
import type { RequestWithUser } from '@ghostfolio/common/types';

import {
  Body,
  Controller,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  NotFoundException,
  Post,
  UseGuards
} from '@nestjs/common';
import { REQUEST } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { StatusCodes, getReasonPhrase } from 'http-status-codes';

import { OAuthAuthorizeConsentDto } from './dto/oauth-authorize-consent.dto';
import { OAuthAuthorizePreviewDto } from './dto/oauth-authorize-preview.dto';
import { OAuthAuthorizeService } from './oauth-authorize.service';

/**
 * Signed-in endpoints backing the Angular /oauth/authorize consent screen.
 * Intentionally omits @AllowDuringImpersonation() so impersonated sessions
 * cannot authorize OAuth clients on behalf of another user.
 */
@Controller('oauth/authorize')
export class OAuthAuthorizeController {
  public constructor(
    private readonly configurationService: ConfigurationService,
    private readonly oauthAuthorizeService: OAuthAuthorizeService,
    @Inject(REQUEST) private readonly request: RequestWithUser
  ) {}

  @HasPermission(permissions.createAccess)
  @HttpCode(HttpStatus.OK)
  @Post('consent')
  @UseGuards(AuthGuard('jwt'), CustomThrottlerGuard, HasPermissionGuard)
  public async consent(
    @Body() dto: OAuthAuthorizeConsentDto
  ): Promise<OAuthAuthorizeConsentResponse> {
    this.assertAuthorizeAccessAllowed();

    return this.oauthAuthorizeService.consent(dto, this.request.user.id);
  }

  @HasPermission(permissions.createAccess)
  @HttpCode(HttpStatus.OK)
  @Post('preview')
  @UseGuards(AuthGuard('jwt'), CustomThrottlerGuard, HasPermissionGuard)
  public async preview(
    @Body() dto: OAuthAuthorizePreviewDto
  ): Promise<OAuthAuthorizePreviewResponse> {
    this.assertAuthorizeAccessAllowed();

    return this.oauthAuthorizeService.preview(dto);
  }

  private assertAuthorizeAccessAllowed(): void {
    if (!isMcpOAuthEnabled(this.configurationService)) {
      throw new NotFoundException();
    }

    if (
      this.configurationService.get('ENABLE_FEATURE_SUBSCRIPTION') &&
      this.request.user.subscription?.type === SubscriptionType.Basic
    ) {
      throw new HttpException(
        getReasonPhrase(StatusCodes.FORBIDDEN),
        StatusCodes.FORBIDDEN
      );
    }
  }
}
