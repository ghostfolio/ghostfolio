import { Scope, scopes } from '@ghostfolio/common/scopes';
import { IsInTheFutureConstraint } from '@ghostfolio/common/validator-constraints/is-in-the-future';

import {
  IsArray,
  IsBoolean,
  IsIn,
  IsISO8601,
  Validate,
  ValidateIf
} from 'class-validator';

import { OAuthAuthorizePreviewDto } from './oauth-authorize-preview.dto';

export class OAuthAuthorizeConsentDto extends OAuthAuthorizePreviewDto {
  @IsBoolean()
  approved: boolean;

  @IsISO8601()
  @Validate(IsInTheFutureConstraint)
  @ValidateIf((dto: OAuthAuthorizeConsentDto) => dto.approved === true)
  expiresAt?: string;

  @IsArray()
  @IsIn(Object.values(scopes), { each: true })
  @ValidateIf((dto: OAuthAuthorizeConsentDto) => dto.approved === true)
  scopes?: Scope[];
}
