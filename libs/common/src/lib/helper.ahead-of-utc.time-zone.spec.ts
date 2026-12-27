/**
 * @jest-environment <rootDir>/../../apps/api/jest-environment-tz.js
 * @jest-environment-options {"timeZone": "Pacific/Auckland"}
 */
import {
  DATE_FORMAT,
  getLocalDateFromUtcDate
} from '@ghostfolio/common/helper';

import { format } from 'date-fns';

describe('Helper in a time zone ahead of UTC', () => {
  describe('Get local date from UTC date', () => {
    it.each([
      ['in summer time', '2026-01-01', '2025-12-31T11:00:00.000Z'],
      ['at the end of summer time', '2026-04-05', '2026-04-04T11:00:00.000Z'],
      ['in standard time', '2026-07-01', '2026-06-30T12:00:00.000Z'],
      ['at the start of summer time', '2026-09-27', '2026-09-26T12:00:00.000Z']
    ])('Preserve the calendar date %s', (_, dateString, localMidnight) => {
      const localDate = getLocalDateFromUtcDate(
        new Date(`${dateString}T00:00:00.000Z`)
      );

      expect(format(localDate, DATE_FORMAT)).toEqual(dateString);
      expect(localDate).toEqual(new Date(localMidnight));
    });
  });
});
