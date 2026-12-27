import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';

import { CanActivate, HttpException, Injectable } from '@nestjs/common';
import { getReasonPhrase, StatusCodes } from 'http-status-codes';

@Injectable()
export class OidcEnabledGuard implements CanActivate {
  public constructor(
    private readonly configurationService: ConfigurationService
  ) {}

  public canActivate() {
    if (!this.configurationService.get('ENABLE_FEATURE_AUTH_OIDC')) {
      throw new HttpException(
        getReasonPhrase(StatusCodes.FORBIDDEN),
        StatusCodes.FORBIDDEN
      );
    }

    return true;
  }
}
