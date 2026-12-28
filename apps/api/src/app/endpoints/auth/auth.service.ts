import {
  getLanguageCodeFromHeader,
  getSupportedLanguageCode
} from '@ghostfolio/api/helper/language.helper';
import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { PropertyService } from '@ghostfolio/api/services/property/property.service';
import { UserService } from '@ghostfolio/api/services/user/user.service';

import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHmac } from 'node:crypto';

import {
  ExchangeOAuthLoginCodeParams,
  GetLanguageCodeParams,
  OAuthLoginCodePayload,
  ValidateOAuthLoginParams
} from './interfaces/interfaces';
import { isValidOAuthState } from './oauth-state.helper';

@Injectable()
export class AuthService {
  public constructor(
    private readonly configurationService: ConfigurationService,
    private readonly jwtService: JwtService,
    private readonly propertyService: PropertyService,
    private readonly userService: UserService
  ) {}

  /**
   * Creates a short-lived login code for the redirect after an OAuth sign-in.
   * The login code is no access token: only the browser with the state of the
   * sign-in can exchange it for an access token.
   */
  public createOAuthLoginCode({ state, userId }: OAuthLoginCodePayload) {
    return this.jwtService.sign(
      { state, userId },
      { expiresIn: '5 minutes', secret: this.getOAuthLoginCodeSecret() }
    );
  }

  public exchangeOAuthLoginCode({ code, state }: ExchangeOAuthLoginCodeParams) {
    const payload = this.jwtService.verify<OAuthLoginCodePayload>(code, {
      secret: this.getOAuthLoginCodeSecret()
    });

    if (
      !isValidOAuthState({ actualState: payload.state, expectedState: state })
    ) {
      throw new Error('Invalid OAuth state');
    }

    return this.jwtService.sign({
      id: payload.userId
    });
  }

  /**
   * Gets the language of the user or the preferred language of the browser if
   * there is no user or the user has not set a language
   */
  public async getLanguageCode({
    acceptLanguage,
    userId
  }: GetLanguageCodeParams) {
    const user = userId ? await this.userService.user({ id: userId }) : null;
    const language = user?.settings?.settings?.language;

    return language
      ? getSupportedLanguageCode(language)
      : getLanguageCodeFromHeader(acceptLanguage);
  }

  public async validateAnonymousLogin(accessToken: string): Promise<string> {
    const hashedAccessToken = this.userService.createAccessToken({
      password: accessToken,
      salt: this.configurationService.get('ACCESS_TOKEN_SALT')
    });

    const [user] = await this.userService.users({
      where: { accessToken: hashedAccessToken }
    });

    if (user) {
      return this.jwtService.sign({
        id: user.id
      });
    }

    throw new Error();
  }

  public async validateOAuthLogin({
    provider,
    thirdPartyId
  }: ValidateOAuthLoginParams): Promise<string> {
    try {
      let [user] = await this.userService.users({
        where: { provider, thirdPartyId }
      });

      if (!user) {
        const isUserSignupEnabled =
          await this.propertyService.isUserSignupEnabled();

        if (!isUserSignupEnabled) {
          throw new Error('Sign up forbidden');
        }

        // Create new user if not found
        user = await this.userService.createUser({
          data: {
            provider,
            thirdPartyId
          }
        });
      }

      return user.id;
    } catch (error) {
      throw new InternalServerErrorException(
        'validateOAuthLogin',
        error instanceof Error ? error.message : 'Unknown error'
      );
    }
  }

  /**
   * Derives a separate secret for the login codes, so that the access token
   * strategy never accepts a login code.
   */
  private getOAuthLoginCodeSecret() {
    return createHmac('sha256', this.configurationService.get('JWT_SECRET_KEY'))
      .update('oauth-login-code')
      .digest('hex');
  }
}
