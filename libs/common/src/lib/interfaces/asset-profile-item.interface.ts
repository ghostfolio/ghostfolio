import {
  AssetClass,
  AssetSubClass,
  DataSource
} from '@ghostfolio/prisma/enums';

import { DataProviderInfo } from './data-provider-info.interface';

export interface AssetProfileItem {
  activitiesCount: number;
  assetClass?: AssetClass | null;
  assetSubClass?: AssetSubClass | null;
  comment?: string | null;
  countriesCount: number;
  currency: string;
  dataProviderInfo?: DataProviderInfo;
  dataSource: DataSource;
  date?: Date;
  id?: string;
  isActive: boolean;
  isBenchmark?: boolean;
  isin?: string | null;
  isUsedByUsersWithSubscription?: boolean;
  lastMarketPrice?: number;
  marketDataItemCount: number;
  name?: string | null;
  sectorsCount: number;
  symbol: string;
  watchedByCount: number;
}
