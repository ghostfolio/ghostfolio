import { Activity } from '@ghostfolio/common/interfaces';

export interface PortfolioCalculatorActivity extends Pick<
  Activity,
  'tags' | 'type'
> {
  assetProfile: Pick<
    Activity['assetProfile'],
    'currency' | 'dataSource' | 'name' | 'symbol' | 'userId'
  > &
    Partial<Pick<Activity['assetProfile'], 'assetSubClass'>>;
  date: string;
  fee: Big;
  feeInBaseCurrency?: Big;
  quantity: Big;
  unitPrice: Big;
}
