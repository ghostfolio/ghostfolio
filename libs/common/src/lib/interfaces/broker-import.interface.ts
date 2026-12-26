export interface BrokerSourceRow {
  line: number;
  protocol: string;
  identitySource: 'PROTOCOL' | 'ORDER_REFERENCE';
  orderIdentity: string;
  orderReference: string;
  operationDate: string;
  valueDate: string;
  sourceType: string;
  attachment: 'NONE' | 'TRADE' | 'SALE' | 'DIVIDEND';
  kind:
    | 'BUY'
    | 'SELL'
    | 'DIVIDEND'
    | 'FEE'
    | 'TAX'
    | 'DEPOSIT'
    | 'WITHDRAWAL'
    | 'EXPENSE'
    | 'UNSUPPORTED';
  isin: string;
  ticker: string;
  quantity: string;
  amount: string;
  originalAmount: string;
  currency: string;
}
export type BrokerResolutionStatus =
  'AUTOMATIC' | 'CONFIRMATION_REQUIRED' | 'CONFIRMED' | 'UNRESOLVED';
export interface BrokerListingCandidate {
  key: string;
  id?: string;
  isin: string;
  symbol: string;
  dataSource: 'YAHOO';
  name: string;
  exchange: string;
  currency: string;
  sources: string[];
  assetClass?: import('@ghostfolio/prisma/enums').AssetClass | null;
  assetSubClass?: import('@ghostfolio/prisma/enums').AssetSubClass | null;
}
export interface BrokerInstrumentResolution {
  isin: string;
  name: string;
  status: BrokerResolutionStatus;
  reason:
    | 'UNIQUE'
    | 'MULTIPLE_LISTINGS'
    | 'MARKET_CONFIRMATION'
    | 'NO_EVIDENCE'
    | 'PROVIDER_UNAVAILABLE'
    | 'INVALID_ISIN'
    | 'PROFILE_CONFLICT';
  affectedOperations: number;
  candidates: BrokerListingCandidate[];
  selected?: string;
}
export interface BrokerCostAssociation {
  sourceId: string;
  line: number;
  kind: 'FEE' | 'TAX';
  status: BrokerResolutionStatus;
  targetId?: string;
  candidates: {
    id: string;
    line: number;
    isin: string;
    kind: string;
    date: string;
    gross: string;
  }[];
}

export type BrokerFormat = 'DIRECTA';
export interface BrokerImportInput {
  format: BrokerFormat;
  accountId: string;
  csv: string;
  symbols?: Record<string, string>;
  links?: Record<string, string>;
  excluded?: string[];
  useOperationDate: boolean;
  confirmPartial?: boolean;
  digest?: string;
}
export type BrokerDiagnosticCode =
  | 'UNSUPPORTED'
  | 'TAX_UNSUPPORTED'
  | 'COST_ASSOCIATION'
  | 'INVALID_SOURCE'
  | 'INSTRUMENT_CHOICE'
  | 'INSTRUMENT_UNRESOLVED'
  | 'PROVIDER_UNAVAILABLE'
  | 'PROFILE_CONFLICT'
  | 'CHANGED_IMPORT'
  | 'EXISTING_RECORD'
  | 'DATE_POLICY'
  | 'PARTIAL_REQUIRED'
  | 'LIMIT';
export interface BrokerPlannedOperation {
  id: string;
  lines: number[];
  date: string;
  valueDates: string[];
  kind: string;
  isin: string;
  symbol?: string;
  gross: string;
  fee: string;
  tax: string;
  net: string;
  status: 'IMPORTABLE' | 'BLOCKED' | 'UNSUPPORTED' | 'EXCLUDED' | 'DUPLICATE';
  diagnostics: BrokerDiagnosticCode[];
}
export interface BrokerImportPreview {
  format: BrokerFormat;
  digest: string;
  rowsRead: number;
  duplicates: number;
  instruments: BrokerInstrumentResolution[];
  costAssociations: BrokerCostAssociation[];
  operations: BrokerPlannedOperation[];
  errors: BrokerDiagnosticCode[];
  restored?: boolean;
  rows: (BrokerSourceRow & { status: BrokerPlannedOperation['status'] })[];
  reconciliation: {
    currency: string;
    source: string;
    imported: string;
    duplicates: string;
    excluded: string;
    unresolved: string;
  }[];
  summary: {
    recognized: number;
    importable: number;
    blocked: number;
    unsupported: number;
    excluded: number;
    automatic: number;
    confirmed: number;
    needsConfirmation: number;
    unresolvable: number;
  };
}
