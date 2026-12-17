import type { UserWithSettings } from '@ghostfolio/common/types';

import { AccessType } from '@prisma/client';

export interface ResolveParams {
  allowOAuthAccess?: boolean;
  impersonationId?: string;
  types?: AccessType[];
  user?: UserWithSettings;
}
