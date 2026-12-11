import { BrokerImportInput } from '@ghostfolio/common/interfaces/broker-import.interface';

import {
  IsArray,
  IsBoolean,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  ArrayMaxSize
} from 'class-validator';

export class BrokerImportDto implements BrokerImportInput {
  @IsIn(['DIRECTA']) format: 'DIRECTA';
  @IsString() @MaxLength(128) accountId: string;
  @IsString() @MaxLength(2000000) csv: string;
  @IsObject() @IsOptional() symbols?: Record<string, string>;
  @IsObject() @IsOptional() links?: Record<string, string>;
  @IsArray()
  @IsString({ each: true })
  @MaxLength(128, { each: true })
  @ArrayMaxSize(5000)
  @IsOptional()
  excluded?: string[];
  @IsBoolean() useOperationDate: boolean;
  @IsBoolean() @IsOptional() confirmPartial?: boolean;
  @IsString() @MaxLength(64) @IsOptional() digest?: string;
}
