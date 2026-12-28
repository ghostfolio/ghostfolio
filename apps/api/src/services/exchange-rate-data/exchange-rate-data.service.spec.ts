import { parseRequiredDate } from '@ghostfolio/api/helper/date.test-utils';
import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { DataProviderService } from '@ghostfolio/api/services/data-provider/data-provider.service';
import { MarketDataService } from '@ghostfolio/api/services/market-data/market-data.service';
import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import { PropertyService } from '@ghostfolio/api/services/property/property.service';
import { RedisCacheService } from '@ghostfolio/api/services/redis-cache/redis-cache.service';
import { getAssetProfileIdentifier } from '@ghostfolio/common/helper';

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

  describe('loadCurrencies', () => {
    it('recovers after the initial currency preparation fails', async () => {
      const findAccounts = jest
        .fn()
        .mockRejectedValueOnce(new Error('Database temporarily unavailable'))
        .mockResolvedValue([{ currency: 'EUR' }]);

      service = new ExchangeRateDataService(
        dataProviderService,
        marketDataService,
        {
          account: { findMany: findAccounts },
          symbolProfile: {
            findMany: jest.fn().mockResolvedValue([])
          }
        } as unknown as PrismaService,
        {
          getByKey: jest.fn().mockResolvedValue([])
        } as unknown as PropertyService
      );

      jest.spyOn(dataProviderService, 'getHistorical').mockResolvedValue({});

      jest
        .spyOn(dataProviderService, 'getQuotes')
        .mockImplementation(async ({ items }) => {
          return Object.fromEntries(
            items
              .filter(({ symbol }) => symbol === 'USDEUR')
              .map(({ dataSource, symbol }) => [
                getAssetProfileIdentifier({ dataSource, symbol }),
                { marketPrice: 0.8 }
              ])
          ) as Awaited<ReturnType<DataProviderService['getQuotes']>>;
        });

      await expect(service.initialize()).rejects.toThrow(
        'Database temporarily unavailable'
      );

      expect(service.getCurrencyPairs()).toEqual([]);
      expect(service.toCurrency(100, 'USD', 'EUR')).toBeUndefined();

      await service.loadCurrencies();

      expect(service.toCurrency(100, 'USD', 'EUR')).toBe(80);
      expect(findAccounts).toHaveBeenCalledTimes(2);
    });
  });

  describe('currency preparation lifecycle', () => {
    let findAccounts: jest.Mock;

    beforeEach(() => {
      findAccounts = jest.fn().mockResolvedValue([{ currency: 'EUR' }]);

      service = new ExchangeRateDataService(
        dataProviderService,
        marketDataService,
        {
          account: { findMany: findAccounts },
          symbolProfile: {
            findMany: jest.fn().mockResolvedValue([])
          }
        } as unknown as PrismaService,
        {
          getByKey: jest.fn().mockResolvedValue([])
        } as unknown as PropertyService
      );

      jest.spyOn(dataProviderService, 'getHistorical').mockResolvedValue({});

      jest.spyOn(dataProviderService, 'getQuotes').mockResolvedValue({});
    });

    it('does not prepare currencies again during a normal refresh', async () => {
      await service.initialize();
      await service.loadCurrencies();
      await service.loadCurrencies();

      expect(findAccounts).toHaveBeenCalledTimes(1);
      expect(service.getCurrencyPairs()).toContainEqual({
        dataSource: DataSource.YAHOO,
        symbol: 'USDEUR'
      });
    });

    it('retries currency preparation after repeated failures', async () => {
      findAccounts
        .mockRejectedValueOnce(new Error('First failure'))
        .mockRejectedValueOnce(new Error('Second failure'));

      await expect(service.initialize()).rejects.toThrow('First failure');
      await expect(service.loadCurrencies()).rejects.toThrow('Second failure');

      await service.loadCurrencies();

      expect(findAccounts).toHaveBeenCalledTimes(3);
      expect(service.getCurrencyPairs()).toContainEqual({
        dataSource: DataSource.YAHOO,
        symbol: 'USDEUR'
      });
    });

    it('shares pending currency preparation with concurrent refreshes', async () => {
      let resolveAccounts!: (accounts: { currency: string }[]) => void;

      findAccounts.mockReturnValueOnce(
        new Promise<{ currency: string }[]>((resolve) => {
          resolveAccounts = resolve;
        })
      );

      const initialization = service.initialize();
      const firstRefresh = service.loadCurrencies();
      const secondRefresh = service.loadCurrencies();

      expect(findAccounts).toHaveBeenCalledTimes(1);
      expect(dataProviderService.getQuotes).not.toHaveBeenCalled();

      resolveAccounts([{ currency: 'EUR' }]);

      await Promise.all([initialization, firstRefresh, secondRefresh]);

      expect(findAccounts).toHaveBeenCalledTimes(1);
      expect(service.getCurrencyPairs()).toContainEqual({
        dataSource: DataSource.YAHOO,
        symbol: 'USDEUR'
      });
    });

    it('prepares currencies again when explicitly initialized', async () => {
      await service.initialize();

      findAccounts.mockResolvedValue([{ currency: 'CAD' }]);

      await service.initialize();

      expect(findAccounts).toHaveBeenCalledTimes(2);
      expect(service.getCurrencyPairs()).toContainEqual({
        dataSource: DataSource.YAHOO,
        symbol: 'USDCAD'
      });
      expect(service.getCurrencyPairs()).not.toContainEqual({
        dataSource: DataSource.YAHOO,
        symbol: 'USDEUR'
      });
    });

    it('retries loading rates without preparing currencies again', async () => {
      jest
        .spyOn(dataProviderService, 'getQuotes')
        .mockRejectedValueOnce(new Error('Quotes temporarily unavailable'));

      await expect(service.initialize()).rejects.toThrow(
        'Quotes temporarily unavailable'
      );

      await service.loadCurrencies();

      expect(findAccounts).toHaveBeenCalledTimes(1);
      expect(dataProviderService.getQuotes).toHaveBeenCalledTimes(2);
    });
  });

  describe('getExchangeRatesByCurrency', () => {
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
          date: parseRequiredDate('2025-06-09'),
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
