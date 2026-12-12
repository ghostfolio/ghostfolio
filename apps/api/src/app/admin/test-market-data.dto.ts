import { ScraperConfigurationDto } from '@ghostfolio/common/dtos';

import { Type } from 'class-transformer';
import { IsObject, ValidateNested } from 'class-validator';

export class TestMarketDataDto {
  @IsObject()
  @Type(() => ScraperConfigurationDto)
  @ValidateNested()
  scraperConfiguration: ScraperConfigurationDto;
}
