import { IsOptional, IsString } from 'class-validator';

export class OAuthTokenDto {
  @IsOptional()
  @IsString()
  public client_id?: string;

  @IsOptional()
  @IsString()
  public code?: string;

  @IsOptional()
  @IsString()
  public code_verifier?: string;

  @IsOptional()
  @IsString()
  public grant_type?: string;

  @IsOptional()
  @IsString()
  public redirect_uri?: string;

  @IsOptional()
  @IsString()
  public refresh_token?: string;

  @IsOptional()
  @IsString()
  public resource?: string;

  @IsOptional()
  @IsString()
  public scope?: string;
}
