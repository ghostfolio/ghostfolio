import type { Account } from '@ghostfolio/prisma/browser';

export interface CreateDeleteOrUpdateAccountResponse extends Pick<
  Account,
  | 'comment'
  | 'createdAt'
  | 'currency'
  | 'id'
  | 'name'
  | 'platformId'
  | 'updatedAt'
  | 'userId'
> {}
