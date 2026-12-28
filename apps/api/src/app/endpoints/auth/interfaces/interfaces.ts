import { AuthDeviceDto } from '@ghostfolio/common/dtos';

import { Provider } from '@prisma/client';

export interface AuthDeviceDialogParams {
  authDevice: AuthDeviceDto;
}

export interface ExchangeOAuthLoginCodeParams {
  code: string;
  state?: string;
}

export interface GetLanguageCodeParams {
  acceptLanguage?: string;
  userId?: string;
}

export interface OAuthLoginCodePayload {
  state: string;
  userId: string;
}

/**
 * Metadata which passport gives to a state store. The callback URL is
 * absolute: passport resolves a relative callback URL with the request URL.
 */
export interface OAuthStateStoreMeta {
  callbackURL: string;
}

export interface OidcContext {
  claims?: {
    sub?: string;
  };
}

export interface OidcIdToken {
  sub?: string;
}

export interface OidcParams {
  sub?: string;
}

export interface OidcProfile {
  id?: string;
  sub?: string;
}

export interface ValidateOAuthLoginParams {
  provider: Provider;
  thirdPartyId: string;
}
