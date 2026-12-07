import { Filter } from './filter.interface';

export interface AccessSettings {
  filters?: Filter[];
  /**
   * Marks an access created by the OAuth 2.1 flow. Its identifier cannot be
   * used directly as a static bearer token.
   */
  oauth?: {
    clientId: string;
  };
}
