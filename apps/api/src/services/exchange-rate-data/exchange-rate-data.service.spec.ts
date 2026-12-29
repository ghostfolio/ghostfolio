import { parseRequiredDate } from '@ghostfolio/api/helper/date.test-utils';
import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { DataProviderService } from '@ghostfolio/api/services/data-provider/data-provider.service';
import { MarketDataService } from '@ghostfolio/api/services/market-data/market-data.service';
import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import { PropertyService } from '@ghostfolio/api/services/property/property.service';
import { RedisCacheService } from '@ghostfolio/api/services/redis-cache/redis-cache.service';

import { Logger } from '@nestjs/common';
import { DataSource } from '@prisma/client';

import { ExchangeRateDataService } from './exchange-rate-data.service';

describe('ExchangeRateDataService', () => {
  let dataProviderService: DataProviderService;
  let marketDataService: MarketDataService;
  let service: ExchangeRateDataService;

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    dataProviderService = new DataProviderService(
      new ConfigurationService(),
      [],
      {} as MarketDataService,
      {} as PrismaService,
      {} as PropertyService,
      {} as RedisCacheService
    );
    marketDataService = new MarketDataService({} as PrismaService);

    jest
      .spyOn(dataProviderService, 'getDataSourceForExchangeRates')
      .mockReturnValue(DataSource.YAHOO);
    jest.spyOn(marketDataService, 'get').mockResolvedValue(null);
    jest.spyOn(marketDataService, 'getRange').mockResolvedValue([]);

    service = new ExchangeRateDataService(
      dataProviderService,
      marketDataService,
      {} as PrismaService,
      {} as PropertyService
    );
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe('getExchangeRatesByCurrency', () => {
    it('stops at the requested end date even when today is later', async () => {
      jest.useFakeTimers().setSystemTime(parseRequiredDate('2025-06-12'));

      const result = await service.getExchangeRatesByCurrency({
        currencies: ['USD'],
        endDate: parseRequiredDate('2025-06-09'),
        startDate: parseRequiredDate('2025-06-08'),
        targetCurrency: 'USD'
      });

      expect(result).toEqual({
        USDUSD: { '2025-06-08': 1, '2025-06-09': 1 }
      });
    });

    it('returns an empty object without backfilling 1 when no exchange rates exist for a currency pair', async () => {
      jest
        .useFakeTimers()
        .setSystemTime(parseRequiredDate('2025-06-10').getTime());

      const result = await service.getExchangeRatesByCurrency({
        currencies: ['USD'],
        endDate: parseRequiredDate('2025-06-10'),
        startDate: parseRequiredDate('2025-06-08'),
        targetCurrency: 'IDR'
      });

      expect(result).toEqual({ USDIDR: {} });
    });

    it('backfills missing dates using an available rate when at least one date has a rate', async () => {
      jest
        .useFakeTimers()
        .setSystemTime(parseRequiredDate('2025-06-10').getTime());

      jest.spyOn(marketDataService, 'getRange').mockResolvedValueOnce([
        {
          createdAt: parseRequiredDate('2025-06-09'),
          dataSource: DataSource.YAHOO,
          date: new Date('2025-06-09'),
          id: '1',
          isCarriedForward: false,
          marketPrice: 16200,
          state: 'CLOSE',
          symbol: 'USDIDR'
        }
      ]);

      const result = await service.getExchangeRatesByCurrency({
        currencies: ['USD'],
        endDate: parseRequiredDate('2025-06-10'),
        startDate: parseRequiredDate('2025-06-08'),
        targetCurrency: 'IDR'
      });

      expect(result).toEqual({
        USDIDR: {
          '2025-06-08': 16200,
          '2025-06-09': 16200,
          '2025-06-10': 16200
        }
      });
    });
  });

  describe('toCurrency', () => {
    it('returns undefined when no exchange rate is available', () => {
      const result = service.toCurrency(100, 'USD', 'IDR');

      expect(result).toBeUndefined();
    });

    it('returns 0 when the value is 0', () => {
      const result = service.toCurrency(0, 'USD', 'IDR');

      expect(result).toBe(0);
    });

    it('returns the original value when currencies match', () => {
      const result = service.toCurrency(100, 'USD', 'USD');

      expect(result).toBe(100);
    });
  });

  describe('toCurrencyAtDate', () => {
    it('returns undefined for today when no exchange rate is available', async () => {
      const result = await service.toCurrencyAtDate(
        100,
        'USD',
        'IDR',
        new Date()
      );

      expect(result).toBeUndefined();
    });
  });
});
