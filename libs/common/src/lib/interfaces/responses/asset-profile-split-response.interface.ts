import type { AssetProfileSplit } from '@ghostfolio/prisma/browser';

export interface AssetProfileSplitResponse extends Pick<
  AssetProfileSplit,
  | 'createdAt'
  | 'date'
  | 'denominator'
  | 'id'
  | 'numerator'
  | 'symbolProfileId'
  | 'updatedAt'
> {}
