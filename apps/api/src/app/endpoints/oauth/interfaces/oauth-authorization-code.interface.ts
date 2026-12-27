export interface OAuthAuthorizationCode {
  clientId: string;
  codeChallenge: string;
  codeChallengeMethod: 'S256';
  expiresAt: string;
  redirectUri: string;
  resource: string;
  scopes: string[];
  userId: string;
}
