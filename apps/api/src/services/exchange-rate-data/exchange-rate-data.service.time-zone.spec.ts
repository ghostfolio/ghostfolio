/**
 * @jest-environment <rootDir>/jest-environment-tz.js
 * @jest-environment-options {"timeZone": "America/Toronto"}
 */
import { parseRequiredDate } from '@ghostfolio/api/helper/date.test-utils';
import { DataProviderService } from '@ghostfolio/api/services/data-provider/data-provider.service';
import { MarketDataService } from '@ghostfolio/api/services/market-data/market-data.service';
import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import { PropertyService } from '@ghostfolio/api/services/property/property.service';

import { DataSource } from '@prisma/client';

import { ExchangeRateDataService } from './exchange-rate-data.service';

describe('ExchangeRateDataService in a time zone behind UTC', () => {
  const getRange = jest.fn();
  const service = new ExchangeRateDataService(
    {
      getDataSourceForExchangeRates: () => DataSource.YAHOO
    } as DataProviderService,
    { getRange } as unknown as MarketDataService,
    {} as PrismaService,
    {} as PropertyService
  );

  const getRates = () =>
    service.getExchangeRatesByCurrency({
      currencies: ['EUR'],
      endDate: parseRequiredDate('2025-03-10'),
      startDate: parseRequiredDate('2025-03-08'),
      targetCurrency: 'CHF'
    });

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(parseRequiredDate('2025-03-12'));
    getRange.mockReset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('backfills every calendar day over the DST change', async () => {
    getRange.mockResolvedValueOnce([
      { date: new Date('2025-03-08'), marketPrice: 0.9 },
      { date: new Date('2025-03-10'), marketPrice: 0.95 }
    ]);

    expect(await getRates()).toEqual({
      EURCHF: {
        '2025-03-08': 0.9,
        '2025-03-09': 0.95,
        '2025-03-10': 0.95
      }
    });
  });

  it('matches both legs of a cross rate by UTC market date', async () => {
    getRange
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { date: new Date('2025-03-08'), marketPrice: 0.8 },
        { date: new Date('2025-03-10'), marketPrice: 0.8 }
      ])
      .mockResolvedValueOnce([
        { date: new Date('2025-03-08'), marketPrice: 0.9 },
        { date: new Date('2025-03-10'), marketPrice: 1 }
      ]);

    expect(await getRates()).toEqual({
      EURCHF: {
        '2025-03-08': 1.125,
        '2025-03-09': 1.25,
        '2025-03-10': 1.25
      }
    });
    expect(getRange).toHaveBeenCalledTimes(3);

    for (const [{ dateQuery }] of getRange.mock.calls) {
      expect(dateQuery).toEqual({
        gte: new Date('2025-03-08'),
        lt: new Date('2025-03-11')
      });
    }
  });
});
