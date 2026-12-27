import { parseRequiredDate } from '@ghostfolio/api/helper/date.test-utils';
import { AccountBalanceService } from '@ghostfolio/api/services/account-balance/account-balance.service';
import { DataProviderService } from '@ghostfolio/api/services/data-provider/data-provider.service';
import { ExchangeRateDataService } from '@ghostfolio/api/services/exchange-rate-data/exchange-rate-data.service';
import { MarketDataService } from '@ghostfolio/api/services/market-data/market-data.service';
import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import { PropertyService } from '@ghostfolio/api/services/property/property.service';
import { TagService } from '@ghostfolio/api/services/tag/tag.service';
import { AccountWithBalance } from '@ghostfolio/common/types';

import { BadRequestException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AccountBalance } from '@prisma/client';

import { AccountService } from './account.service';

function createAccountBalanceFixture(): AccountBalance {
  return {
    accountId: 'account-1',
    comment: null,
    createdAt: parseRequiredDate('2025-01-01'),
    date: parseRequiredDate('2025-06-10'),
    id: 'balance-1',
    updatedAt: parseRequiredDate('2025-01-01'),
    userId: 'user-1',
    value: 0
  };
}

function createAccountFixture(
  overrides: Partial<AccountWithBalance> = {}
): AccountWithBalance {
  return {
    balance: 1000,
    comment: null,
    createdAt: parseRequiredDate('2025-01-01'),
    currency: 'USD',
    id: 'account-1',
    name: 'Checking',
    platformId: null,
    updatedAt: parseRequiredDate('2025-01-01'),
    userId: 'user-1',
    ...overrides
  };
}

describe('AccountService', () => {
  let accountBalanceService: AccountBalanceService;
  let accountService: AccountService;
  let exchangeRateDataService: ExchangeRateDataService;

  beforeEach(() => {
    exchangeRateDataService = new ExchangeRateDataService(
      {} as DataProviderService,
      {} as MarketDataService,
      {} as PrismaService,
      {} as PropertyService
    );
    accountBalanceService = new AccountBalanceService(
      {} as EventEmitter2,
      exchangeRateDataService,
      {} as PrismaService
    );
    accountService = new AccountService(
      accountBalanceService,
      {} as EventEmitter2,
      exchangeRateDataService,
      {} as PrismaService,
      {} as TagService
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('getCashDetails', () => {
    it('excludes accounts whose currency cannot be converted to base currency', async () => {
      jest.spyOn(accountService, 'accounts').mockResolvedValue([
        createAccountFixture({
          balance: 500,
          currency: 'IDR',
          id: 'account-idr'
        }),
        createAccountFixture({
          balance: 100,
          currency: 'USD',
          id: 'account-usd'
        })
      ]);
      jest
        .spyOn(exchangeRateDataService, 'toCurrency')
        .mockImplementation((value, fromCurrency, toCurrency) => {
          return fromCurrency === toCurrency ? value : undefined;
        });

      const result = await accountService.getCashDetails({
        currency: 'IDR',
        userId: 'user-1'
      });

      expect(result.balanceInBaseCurrency).toBe(500);
      expect(result.hasErrors).toBe(true);
    });
  });

  describe('updateAccountBalance', () => {
    it('throws BadRequestException without updating the balance when no exchange rate is available', async () => {
      jest
        .spyOn(accountService, 'account')
        .mockResolvedValue(
          createAccountFixture({ currency: 'IDR', id: 'account-idr' })
        );
      jest
        .spyOn(exchangeRateDataService, 'toCurrencyAtDate')
        .mockResolvedValue(undefined);
      const createOrUpdateSpy = jest
        .spyOn(accountBalanceService, 'createOrUpdateAccountBalance')
        .mockResolvedValue(createAccountBalanceFixture());

      await expect(
        accountService.updateAccountBalance({
          accountId: 'account-idr',
          amount: 100,
          currency: 'USD',
          date: parseRequiredDate('2025-06-10'),
          userId: 'user-1'
        })
      ).rejects.toThrow(BadRequestException);

      expect(createOrUpdateSpy).not.toHaveBeenCalled();
    });
  });

  describe('transferBalance', () => {
    it('aborts before debiting the source account when no exchange rate is available for the destination account', async () => {
      const accountFrom = createAccountFixture({
        balance: 500,
        currency: 'USD',
        id: 'account-from'
      });
      const accountTo = createAccountFixture({
        balance: 100000,
        currency: 'IDR',
        id: 'account-to'
      });

      jest
        .spyOn(accountService, 'account')
        .mockImplementation(({ id_userId }) => {
          return Promise.resolve(
            id_userId?.id === accountFrom.id ? accountFrom : accountTo
          );
        });
      jest
        .spyOn(exchangeRateDataService, 'toCurrencyAtDate')
        .mockImplementation((value, fromCurrency, toCurrency) => {
          return Promise.resolve(
            fromCurrency === toCurrency ? value : undefined
          );
        });
      const createOrUpdateSpy = jest
        .spyOn(accountBalanceService, 'createOrUpdateAccountBalance')
        .mockResolvedValue(createAccountBalanceFixture());

      await expect(
        accountService.transferBalance({
          accountIdFrom: accountFrom.id,
          accountIdTo: accountTo.id,
          balance: 100,
          currency: 'USD',
          date: parseRequiredDate('2025-06-10'),
          userId: 'user-1'
        })
      ).rejects.toThrow(BadRequestException);

      expect(createOrUpdateSpy).not.toHaveBeenCalled();
    });

    it('debits the source account and credits the destination account in the destination currency', async () => {
      const accountFrom = createAccountFixture({
        balance: 500,
        currency: 'USD',
        id: 'account-from'
      });
      const accountTo = createAccountFixture({
        balance: 100000,
        currency: 'IDR',
        id: 'account-to'
      });
      const date = parseRequiredDate('2025-06-10');

      jest
        .spyOn(accountService, 'account')
        .mockImplementation(({ id_userId }) => {
          return Promise.resolve(
            id_userId?.id === accountFrom.id ? accountFrom : accountTo
          );
        });
      jest
        .spyOn(exchangeRateDataService, 'toCurrencyAtDate')
        .mockImplementation((value, fromCurrency, toCurrency) => {
          if (fromCurrency === toCurrency) {
            return Promise.resolve(value);
          }

          return Promise.resolve(value * 16000);
        });
      const createOrUpdateSpy = jest
        .spyOn(accountBalanceService, 'createOrUpdateAccountBalance')
        .mockResolvedValue(createAccountBalanceFixture());

      await accountService.transferBalance({
        date,
        accountIdFrom: accountFrom.id,
        accountIdTo: accountTo.id,
        balance: 100,
        currency: 'USD',
        userId: 'user-1'
      });

      expect(createOrUpdateSpy).toHaveBeenNthCalledWith(1, {
        accountId: accountFrom.id,
        balance: 400,
        date: date.toISOString(),
        userId: 'user-1'
      });
      expect(createOrUpdateSpy).toHaveBeenNthCalledWith(2, {
        accountId: accountTo.id,
        balance: 1700000,
        date: date.toISOString(),
        userId: 'user-1'
      });
    });
  });
});
