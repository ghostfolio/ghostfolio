import { Type } from 'class-transformer';
import { IsObject, ValidateNested } from 'class-validator';

import { ScraperConfigurationDto } from './scraper-configuration.dto';

export class TestMarketDataDto {
  @IsObject()
  @Type(() => ScraperConfigurationDto)
  @ValidateNested()
  scraperConfiguration: ScraperConfigurationDto;
}
