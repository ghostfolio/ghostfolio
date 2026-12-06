import type { Prisma } from '@ghostfolio/prisma/browser';

import { Type } from 'class-transformer';
import { IsArray, IsObject, IsOptional, ValidateNested } from 'class-validator';

import { HoldingDto } from './holding.dto';

export class UpdateAssetProfileDataDto {
  @IsArray()
  @IsOptional()
  countries?: Prisma.InputJsonArray;

  @IsArray()
  @IsObject({ each: true })
  @IsOptional()
  @Type(() => HoldingDto)
  @ValidateNested({ each: true })
  holdings?: Prisma.InputJsonArray;

  @IsArray()
  @IsOptional()
  sectors?: Prisma.InputJsonArray;
}
