import { parseRequiredDate } from '@ghostfolio/api/helper/date.test-utils';
import { DataProviderService } from '@ghostfolio/api/services/data-provider/data-provider.service';
import { ExchangeRateDataService } from '@ghostfolio/api/services/exchange-rate-data/exchange-rate-data.service';
import { MarketDataService } from '@ghostfolio/api/services/market-data/market-data.service';
import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import { PropertyService } from '@ghostfolio/api/services/property/property.service';

import { EventEmitter2 } from '@nestjs/event-emitter';

import { AccountBalanceService } from './account-balance.service';

describe('AccountBalanceService', () => {
  let accountBalanceService: AccountBalanceService;
  let exchangeRateDataService: ExchangeRateDataService;
  let findMany: jest.Mock;

  beforeEach(() => {
    findMany = jest.fn().mockResolvedValue([]);

    exchangeRateDataService = new ExchangeRateDataService(
      {} as DataProviderService,
      {} as MarketDataService,
      {} as PrismaService,
      {} as PropertyService
    );
    accountBalanceService = new AccountBalanceService(
      {} as EventEmitter2,
      exchangeRateDataService,
      {
        accountBalance: {
          findMany
        }
      } as unknown as PrismaService
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('getAccountBalances', () => {
    it('leaves valueInBaseCurrency undefined when no exchange rate is available', async () => {
      findMany.mockResolvedValue([
        {
          account: { currency: 'USD', id: 'account-usd' },
          comment: null,
          date: parseRequiredDate('2025-06-08'),
          id: 'balance-1',
          value: 100
        }
      ]);
      jest
        .spyOn(exchangeRateDataService, 'toCurrency')
        .mockReturnValue(undefined);

      const result = await accountBalanceService.getAccountBalances({
        userCurrency: 'IDR',
        userId: 'user-1'
      });

      expect(result.balances).toEqual([
        expect.objectContaining({
          accountId: 'account-usd',
          value: 100,
          valueInBaseCurrency: undefined
        })
      ]);
    });
  });

  describe('getAccountBalanceItems', () => {
    it('skips balances whose valueInBaseCurrency is undefined', async () => {
      findMany.mockResolvedValue([
        {
          account: { currency: 'IDR', id: 'account-idr' },
          comment: null,
          date: parseRequiredDate('2025-06-08'),
          id: 'balance-idr',
          value: 500
        },
        {
          account: { currency: 'USD', id: 'account-usd' },
          comment: null,
          date: parseRequiredDate('2025-06-08'),
          id: 'balance-usd',
          value: 100
        }
      ]);
      jest
        .spyOn(exchangeRateDataService, 'toCurrency')
        .mockImplementation((value, fromCurrency, toCurrency) => {
          return fromCurrency === toCurrency ? value : undefined;
        });

      const items = await accountBalanceService.getAccountBalanceItems({
        userCurrency: 'IDR',
        userId: 'user-1'
      });

      expect(items).toEqual([{ date: '2025-06-08', value: 500 }]);
    });
  });
});
