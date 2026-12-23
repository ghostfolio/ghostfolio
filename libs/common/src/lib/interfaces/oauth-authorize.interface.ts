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

export type OAuthAuthorizePreviewResponse =
  OAuthAuthorizeConsentResponse | OAuthAuthorizePreviewDetails;
