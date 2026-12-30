import { DATE_FORMAT } from '@ghostfolio/common/helper';

import { ConsoleLogger } from '@nestjs/common';
import { format } from 'date-fns';

export class ConsoleLoggerService extends ConsoleLogger {
  protected override getTimestamp() {
    return format(new Date(), `${DATE_FORMAT} HH:mm:ss`);
  }
}
