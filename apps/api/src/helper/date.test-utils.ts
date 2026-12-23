import { parseDate } from '@ghostfolio/common/helper';

import { isValid } from 'date-fns';

export function parseRequiredDate(dateString: string): Date {
  const date = parseDate(dateString);

  if (!date || !isValid(date)) {
    throw new Error(`Invalid date "${dateString}"`);
  }

  return date;
}
