import { CustomThrottlerGuard } from '@ghostfolio/api/guards/custom-throttler.guard';
import { isMcpOAuthEnabled } from '@ghostfolio/api/helper/mcp-oauth.helper';
import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';

import { OAuthError, OAuthErrorCode } from '@modelcontextprotocol/server';
import {
  Body,
  Controller,
  HttpCode,
  HttpException,
  HttpStatus,
  NotFoundException,
  Post,
  Res,
  UseGuards,
  ValidationPipe
} from '@nestjs/common';
import type { Response } from 'express';

import { OAuthTokenDto } from './dto/oauth-token.dto';
import { OAuthTokenResponse } from './interfaces/oauth-token-response.interface';
import { OAuthTokenService } from './oauth-token.service';

@Controller('oauth')
export class OAuthTokenController {
  private readonly validationPipe = new ValidationPipe({
    exceptionFactory: () => {
      return new OAuthError(
        OAuthErrorCode.InvalidRequest,
        'The request parameters are malformed'
      );
    },
    transform: true,
    whitelist: true
  });

  public constructor(
    private readonly configurationService: ConfigurationService,
    private readonly oauthTokenService: OAuthTokenService
  ) {}

  /**
   * Handles OAuth 2.1 token exchange (`authorization_code`) and rotation
   * (`refresh_token`) requests per RFC 6749 §5.1, setting `no-store` cache
   * headers on both success and error responses.
   */
  @HttpCode(HttpStatus.OK)
  @Post('token')
  @UseGuards(CustomThrottlerGuard)
  public async token(
    @Body() body: Record<string, unknown>,
    @Res({ passthrough: true }) response: Response
  ): Promise<OAuthTokenResponse> {
    if (!isMcpOAuthEnabled(this.configurationService)) {
      throw new NotFoundException();
    }

    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Pragma', 'no-cache');

    try {
      const dto: OAuthTokenDto = await this.validationPipe.transform(body, {
        metatype: OAuthTokenDto,
        type: 'body'
      });

      if (!dto.grant_type) {
        throw new OAuthError(
          OAuthErrorCode.InvalidRequest,
          'Missing required parameter: grant_type'
        );
      }

      switch (dto.grant_type) {
        case 'authorization_code':
          return await this.oauthTokenService.exchangeAuthorizationCode(dto);
        case 'refresh_token':
          return await this.oauthTokenService.refreshAccessToken(dto);
        default:
          throw new OAuthError(
            OAuthErrorCode.UnsupportedGrantType,
            'Only authorization_code and refresh_token grant types are supported'
          );
      }
    } catch (error) {
      if (error instanceof OAuthError) {
        const statusCode =
          error.code === String(OAuthErrorCode.InvalidClient)
            ? HttpStatus.UNAUTHORIZED
            : HttpStatus.BAD_REQUEST;

        throw new HttpException(error.toResponseObject(), statusCode);
      }

      throw error;
    }
  }
}
