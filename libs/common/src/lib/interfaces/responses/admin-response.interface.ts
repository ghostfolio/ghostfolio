import { DataProviderInfo } from '../data-provider-info.interface';

export interface AdminResponse {
  activitiesCount: number;
  dataProviders: (DataProviderInfo & {
    assetProfileCount: number;
    useForExchangeRates: boolean;
  })[];
  settings: { [key: string]: boolean | object | string | string[] };
  userCount: number;
  version: string;
}
