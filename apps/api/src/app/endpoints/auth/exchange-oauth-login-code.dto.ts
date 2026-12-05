import { IsJWT } from 'class-validator';

export class ExchangeOAuthLoginCodeDto {
  @IsJWT()
  code: string;
}
