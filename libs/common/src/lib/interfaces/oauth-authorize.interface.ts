import type { Scope } from '@ghostfolio/common/scopes';

export interface OAuthAuthorizeConsentRequest extends OAuthAuthorizePreviewRequest {
  approved: boolean;
  expiresAt?: string;
  scopes?: Scope[];
}

export interface OAuthAuthorizeConsentResponse {
  redirectUrl: string;
}

export interface OAuthAuthorizePreviewDetails {
  clientId: string;
  clientName: string;
  isLocalhostRedirect: boolean;
  redirectHost: string;
  redirectUri: string;
}

export interface OAuthAuthorizePreviewRequest {
  client_id: string;
  code_challenge?: string;
  code_challenge_method?: string;
  redirect_uri: string;
  resource?: string;
  response_type?: string;
  scope?: string;
  state?: string;
}

export type OAuthAuthorizePreviewResponse =
  OAuthAuthorizeConsentResponse | OAuthAuthorizePreviewDetails;
