export interface OAuthStoredToken {
  accessId: string;
  clientId: string;
  /** Unix timestamp in seconds (matches MCP SDK AuthInfo.expiresAt) */
  expiresAt: number;
  resource: string;
  scopes: string[];
  userId: string;
}
