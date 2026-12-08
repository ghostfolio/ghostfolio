import type { ImpersonationContext } from '@ghostfolio/common/types';

export type ResolveResult =
  | (ImpersonationContext & { isActive: true })
  | (Omit<ImpersonationContext, 'isActive' | 'userId'> & {
      isActive: false;
      userId?: string;
    });
