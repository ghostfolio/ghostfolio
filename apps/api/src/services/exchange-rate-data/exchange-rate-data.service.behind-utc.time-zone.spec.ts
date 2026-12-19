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
  let exchangeRateDataService: ExchangeRateDataService;
  let getRange: jest.Mock;

  beforeEach(() => {
    getRange = jest.fn();

    exchangeRateDataService = new ExchangeRateDataService(
      {
        getDataSourceForExchangeRates: jest
          .fn()
          .mockReturnValue(DataSource.YAHOO)
      } as unknown as DataProviderService,
      {
        getRange
      } as unknown as MarketDataService,
      {} as PrismaService,
      {} as PropertyService
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('preserves UTC market data dates and fills every missing day without skipping', async () => {
    const rows = [
      { date: new Date('2026-11-05T00:00:00.000Z'), marketPrice: 1.37 },
      { date: new Date('2026-11-06T00:00:00.000Z'), marketPrice: 1.4 },
      { date: new Date('2026-11-09T00:00:00.000Z'), marketPrice: 1.42 }
    ];

    getRange.mockImplementation(({ dateQuery }) =>
      Promise.resolve(
        rows.filter(
          ({ date }) =>
            (!dateQuery.gte || date >= dateQuery.gte) &&
            (!dateQuery.lt || date < dateQuery.lt)
        )
      )
    );

    const result = await exchangeRateDataService.getExchangeRatesByCurrency({
      currencies: ['USD'],
      endDate: new Date('2026-11-10T03:46:00.000Z'), // 2026-11-09 22:46 EST
      startDate: parseRequiredDate('2026-11-05'),
      targetCurrency: 'CAD'
    });

    expect(result).toEqual({
      USDCAD: {
        '2026-11-05': 1.37,
        '2026-11-06': 1.4,
        '2026-11-07': 1.42,
        '2026-11-08': 1.42,
        '2026-11-09': 1.42
      }
    });
  });

  it('calculates indirect cross-currency exchange rates accurately', async () => {
    const dbBySymbol: Record<string, { date: Date; marketPrice: number }[]> = {
      EURCHF: [],
      USDEUR: [
        { date: new Date('2026-11-06T00:00:00.000Z'), marketPrice: 0.9 },
        { date: new Date('2026-11-09T00:00:00.000Z'), marketPrice: 0.9 }
      ],
      USDCHF: [
        { date: new Date('2026-11-06T00:00:00.000Z'), marketPrice: 0.81 },
        { date: new Date('2026-11-09T00:00:00.000Z'), marketPrice: 0.81 }
      ]
    };

    getRange.mockImplementation(({ assetProfileIdentifiers, dateQuery }) => {
      const symbol = assetProfileIdentifiers[0].symbol;
      return Promise.resolve(
        (dbBySymbol[symbol] ?? []).filter(
          ({ date }) =>
            (!dateQuery.gte || date >= dateQuery.gte) &&
            (!dateQuery.lt || date < dateQuery.lt)
        )
      );
    });

    const result = await exchangeRateDataService.getExchangeRatesByCurrency({
      currencies: ['EUR'],
      endDate: parseRequiredDate('2026-11-09'),
      startDate: parseRequiredDate('2026-11-06'),
      targetCurrency: 'CHF'
    });

    expect(result.EURCHF['2026-11-06']).toBeCloseTo(0.9, 10);
    expect(result.EURCHF['2026-11-07']).toBeCloseTo(0.9, 10);
    expect(result.EURCHF['2026-11-08']).toBeCloseTo(0.9, 10);
    expect(result.EURCHF['2026-11-09']).toBeCloseTo(0.9, 10);
  });

  it('forwards explicit endDate without fetching rates after endDate', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-20T15:00:00.000Z'));

    const rows = [
      { date: new Date('2026-11-05T00:00:00.000Z'), marketPrice: 1.37 },
      { date: new Date('2026-11-06T00:00:00.000Z'), marketPrice: 1.4 },
      { date: new Date('2026-11-19T00:00:00.000Z'), marketPrice: 1.99 }
    ];

    getRange.mockImplementation(({ dateQuery }) =>
      Promise.resolve(
        rows.filter(
          ({ date }) =>
            (!dateQuery.gte || date >= dateQuery.gte) &&
            (!dateQuery.lt || date < dateQuery.lt)
        )
      )
    );

    const result = await exchangeRateDataService.getExchangeRatesByCurrency({
      currencies: ['USD'],
      endDate: parseRequiredDate('2026-11-06'),
      startDate: parseRequiredDate('2026-11-05'),
      targetCurrency: 'CAD'
    });

    expect(result).toEqual({
      USDCAD: {
        '2026-11-05': 1.37,
        '2026-11-06': 1.4
      }
    });
  });

  it('keeps the exclusive upper UTC-midnight bound exact across a DST fall-back day', async () => {
    const rows = [
      { date: new Date('2026-10-31T00:00:00.000Z'), marketPrice: 1.38 },
      { date: new Date('2026-11-01T00:00:00.000Z'), marketPrice: 1.39 },
      { date: new Date('2026-11-02T00:00:00.000Z'), marketPrice: 1.41 }
    ];

    getRange.mockImplementation(({ dateQuery }) =>
      Promise.resolve(
        rows.filter(
          ({ date }) =>
            (!dateQuery.gte || date >= dateQuery.gte) &&
            (!dateQuery.lt || date < dateQuery.lt)
        )
      )
    );

    const result = await exchangeRateDataService.getExchangeRatesByCurrency({
      currencies: ['USD'],
      endDate: parseRequiredDate('2026-11-01'),
      startDate: parseRequiredDate('2026-10-31'),
      targetCurrency: 'CAD'
    });

    expect(result).toEqual({
      USDCAD: {
        '2026-10-31': 1.38,
        '2026-11-01': 1.39
      }
    });
  });
});
