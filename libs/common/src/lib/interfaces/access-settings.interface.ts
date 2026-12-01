import { Filter } from './filter.interface';

export interface AccessSettings {
  filters?: Filter[];
  oauth?: {
    clientId: string;
  };
}
