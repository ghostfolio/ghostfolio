/**
 * @jest-environment <rootDir>/jest-environment-tz.js
 * @jest-environment-options {"timeZone": "Asia/Tokyo"}
 */
import { parseRequiredDate } from '@ghostfolio/api/helper/date.test-utils';
import { DataProviderService } from '@ghostfolio/api/services/data-provider/data-provider.service';
import { MarketDataService } from '@ghostfolio/api/services/market-data/market-data.service';
import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import { PropertyService } from '@ghostfolio/api/services/property/property.service';

import { DataSource } from '@prisma/client';

import { ExchangeRateDataService } from './exchange-rate-data.service';

describe('ExchangeRateDataService in a time zone ahead of UTC', () => {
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

  it('includes the endDate UTC-midnight boundary row and fills weekend gaps', async () => {
    const rows = [
      { date: new Date('2026-11-05T00:00:00.000Z'), marketPrice: 150 },
      { date: new Date('2026-11-06T00:00:00.000Z'), marketPrice: 151 },
      { date: new Date('2026-11-09T00:00:00.000Z'), marketPrice: 153 }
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
      endDate: parseRequiredDate('2026-11-09'),
      startDate: parseRequiredDate('2026-11-05'),
      targetCurrency: 'JPY'
    });

    expect(result).toEqual({
      USDJPY: {
        '2026-11-05': 150,
        '2026-11-06': 151,
        '2026-11-07': 153,
        '2026-11-08': 153,
        '2026-11-09': 153
      }
    });
  });
});
