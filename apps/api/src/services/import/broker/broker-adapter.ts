import {
  BrokerSourceRow,
  BrokerFormat
} from '@ghostfolio/common/interfaces/broker-import.interface';

export interface BrokerAdapter {
  readonly format: BrokerFormat;
  incomeGroup?(row: BrokerSourceRow): string | undefined;
  recognizes(csv: string): boolean;
  parse(csv: string): {
    sourceAccount: string;
    rows: BrokerSourceRow[];
    ordering?: 'ASCENDING' | 'DESCENDING' | 'UNSPECIFIED';
  };
}
