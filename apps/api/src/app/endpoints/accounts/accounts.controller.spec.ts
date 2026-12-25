import { parseRequiredDate } from '@ghostfolio/api/helper/date.test-utils';
import { AccountBalanceService } from '@ghostfolio/api/services/account-balance/account-balance.service';
import { AccountService } from '@ghostfolio/api/services/account/account.service';
import { ApiService } from '@ghostfolio/api/services/api/api.service';
import { ExchangeRateDataService } from '@ghostfolio/api/services/exchange-rate-data/exchange-rate-data.service';
import { PortfolioService } from '@ghostfolio/api/services/portfolio/portfolio.service';
import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import { TagService } from '@ghostfolio/api/services/tag/tag.service';
import {
  AccountWithBalance,
  ImpersonationContext
} from '@ghostfolio/common/types';

import { BadRequestException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';

import { AccountsController } from './accounts.controller';

function createAccountWithBalance(
  overrides: Partial<AccountWithBalance> = {}
): AccountWithBalance {
  return {
    balance: 500,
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

describe('AccountsController', () => {
  let accountService: AccountService;
  let controller: AccountsController;

  beforeEach(() => {
    accountService = new AccountService(
      {} as AccountBalanceService,
      {} as EventEmitter2,
      {} as ExchangeRateDataService,
      {} as PrismaService,
      {} as TagService
    );
    controller = new AccountsController(
      {} as AccountBalanceService,
      accountService,
      {} as ApiService,
      {} as PortfolioService
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('transferAccountBalance', () => {
    it('delegates transfer validation and execution to accountService.transferBalance', async () => {
      const accountFrom = createAccountWithBalance({
        balance: 500,
        currency: 'USD',
        id: 'account-from'
      });
      const accountTo = createAccountWithBalance({
        balance: 100000,
        currency: 'IDR',
        id: 'account-to'
      });

      jest
        .spyOn(accountService, 'getAccounts')
        .mockResolvedValue([accountFrom, accountTo]);
      const transferSpy = jest
        .spyOn(accountService, 'transferBalance')
        .mockRejectedValue(
          new BadRequestException('No exchange rate has been found for USDIDR')
        );

      const impersonation: ImpersonationContext = {
        isActive: false,
        scopes: [],
        userId: 'user-1',
        userSettings: { baseCurrency: 'USD' }
      };

      await expect(
        controller.transferAccountBalance(
          {
            accountIdFrom: accountFrom.id,
            accountIdTo: accountTo.id,
            balance: 100
          },
          impersonation
        )
      ).rejects.toThrow(BadRequestException);

      expect(transferSpy).toHaveBeenCalledWith({
        accountIdFrom: accountFrom.id,
        accountIdTo: accountTo.id,
        balance: 100,
        currency: 'USD',
        userId: 'user-1'
      });
    });
  });
});
