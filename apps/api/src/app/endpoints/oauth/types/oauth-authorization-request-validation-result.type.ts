import { OAuthClientMetadata } from '../interfaces/oauth-client-metadata.interface';

export type OAuthAuthorizationRequestValidationResult =
  | { errorRedirectUrl: string }
  | {
      client: OAuthClientMetadata;
      codeChallenge: string;
      expectedResource: string;
      redirectUri: string;
    };
