import { WHERE_ACTIVITY_NOT_DRAFT } from '@ghostfolio/api/helper/activity.helper';
import { parseRequiredDate } from '@ghostfolio/api/helper/date.test-utils';
import { AccountBalanceService } from '@ghostfolio/api/services/account-balance/account-balance.service';
import { AccountService } from '@ghostfolio/api/services/account/account.service';
import { AssetProfileSplitService } from '@ghostfolio/api/services/asset-profile-split/asset-profile-split.service';
import { BenchmarkService } from '@ghostfolio/api/services/benchmark/benchmark.service';
import { DataProviderService } from '@ghostfolio/api/services/data-provider/data-provider.service';
import { ExchangeRateDataService } from '@ghostfolio/api/services/exchange-rate-data/exchange-rate-data.service';
import { MarketDataService } from '@ghostfolio/api/services/market-data/market-data.service';
import {
  activityDummyData,
  assetProfileDummyData
} from '@ghostfolio/api/services/portfolio/calculator/portfolio-calculator-test-utils';
import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import { PropertyService } from '@ghostfolio/api/services/property/property.service';
import { DataGatheringService } from '@ghostfolio/api/services/queues/data-gathering/data-gathering.service';
import { SymbolProfileService } from '@ghostfolio/api/services/symbol-profile/symbol-profile.service';
import { TagService } from '@ghostfolio/api/services/tag/tag.service';
import { getIntervalFromDateRange } from '@ghostfolio/common/calculation-helper';
import {
  GATHER_ASSET_PROFILE_COOLDOWN_IN_MS,
  GATHER_ASSET_PROFILE_PROCESS_JOB_NAME,
  INVESTMENT_ACTIVITY_TYPES,
  NON_INVESTMENT_ACTIVITY_TYPES
} from '@ghostfolio/common/config';
import { parseDate } from '@ghostfolio/common/helper';
import { Activity, Filter } from '@ghostfolio/common/interfaces';
import { DateRange } from '@ghostfolio/common/types';

import { BadRequestException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  AssetClass,
  AssetProfileSplit,
  AssetSubClass,
  DataSource,
  Prisma,
  Type as ActivityType
} from '@prisma/client';
import { Big } from 'big.js';
import { isUUID } from 'class-validator';
import { endOfDay } from 'date-fns';

import { ActivitiesService } from './activities.service';

describe('ActivitiesService', () => {
  let activitiesService: ActivitiesService;
  let getSplitsByUserId: jest.Mock;
  let accountService: { getCashDetails: jest.Mock };

  beforeEach(() => {
    getSplitsByUserId = jest.fn().mockResolvedValue([]);
    accountService = { getCashDetails: jest.fn() };

    activitiesService = createActivitiesService({
      accountService: accountService as unknown as AccountService,
      assetProfileSplitService: {
        getSplitsByUserId
      } as unknown as AssetProfileSplitService
    });
  });

  describe('createActivity', () => {
    it('creates a custom asset profile with a UUID if no asset profile exists for a symbol with the prefix', async () => {
      const assetProfile = await getCreatedAssetProfile({ symbol: 'GF_COPX' });

      expect(isUUID(assetProfile.symbol)).toBe(true);
      expect(assetProfile.name).toBe('GF_COPX');
    });

    it('connects to the existing asset profile of a symbol with the prefix', async () => {
      const assetProfile = await getCreatedAssetProfile({
        existingAssetProfile: { id: 'asset-profile-id' },
        symbol: 'GF_COPX'
      });

      expect(assetProfile.symbol).toBe('GF_COPX');
    });

    it('creates a custom asset profile with the requested UUID if no asset profile exists', async () => {
      const symbol = '1ad7d4a2-6b2d-4e0f-9b1f-2c0f8d3e5a7b';

      const assetProfile = await getCreatedAssetProfile({ symbol });

      expect(assetProfile.symbol).toBe(symbol);
    });

    it('retains the completed asset profile job for the duration of the cooldown', async () => {
      const addJobToQueue = jest.fn();

      const service = createActivitiesService({
        dataGatheringService: {
          addJobToQueue
        } as unknown as DataGatheringService,
        eventEmitter: { emit: jest.fn() } as unknown as EventEmitter2,
        prismaService: {
          order: {
            create: jest.fn().mockResolvedValue({
              SymbolProfile: {
                currency: 'USD',
                dataSource: DataSource.YAHOO,
                symbol: 'VT'
              },
              userId: 'user-id'
            })
          },
          symbolProfile: { findUnique: jest.fn().mockResolvedValue(null) }
        } as unknown as PrismaService,
        tagService: { validateTagIds: jest.fn() } as unknown as TagService
      });

      await service.createActivity({
        currency: 'USD',
        date: parseRequiredDate('2026-10-01'),
        fee: 0,
        quantity: 1,
        SymbolProfile: {
          connectOrCreate: {
            create: {
              currency: 'USD',
              dataSource: DataSource.YAHOO,
              symbol: 'VT'
            },
            where: {
              dataSource_symbol: {
                dataSource: DataSource.YAHOO,
                symbol: 'VT'
              }
            }
          }
        },
        type: 'BUY',
        unitPrice: 100,
        user: { connect: { id: 'user-id' } },
        userId: 'user-id'
      });

      expect(addJobToQueue).toHaveBeenCalledWith(
        expect.objectContaining({
          name: GATHER_ASSET_PROFILE_PROCESS_JOB_NAME,
          opts: expect.objectContaining({
            removeOnComplete: {
              age: GATHER_ASSET_PROFILE_COOLDOWN_IN_MS / 1000
            }
          })
        })
      );
    });

    it('does not store the currency if it is the currency of the existing asset profile', async () => {
      const data = await getCreatedActivityData({
        assetProfile: { currency: 'USD' },
        currency: 'USD'
      });

      expect(data).not.toHaveProperty('currency');
    });

    it('stores the currency if it is not the currency of the existing asset profile', async () => {
      const data = await getCreatedActivityData({
        assetProfile: { currency: 'USD' },
        currency: 'EUR'
      });

      expect(data.currency).toBe('EUR');
    });

    it('does not store the currency if it is the currency of a new custom asset profile', async () => {
      const data = await getCreatedActivityData({
        currency: 'USD',
        dataSource: DataSource.MANUAL
      });

      expect(data).not.toHaveProperty('currency');
    });

    it('does not store the currency if it is the currency of the existing custom asset profile (clone)', async () => {
      const data = await getCreatedActivityData({
        assetProfile: { currency: 'EUR', id: 'asset-profile-id' },
        currency: 'EUR',
        dataSource: DataSource.MANUAL,
        symbol: 'GF_COPX'
      });

      expect(data).not.toHaveProperty('currency');
    });

    it('does not store the currency if it is the currency of a new asset profile of a data provider', async () => {
      const data = await getCreatedActivityData({ currency: 'USD' });

      expect(data).not.toHaveProperty('currency');
    });

    it('stores the currency if it is not the currency of a new asset profile of a data provider', async () => {
      const data = await getCreatedActivityData({ currency: 'EUR' });

      expect(data.currency).toBe('EUR');
    });

    it('compares the currency with the asset profile which the activity connects to', async () => {
      const data = await getCreatedActivityData({
        currency: 'USD',
        findUnique: jest.fn(({ where }: Prisma.SymbolProfileFindUniqueArgs) => {
          return where.dataSource_symbol?.dataSource === DataSource.MANUAL
            ? null
            : { currency: 'EUR' };
        }),
        type: ActivityType.FEE
      });

      expect(data).not.toHaveProperty('currency');
    });

    it('rejects creating an activity before saving it when updateAccountBalance fails due to a missing exchange rate', async () => {
      const createOrder = jest.fn();
      const realAccountService = new AccountService(
        {} as AccountBalanceService,
        {} as EventEmitter2,
        {} as ExchangeRateDataService,
        {} as PrismaService,
        {} as TagService
      );

      jest
        .spyOn(realAccountService, 'calculateAccountBalanceUpdate')
        .mockRejectedValue(
          new BadRequestException('No exchange rate has been found for USDIDR')
        );

      const service = createActivitiesService({
        accountService: realAccountService,
        dataGatheringService: {
          addJobToQueue: jest.fn()
        } as unknown as DataGatheringService,
        prismaService: {
          order: { create: createOrder },
          symbolProfile: {
            findUnique: jest.fn().mockResolvedValue({ currency: 'USD' })
          }
        } as unknown as PrismaService,
        tagService: { validateTagIds: jest.fn() } as unknown as TagService
      });

      await expect(
        service.createActivity({
          accountId: 'account-idr',
          date: parseRequiredDate('2025-06-10'),
          fee: 5,
          quantity: 2,
          SymbolProfile: {
            connectOrCreate: {
              create: {
                currency: 'USD',
                dataSource: DataSource.YAHOO,
                symbol: 'NVDA'
              },
              where: {
                dataSource_symbol: {
                  dataSource: DataSource.YAHOO,
                  symbol: 'NVDA'
                }
              }
            }
          },
          type: 'BUY',
          unitPrice: 120,
          updateAccountBalance: true,
          user: { connect: { id: 'user-1' } },
          userId: 'user-1'
        })
      ).rejects.toThrow(BadRequestException);

      expect(createOrder).not.toHaveBeenCalled();
    });

    async function getCreatedActivityData({
      assetProfile,
      currency,
      dataSource = DataSource.YAHOO,
      findUnique = jest.fn().mockResolvedValue(assetProfile ?? null),
      symbol = 'VT',
      type = ActivityType.BUY
    }: {
      assetProfile?: { currency: string; id?: string };
      currency: string;
      dataSource?: DataSource;
      findUnique?: jest.Mock;
      symbol?: string;
      type?: ActivityType;
    }) {
      const create = jest.fn(({ data }: Prisma.OrderCreateArgs) => {
        return {
          ...data,
          SymbolProfile: data.SymbolProfile?.connectOrCreate?.create
        };
      });

      const service = createActivitiesService({
        dataGatheringService: {
          addJobToQueue: jest.fn()
        } as unknown as DataGatheringService,
        eventEmitter: { emit: jest.fn() } as unknown as EventEmitter2,
        prismaService: {
          order: { create },
          symbolProfile: { findUnique }
        } as unknown as PrismaService,
        tagService: { validateTagIds: jest.fn() } as unknown as TagService
      });

      await service.createActivity({
        currency,
        type,
        date: parseRequiredDate('2026-10-01'),
        fee: 0,
        quantity: 1,
        SymbolProfile: {
          connectOrCreate: {
            create: { dataSource, symbol, currency: 'USD' },
            where: { dataSource_symbol: { dataSource, symbol } }
          }
        },
        unitPrice: 100,
        user: { connect: { id: 'user-id' } },
        userId: 'user-id'
      });

      return create.mock.calls[0][0].data;
    }

    async function getCreatedAssetProfile({
      existingAssetProfile,
      symbol
    }: {
      existingAssetProfile?: { id: string };
      symbol: string;
    }) {
      const create = jest.fn(({ data }: Prisma.OrderCreateArgs) => {
        return {
          ...data,
          SymbolProfile: data.SymbolProfile?.connectOrCreate?.create
        };
      });

      const service = createActivitiesService({
        eventEmitter: { emit: jest.fn() } as unknown as EventEmitter2,
        prismaService: {
          order: { create },
          symbolProfile: {
            findUnique: jest
              .fn()
              .mockResolvedValue(existingAssetProfile ?? null)
          }
        } as unknown as PrismaService,
        tagService: { validateTagIds: jest.fn() } as unknown as TagService
      });

      await service.createActivity({
        currency: 'USD',
        date: parseRequiredDate('2024-01-01'),
        fee: 0,
        quantity: 1,
        SymbolProfile: {
          connectOrCreate: {
            create: { symbol, currency: 'USD', dataSource: DataSource.MANUAL },
            where: {
              dataSource_symbol: { symbol, dataSource: DataSource.MANUAL }
            }
          }
        },
        type: 'BUY',
        unitPrice: 100,
        user: { connect: { id: 'user-id' } },
        userId: 'user-id'
      });

      const connectOrCreate =
        create.mock.calls[0][0].data.SymbolProfile?.connectOrCreate;

      if (!connectOrCreate) {
        throw new Error('Expected SymbolProfile.connectOrCreate');
      }

      const { create: assetProfile, where } = connectOrCreate;

      expect(where.dataSource_symbol).toEqual({
        dataSource: DataSource.MANUAL,
        symbol: assetProfile.symbol
      });

      return assetProfile;
    }
  });

  describe('getActivities', () => {
    afterEach(() => {
      jest.useRealTimers();
    });

    it('returns the activities with the asset profile but without the relation to the symbol profile', async () => {
      const assetProfile = {
        ...assetProfileDummyData,
        currency: 'USD',
        dataSource: DataSource.YAHOO,
        name: 'Apple Inc.',
        symbol: 'AAPL'
      };

      const findMany = jest.fn().mockResolvedValue([
        {
          ...activityDummyData,
          account: null,
          currency: 'USD',
          date: parseDate('2021-01-01'),
          fee: 1,
          id: 'activity-id',
          quantity: 10,
          SymbolProfile: {
            currency: 'USD',
            dataSource: DataSource.YAHOO,
            symbol: 'AAPL'
          },
          tags: [],
          type: 'BUY',
          unitPrice: 100
        }
      ]);

      const service = createActivitiesService({
        exchangeRateDataService: {
          toCurrencyAtDate: jest.fn().mockResolvedValue(0)
        } as unknown as ExchangeRateDataService,
        prismaService: {
          order: {
            findMany,
            count: jest.fn().mockResolvedValue(1)
          }
        } as unknown as PrismaService,
        symbolProfileService: {
          getSymbolProfiles: jest
            .fn()
            .mockResolvedValue([
              { ...assetProfile, dataSource: DataSource.MANUAL },
              assetProfile
            ])
        } as unknown as SymbolProfileService
      });

      const { activities } = await service.getActivities({
        userCurrency: 'USD',
        userId: 'user-id'
      });

      expect(findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          include: expect.objectContaining({
            SymbolProfile: {
              select: { currency: true, dataSource: true, symbol: true }
            }
          })
        })
      );
      expect(activities).toHaveLength(1);
      expect(activities[0]).not.toHaveProperty('SymbolProfile');
      expect(activities[0].assetProfile).toBe(assetProfile);
    });

    it('keeps converted fields undefined when exchange rate conversion fails', async () => {
      const assetProfile = createActivity({
        currency: 'USD',
        symbol: 'NVDA'
      }).assetProfile;
      const exchangeRateDataService = new ExchangeRateDataService(
        {} as DataProviderService,
        {} as MarketDataService,
        {} as PrismaService,
        {} as PropertyService
      );
      const symbolProfileService = new SymbolProfileService(
        {} as PrismaService
      );

      jest
        .spyOn(exchangeRateDataService, 'toCurrencyAtDate')
        .mockResolvedValue(undefined);
      jest
        .spyOn(symbolProfileService, 'getSymbolProfiles')
        .mockResolvedValue([assetProfile]);

      const service = createActivitiesService({
        exchangeRateDataService,
        symbolProfileService,
        prismaService: {
          order: {
            count: jest.fn().mockResolvedValue(1),
            findMany: jest.fn().mockResolvedValue([
              {
                currency: 'EUR',
                date: parseRequiredDate('2025-06-08'),
                fee: 5,
                id: 'order-1',
                quantity: 2,
                SymbolProfile: {
                  currency: 'USD',
                  dataSource: DataSource.YAHOO,
                  symbol: 'NVDA'
                },
                tags: [],
                type: 'BUY',
                unitPrice: 120
              }
            ])
          }
        } as unknown as PrismaService
      });

      const { activities } = await service.getActivities({
        userCurrency: 'IDR',
        userId: 'user-id'
      });

      expect(activities[0].feeInAssetProfileCurrency).toBeUndefined();
      expect(activities[0].feeInBaseCurrency).toBeUndefined();
      expect(activities[0].unitPriceInAssetProfileCurrency).toBeUndefined();
      expect(activities[0].valueInBaseCurrency).toBeUndefined();
    });

    it('excludes the activities of the start date of a date range', async () => {
      jest
        .useFakeTimers()
        .setSystemTime(parseRequiredDate('2024-06-15').getTime());

      expect(await getDateConditions('ytd')).toEqual(
        expect.arrayContaining([
          { date: { gt: endOfDay(parseRequiredDate('2023-12-31')) } },
          { date: { lte: endOfDay(parseRequiredDate('2024-06-15')) } }
        ])
      );
    });

    it('keeps the start date of the date range max', async () => {
      expect(await getDateConditions('max')).toEqual(
        expect.arrayContaining([{ date: { gt: new Date(0) } }])
      );
    });

    async function getDateConditions(dateRange: DateRange) {
      const findMany = jest.fn().mockResolvedValue([]);

      const service = createActivitiesService({
        prismaService: {
          order: {
            findMany,
            count: jest.fn().mockResolvedValue(0)
          }
        } as unknown as PrismaService,
        symbolProfileService: {
          getSymbolProfiles: jest.fn().mockResolvedValue([])
        } as unknown as SymbolProfileService
      });

      const { endDate, startDate } = getIntervalFromDateRange({ dateRange });

      await service.getActivities({
        endDate,
        startDate,
        userCurrency: 'USD',
        userId: 'user-id'
      });

      return findMany.mock.calls[0][0].where.AND;
    }
  });

  describe('getActivitiesForPortfolioCalculator', () => {
    it('leaves an activity unchanged when no splits exist', async () => {
      const activity = createActivity({ symbol: 'AAPL' });

      const result = await getAdjustedActivity(activity, []);

      expect(result).toEqual(activity);
      expect(result).toBe(activity);
    });

    it.each([
      { denominator: 1, expectedPrice: 50, expectedQuantity: 20, numerator: 2 },
      {
        denominator: 10,
        expectedPrice: 1000,
        expectedQuantity: 1,
        numerator: 1
      }
    ])(
      'applies a $numerator:$denominator split to quantity and price',
      async ({ denominator, expectedPrice, expectedQuantity, numerator }) => {
        const result = await getAdjustedActivity(
          createActivity({ symbol: 'AAPL' }),
          [createSplit('2021-01-01', numerator, denominator)]
        );

        expect(result.quantity).toBe(expectedQuantity);
        expect(result.unitPrice).toBe(expectedPrice);
        expect(result.unitPriceInAssetProfileCurrency).toBe(expectedPrice);
      }
    );

    it('adjusts only activities before the split calendar date', async () => {
      const split = createSplit('2021-01-01', 2, 1);
      const activityBeforeSplit = createActivity({
        date: '2020-12-31T23:00:00.000Z',
        symbol: 'AAPL'
      });
      const activityOnSplitDate = createActivity({
        date: '2021-01-01T23:00:00.000Z',
        symbol: 'AAPL'
      });
      const activityAfterSplit = createActivity({
        date: '2021-01-02T00:00:00.000Z',
        symbol: 'AAPL'
      });

      expect(
        (await getAdjustedActivity(activityBeforeSplit, [split])).quantity
      ).toBe(20);
      expect(
        (await getAdjustedActivity(activityOnSplitDate, [split])).quantity
      ).toBe(10);
      expect(
        (await getAdjustedActivity(activityAfterSplit, [split])).quantity
      ).toBe(10);
    });

    it('applies multiple splits cumulatively with exact ratio arithmetic', async () => {
      const result = await getAdjustedActivity(
        createActivity({ symbol: 'AAPL' }),
        [createSplit('2021-01-01', 2, 1), createSplit('2022-01-01', 1, 3)]
      );

      expect(new Big(result.quantity).toFixed(15)).toBe(
        new Big(20).div(3).toFixed(15)
      );
      expect(result.unitPrice).toBe(150);
    });

    it('preserves fees and total activity value', async () => {
      const activity = createActivity({ symbol: 'AAPL' });
      activity.feeInAssetProfileCurrency = 12;
      activity.feeInBaseCurrency = 15;

      const result = await getAdjustedActivity(activity, [
        createSplit('2021-01-01', 2, 1)
      ]);

      expect(result).toMatchObject({
        feeInAssetProfileCurrency: 12,
        feeInBaseCurrency: 15,
        value: 1000,
        valueInBaseCurrency: 1000
      });
      expect(result.quantity * result.unitPrice).toBe(1000);
    });

    it('does not apply splits from another symbol or data source', async () => {
      const activity = createActivity({ symbol: 'AAPL' });
      const split = createSplit('2021-01-01', 2, 1);

      jest.spyOn(activitiesService, 'getActivities').mockResolvedValue({
        activities: [activity],
        count: 1
      });
      getSplitsByUserId.mockResolvedValue([
        { ...split, symbolProfileId: 'YAHOO-MSFT-profile' },
        { ...split, symbolProfileId: 'MANUAL-AAPL-profile' }
      ]);

      const result =
        await activitiesService.getActivitiesForPortfolioCalculator({
          userCurrency: 'USD',
          userId: 'user-id'
        });

      expect(result.activities[0].quantity).toBe(10);
      expect(result.activities[0].unitPrice).toBe(100);
    });

    it.each(INVESTMENT_ACTIVITY_TYPES)(
      'adjusts %s activities',
      async (type) => {
        const activity = createActivity({ symbol: 'AAPL' });
        activity.type = type as Activity['type'];

        const result = await getAdjustedActivity(activity, [
          createSplit('2021-01-01', 2, 1)
        ]);

        expect(result.quantity).toBe(20);
        expect(result.unitPrice).toBe(50);
        expect(result.quantity * result.unitPrice).toBe(1000);
      }
    );

    it.each(NON_INVESTMENT_ACTIVITY_TYPES)(
      'leaves %s activities unchanged',
      async (type) => {
        const activity = createActivity({ symbol: 'AAPL' });
        activity.type = type as Activity['type'];

        const result = await getAdjustedActivity(activity, [
          createSplit('2021-01-01', 2, 1)
        ]);

        expect(result).toBe(activity);
        expect(result.quantity).toBe(10);
        expect(result.unitPrice).toBe(100);
      }
    );

    it('loads and applies splits to standard activities while preserving filters', async () => {
      const activity = createActivity({ symbol: 'AAPL' });
      const filters = [{ id: 'AAPL', type: 'SYMBOL' }] as Filter[];
      const split = createSplit();

      jest.spyOn(activitiesService, 'getActivities').mockResolvedValue({
        activities: [activity],
        count: 1
      });
      getSplitsByUserId.mockResolvedValue([split]);

      const result =
        await activitiesService.getActivitiesForPortfolioCalculator({
          filters,
          userCurrency: 'USD',
          userId: 'user-id'
        });

      expect(activitiesService.getActivities).toHaveBeenCalledWith({
        filters,
        userCurrency: 'USD',
        userId: 'user-id',
        withExcludedAccountsAndActivities: false
      });
      expect(getSplitsByUserId).toHaveBeenCalledWith({ userId: 'user-id' });
      expect(result.activities[0]).toMatchObject({
        quantity: 20,
        unitPrice: 50,
        unitPriceInAssetProfileCurrency: 50
      });
    });

    it('includes excluded accounts and activities when requested', async () => {
      jest.spyOn(activitiesService, 'getActivities').mockResolvedValue({
        activities: [],
        count: 0
      });

      await activitiesService.getActivitiesForPortfolioCalculator({
        userCurrency: 'USD',
        userId: 'user-id',
        withExcludedAccountsAndActivities: true
      });

      expect(activitiesService.getActivities).toHaveBeenCalledWith({
        filters: undefined,
        userCurrency: 'USD',
        userId: 'user-id',
        withExcludedAccountsAndActivities: true
      });
    });

    it('does not adjust synthetic cash activities', async () => {
      const activity = createActivity({ symbol: 'AAPL' });
      const cashActivity = createActivity({
        assetSubClass: 'CASH',
        currency: 'USD',
        dataSource: DataSource.YAHOO,
        quantity: 100,
        symbol: 'USD',
        unitPrice: 1
      });
      const split = createSplit();

      jest.spyOn(activitiesService, 'getActivities').mockResolvedValue({
        activities: [activity],
        count: 1
      });
      jest.spyOn(activitiesService, 'getCashActivities').mockResolvedValue({
        activities: [cashActivity],
        count: 1
      });
      accountService.getCashDetails.mockResolvedValue({ accounts: [] });
      getSplitsByUserId.mockResolvedValue([split]);

      const result =
        await activitiesService.getActivitiesForPortfolioCalculator({
          userCurrency: 'USD',
          userId: 'user-id',
          withCash: true
        });

      expect(getSplitsByUserId).toHaveBeenCalledWith({ userId: 'user-id' });
      expect(result.activities).toEqual([
        expect.objectContaining({
          assetProfile: expect.objectContaining({ symbol: 'AAPL' }),
          quantity: 20
        }),
        cashActivity
      ]);
    });

    it('preserves undefined valueInBaseCurrency on synthetic cash activities when exchange rate is missing', async () => {
      const getAccountBalances = jest.fn().mockResolvedValue({
        balances: [
          {
            account: {
              currency: 'USD',
              id: 'account-usd',
              name: 'USD Cash',
              platformId: null,
              userId: 'user-id'
            },
            accountId: 'account-usd',
            comment: null,
            date: parseRequiredDate('2025-06-08'),
            id: 'balance-1',
            value: 100,
            valueInBaseCurrency: undefined
          }
        ]
      });

      const service = createActivitiesService({
        accountBalanceService: {
          getAccountBalances
        } as unknown as AccountBalanceService,
        dataProviderService: {
          getDataSourceForExchangeRates: jest
            .fn()
            .mockReturnValue(DataSource.YAHOO)
        } as unknown as DataProviderService
      });

      const result = await service.getCashActivities({
        cashDetails: {
          accounts: [
            {
              balance: 100,
              comment: null,
              createdAt: parseRequiredDate('2025-01-01'),
              currency: 'USD',
              id: 'account-usd',
              name: 'USD Cash',
              platformId: null,
              updatedAt: parseRequiredDate('2025-01-01'),
              userId: 'user-id'
            }
          ],
          balanceInBaseCurrency: 0
        },
        userCurrency: 'IDR',
        userId: 'user-id'
      });

      expect(result.activities).toEqual([
        expect.objectContaining({
          currency: 'USD',
          quantity: 100,
          type: ActivityType.BUY,
          value: 100,
          valueInBaseCurrency: undefined
        })
      ]);
    });

    async function getAdjustedActivity(
      activity: Activity,
      splits: AssetProfileSplit[]
    ) {
      jest.spyOn(activitiesService, 'getActivities').mockResolvedValue({
        activities: [activity],
        count: 1
      });
      getSplitsByUserId.mockResolvedValue(
        splits.map((split) => {
          return { ...split, symbolProfileId: activity.assetProfile.id };
        })
      );

      const result =
        await activitiesService.getActivitiesForPortfolioCalculator({
          userCurrency: 'USD',
          userId: 'user-id'
        });

      return result.activities[0];
    }
  });

  describe('getLatestActivity', () => {
    it('filters by type and unit price and excludes draft activities', async () => {
      const findFirst = jest.fn().mockResolvedValue(null);

      const service = createActivitiesService({
        prismaService: { order: { findFirst } } as unknown as PrismaService
      });

      await service.getLatestActivity({
        dataSource: DataSource.YAHOO,
        symbol: 'AAPL',
        types: [ActivityType.BUY, ActivityType.SELL]
      });

      expect(findFirst).toHaveBeenCalledWith({
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
        where: {
          ...WHERE_ACTIVITY_NOT_DRAFT,
          SymbolProfile: { dataSource: DataSource.YAHOO, symbol: 'AAPL' },
          type: { in: [ActivityType.BUY, ActivityType.SELL] },
          unitPrice: { gt: 0 }
        }
      });
    });
  });

  describe('updateActivity', () => {
    it('updates the custom asset profile of the user', async () => {
      const data = await getUpdatedActivityData({ userId: 'user-id' });

      expect(data.SymbolProfile).toEqual({
        update: {
          data: {
            assetClass: AssetClass.COMMODITY,
            assetSubClass: AssetSubClass.PRECIOUS_METAL
          },
          where: { userId: 'user-id' }
        }
      });
    });

    it.each([
      { owner: 'the admin', userId: null },
      { owner: 'another user', userId: 'other-user-id' }
    ])('does not update the asset profile of $owner', async ({ userId }) => {
      const data = await getUpdatedActivityData({ userId });

      expect(data).not.toHaveProperty('SymbolProfile');
    });

    it('does not update the asset profile of a data provider', async () => {
      const data = await getUpdatedActivityData({
        dataSource: DataSource.YAHOO,
        symbol: 'AAPL',
        type: ActivityType.FEE,
        userId: null
      });

      expect(data).not.toHaveProperty('SymbolProfile');
    });

    it.each([
      { currency: 'USD', dataSource: DataSource.MANUAL, symbol: 'GF_GOLD' },
      { currency: 'EUR', dataSource: DataSource.YAHOO, symbol: 'AAPL' }
    ])(
      'removes the currency if it is the currency of the asset profile ($dataSource)',
      async ({ currency, dataSource, symbol }) => {
        const data = await getUpdatedActivityData({
          currency,
          dataSource,
          symbol,
          userId: 'user-id'
        });

        expect(data.currency).toBeNull();
      }
    );

    it.each([
      { currency: 'EUR', dataSource: DataSource.MANUAL, symbol: 'GF_GOLD' },
      { currency: 'USD', dataSource: DataSource.YAHOO, symbol: 'AAPL' }
    ])(
      'keeps the currency if it is not the currency of the asset profile ($dataSource)',
      async ({ currency, dataSource, symbol }) => {
        const data = await getUpdatedActivityData({
          currency,
          dataSource,
          symbol,
          userId: 'user-id'
        });

        expect(data.currency).toBe(currency);
      }
    );

    async function getUpdatedActivityData({
      currency,
      dataSource = DataSource.MANUAL,
      symbol = 'GF_GOLD',
      type = ActivityType.BUY,
      userId
    }: {
      currency?: string;
      dataSource?: DataSource;
      symbol?: string;
      type?: ActivityType;
      userId: string | null;
    }) {
      const update = jest.fn().mockResolvedValue({ userId: 'user-id' });

      const service = createActivitiesService({
        dataGatheringService: {
          gatherSymbols: jest.fn()
        } as unknown as DataGatheringService,
        eventEmitter: { emit: jest.fn() } as unknown as EventEmitter2,
        prismaService: {
          order: {
            update,
            findUnique: jest.fn().mockResolvedValue({
              SymbolProfile: { userId, currency: 'USD' }
            })
          },
          symbolProfile: {
            findUnique: jest.fn(
              ({ where }: Prisma.SymbolProfileFindUniqueArgs) => {
                return where.dataSource_symbol?.dataSource ===
                  DataSource.YAHOO && where.dataSource_symbol?.symbol === 'AAPL'
                  ? { currency: 'EUR' }
                  : null;
              }
            )
          }
        } as unknown as PrismaService,
        tagService: { validateTagIds: jest.fn() } as unknown as TagService
      });

      await service.updateActivity({
        data: {
          currency,
          type,
          assetClass: AssetClass.COMMODITY,
          assetSubClass: AssetSubClass.PRECIOUS_METAL,
          date: parseRequiredDate('2024-01-01'),
          SymbolProfile: {
            connect: {
              dataSource_symbol: {
                dataSource,
                symbol
              }
            },
            update: {
              assetClass: AssetClass.COMMODITY,
              assetSubClass: AssetSubClass.PRECIOUS_METAL,
              name: symbol
            }
          }
        },
        originalDate: parseRequiredDate('2024-01-01'),
        userId: 'user-id',
        where: { id: 'activity-id' }
      });

      return (update.mock.calls[0] as [Prisma.OrderUpdateArgs])[0].data;
    }
  });
});

function createActivitiesService({
  accountBalanceService = {} as AccountBalanceService,
  accountService = {} as AccountService,
  assetProfileSplitService = {} as AssetProfileSplitService,
  benchmarkService = {} as BenchmarkService,
  dataGatheringService = {} as DataGatheringService,
  dataProviderService = {} as DataProviderService,
  eventEmitter = {} as EventEmitter2,
  exchangeRateDataService = {} as ExchangeRateDataService,
  marketDataService = {} as MarketDataService,
  prismaService = {} as PrismaService,
  symbolProfileService = {} as SymbolProfileService,
  tagService = {} as TagService
}: {
  accountBalanceService?: AccountBalanceService;
  accountService?: AccountService;
  assetProfileSplitService?: AssetProfileSplitService;
  benchmarkService?: BenchmarkService;
  dataGatheringService?: DataGatheringService;
  dataProviderService?: DataProviderService;
  eventEmitter?: EventEmitter2;
  exchangeRateDataService?: ExchangeRateDataService;
  marketDataService?: MarketDataService;
  prismaService?: PrismaService;
  symbolProfileService?: SymbolProfileService;
  tagService?: TagService;
} = {}) {
  return new ActivitiesService(
    accountBalanceService,
    accountService,
    assetProfileSplitService,
    benchmarkService,
    dataGatheringService,
    dataProviderService,
    eventEmitter,
    exchangeRateDataService,
    marketDataService,
    prismaService,
    symbolProfileService,
    tagService
  );
}

function createActivity({
  assetSubClass = assetProfileDummyData.assetSubClass,
  currency,
  dataSource = DataSource.YAHOO,
  date = '2020-01-01',
  quantity = 10,
  symbol,
  unitPrice = 100
}: {
  assetSubClass?: AssetSubClass;
  currency?: string;
  dataSource?: DataSource;
  date?: string;
  quantity?: number;
  symbol: string;
  unitPrice?: number;
}): Activity {
  return {
    ...activityDummyData,
    quantity,
    unitPrice,
    assetProfile: {
      ...assetProfileDummyData,
      assetSubClass,
      currency,
      dataSource,
      symbol,
      id: `${dataSource}-${symbol}-profile`
    },
    date: parseRequiredDate(date),
    fee: 0,
    feeInAssetProfileCurrency: 0,
    feeInBaseCurrency: 0,
    type: 'BUY',
    unitPriceInAssetProfileCurrency: unitPrice,
    value: quantity * unitPrice,
    valueInBaseCurrency: quantity * unitPrice
  };
}

function createSplit(
  dateString = '2021-01-01',
  numerator = 2,
  denominator = 1
): AssetProfileSplit {
  const date = parseRequiredDate(dateString);

  return {
    date,
    denominator,
    numerator,
    createdAt: date,
    id: `${dateString}-${numerator}-${denominator}`,
    symbolProfileId: 'YAHOO-AAPL-profile',
    updatedAt: date
  };
}
