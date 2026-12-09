import { parseDate } from '@ghostfolio/common/helper';

export function parseRequiredDate(dateString: string): Date {
  const date = parseDate(dateString);

  if (!date) {
    throw new Error(`Invalid date "${dateString}"`);
  }

  return date;
}
