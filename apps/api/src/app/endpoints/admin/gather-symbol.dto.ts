import { DATE_RANGE_PATTERN } from '@ghostfolio/api/dtos/date-range-filter.dto';
import type { DateRange } from '@ghostfolio/common/types';

import { IsOptional, Matches } from 'class-validator';

export class GatherSymbolDto {
  @IsOptional()
  @Matches(DATE_RANGE_PATTERN)
  range?: DateRange;
}
