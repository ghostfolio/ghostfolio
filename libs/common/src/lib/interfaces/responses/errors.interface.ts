import { AssetProfileIdentifier } from '@ghostfolio/common/interfaces';

export type ResponseErrorReason = 'MISSING_EXCHANGE_RATE';

export interface ResponseErrorItem extends AssetProfileIdentifier {
  currency?: string;
  reason?: ResponseErrorReason;
}

export interface ResponseError {
  errors?: ResponseErrorItem[];
  hasErrors: boolean;
}
