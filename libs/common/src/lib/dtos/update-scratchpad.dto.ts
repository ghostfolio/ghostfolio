import { SCRATCHPAD_MAXIMUM_LENGTH } from '@ghostfolio/common/config';

import { IsString, MaxLength } from 'class-validator';

export class UpdateScratchpadDto {
  @IsString()
  @MaxLength(SCRATCHPAD_MAXIMUM_LENGTH)
  content: string;
}
