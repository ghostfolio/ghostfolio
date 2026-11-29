import { LookupItem } from '../lookup-item.interface';

export interface LookupResponse {
  items: LookupItem[];
  status?: 'OK' | 'UNAVAILABLE';
}
