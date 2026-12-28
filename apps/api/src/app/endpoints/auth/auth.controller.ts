import { AllowDuringImpersonation } from '@ghostfolio/api/decorators/allow-during-impersonation.decorator';
import { HasPermission } from '@ghostfolio/api/decorators/has-permission.decorator';
import { CustomThrottlerGuard } from '@ghostfolio/api/guards/custom-throttler.guard';
import { HasPermissionGuard } from '@ghostfolio/api/guards/has-permission.guard';
import { OAuthCallbackGuard } from '@ghostfolio/api/guards/oauth-callback.guard';
import { AuthDeviceDto } from '@ghostfolio/common/dtos';
import { OAuthResponse } from '@ghostfolio/common/interfaces';
import { permissions } from '@ghostfolio/common/permissions';

import {
  Body,
  Controller,
  Get,
  HttpException,
  Logger,
  Post,
  Req,
  Res,
  UseGuards,
  Version,
  VERSION_NEUTRAL
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type {
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON
} from '@simplewebauthn/server';
import { Request, Response } from 'express';
import { getReasonPhrase, StatusCodes } from 'http-status-codes';

import { AccessTokenLoginDto } from './access-token-login.dto';
import { AuthService } from './auth.service';
import { ExchangeOAuthLoginCodeDto } from './exchange-oauth-login-code.dto';
import { GenerateAuthenticationOptionsDto } from './generate-authentication-options.dto';
import { clearOAuthStateCookie, getOAuthState } from './oauth-state.helper';
import { OidcEnabledGuard } from './oidc-enabled.guard';
import { VerifyAttestationDto } from './verify-attestation.dto';
import { VerifyAuthenticationDto } from './verify-authentication.dto';
import { WebAuthService } from './web-auth.service';

@AllowDuringImpersonation()
@Controller('auth')
export class AuthController {
  public constructor(
    private readonly authService: AuthService,
    private readonly webAuthService: WebAuthService
  ) {}

  @Post('anonymous')
  @UseGuards(CustomThrottlerGuard)
  public async accessTokenLogin(
    @Body() body: AccessTokenLoginDto
  ): Promise<OAuthResponse> {
    try {
      const authToken = await this.authService.validateAnonymousLogin(
        body.accessToken
      );
      return { authToken };
    } catch {
      throw new HttpException(
        getReasonPhrase(StatusCodes.FORBIDDEN),
        StatusCodes.FORBIDDEN
      );
    }
  }

  @Post('oauth/exchange-code')
  @UseGuards(CustomThrottlerGuard)
  public exchangeOAuthLoginCode(
    @Body() { code }: ExchangeOAuthLoginCodeDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response
  ): OAuthResponse {
    try {
      const authToken = this.authService.exchangeOAuthLoginCode({
        code,
        state: getOAuthState(request)
      });

      clearOAuthStateCookie(response);

      return { authToken };
    } catch (error) {
      Logger.warn(
        `Failed to exchange the OAuth login code: ${(error as Error).message}`,
        'AuthController'
      );

      throw new HttpException(
        getReasonPhrase(StatusCodes.FORBIDDEN),
        StatusCodes.FORBIDDEN
      );
    }
  }

  @Get('google')
  @UseGuards(AuthGuard('google'))
  public googleLogin() {
    // Initiates the Google OAuth2 login flow
  }

  @Get('google/callback')
  @UseGuards(OAuthCallbackGuard('google'))
  @Version(VERSION_NEUTRAL)
  public async googleLoginCallback(
    @Req() request: Request,
    @Res() response: Response
  ) {
    await this.redirectToAuthPage({ request, response });
  }

  @Get('oidc')
  @UseGuards(OidcEnabledGuard, AuthGuard('oidc'))
  @Version(VERSION_NEUTRAL)
  public oidcLogin() {
    // Initiates the OIDC login flow
  }

  @Get('oidc/callback')
  @UseGuards(OidcEnabledGuard, OAuthCallbackGuard('oidc'))
  @Version(VERSION_NEUTRAL)
  public async oidcLoginCallback(
    @Req() request: Request,
    @Res() response: Response
  ) {
    await this.redirectToAuthPage({ request, response });
  }

  @Post('webauthn/generate-authentication-options')
  @UseGuards(CustomThrottlerGuard)
  public async generateAuthenticationOptions(
    @Body() body: GenerateAuthenticationOptionsDto
  ): Promise<PublicKeyCredentialRequestOptionsJSON> {
    return this.webAuthService.generateAuthenticationOptions(body.deviceId);
  }

  @Get('webauthn/generate-registration-options')
  @HasPermission(permissions.updateAuthDevice)
  @UseGuards(AuthGuard('jwt'), HasPermissionGuard)
  public async generateRegistrationOptions(): Promise<PublicKeyCredentialCreationOptionsJSON> {
    return this.webAuthService.generateRegistrationOptions();
  }

  @HasPermission(permissions.updateAuthDevice)
  @Post('webauthn/verify-attestation')
  @UseGuards(AuthGuard('jwt'), HasPermissionGuard)
  public async verifyAttestation(
    @Body() body: VerifyAttestationDto
  ): Promise<AuthDeviceDto> {
    return this.webAuthService.verifyAttestation(body.credential);
  }

  @Post('webauthn/verify-authentication')
  @UseGuards(CustomThrottlerGuard)
  public async verifyAuthentication(
    @Body() body: VerifyAuthenticationDto
  ): Promise<OAuthResponse> {
    try {
      const authToken = await this.webAuthService.verifyAuthentication(
        body.deviceId,
        body.credential
      );
      return { authToken };
    } catch {
      throw new HttpException(
        getReasonPhrase(StatusCodes.FORBIDDEN),
        StatusCodes.FORBIDDEN
      );
    }
  }

  /**
   * Redirects to the auth page after an OAuth sign-in. The URL has no access
   * token, only a login code in the fragment, which the client exchanges for
   * an access token. The URL is relative: the browser stays on the host of the
   * callback, which has the state cookie.
   */
  private async redirectToAuthPage({
    request,
    response
  }: {
    request: Request;
    response: Response;
  }) {
    const state = getOAuthState(request);
    const userId: string = (request.user as any)?.userId;

    const languageCode = await this.authService.getLanguageCode({
      userId,
      acceptLanguage: request.headers['accept-language']
    });

    const authPageUrl = `/${languageCode}/auth`;

    if (state && userId) {
      const code = this.authService.createOAuthLoginCode({ state, userId });

      response.redirect(`${authPageUrl}#code=${code}`);
    } else {
      response.redirect(authPageUrl);
    }
  }
}
