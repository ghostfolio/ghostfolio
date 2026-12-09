import type { AssertionCredentialJSON } from '@ghostfolio/common/interfaces';

import { IsObject, IsUUID } from 'class-validator';

export class VerifyAuthenticationDto {
  @IsObject()
  credential: AssertionCredentialJSON;

  @IsUUID()
  deviceId: string;
}
