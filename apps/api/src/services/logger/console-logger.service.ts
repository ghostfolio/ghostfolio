import { ConsoleLogger } from '@nestjs/common';

export class ConsoleLoggerService extends ConsoleLogger {
  private static readonly DATE_TIME_FORMAT = new Intl.DateTimeFormat(
    undefined,
    {
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      month: '2-digit',
      second: '2-digit',
      year: 'numeric'
    }
  );

  protected override getTimestamp() {
    return ConsoleLoggerService.DATE_TIME_FORMAT.format(Date.now());
  }
}
