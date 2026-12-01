export interface OAuthAuthorizationCode {
  clientId: string;
  codeChallenge: string;
  codeChallengeMethod: 'S256';
  expiresAt?: string;
  redirectUri: string;
  resource: string;
  scope?: string;
  scopes?: string[];
  userId: string;
}
