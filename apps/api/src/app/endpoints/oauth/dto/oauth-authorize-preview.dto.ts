import { MAX_CLIENT_ID_LENGTH } from '@ghostfolio/api/helper/mcp-oauth.helper';

import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

const MAX_CODE_CHALLENGE_LENGTH = 256;
const MAX_PARAM_LENGTH = 2048;
const MAX_SHORT_PARAM_LENGTH = 64;

export class OAuthAuthorizePreviewDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(MAX_CLIENT_ID_LENGTH)
  client_id: string;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_CODE_CHALLENGE_LENGTH)
  code_challenge?: string;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_SHORT_PARAM_LENGTH)
  code_challenge_method?: string;

  @IsNotEmpty()
  @IsString()
  @MaxLength(MAX_PARAM_LENGTH)
  redirect_uri: string;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_PARAM_LENGTH)
  resource?: string;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_SHORT_PARAM_LENGTH)
  response_type?: string;

  /**
   * Accepted per OAuth 2.1 but intentionally ignored so the user always selects
   * the Ghostfolio permission level on the consent screen.
   */
  @IsOptional()
  @IsString()
  @MaxLength(MAX_PARAM_LENGTH)
  scope?: string;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_PARAM_LENGTH)
  state?: string;
}
