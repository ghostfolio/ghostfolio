import { parseRequiredDate } from '@ghostfolio/api/helper/date.test-utils';
import { AccountBalanceService } from '@ghostfolio/api/services/account-balance/account-balance.service';
import { AccountService } from '@ghostfolio/api/services/account/account.service';
import { CashDetails } from '@ghostfolio/api/services/account/interfaces/cash-details.interface';
import { ActivitiesService } from '@ghostfolio/api/services/activities/activities.service';
import { AssetProfileSplitService } from '@ghostfolio/api/services/asset-profile-split/asset-profile-split.service';
import { BenchmarkService } from '@ghostfolio/api/services/benchmark/benchmark.service';
import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { DataProviderService } from '@ghostfolio/api/services/data-provider/data-provider.service';
import { DataProviderInterface } from '@ghostfolio/api/services/data-provider/interfaces/data-provider.interface';
import { ExchangeRateDataService } from '@ghostfolio/api/services/exchange-rate-data/exchange-rate-data.service';
import { I18nService } from '@ghostfolio/api/services/i18n/i18n.service';
import { MarketDataService } from '@ghostfolio/api/services/market-data/market-data.service';
import { PortfolioCalculator } from '@ghostfolio/api/services/portfolio/calculator/portfolio-calculator';
import { userDummyData } from '@ghostfolio/api/services/portfolio/calculator/portfolio-calculator-test-utils';
import { PortfolioCalculatorFactory } from '@ghostfolio/api/services/portfolio/calculator/portfolio-calculator.factory';
import { CurrentRateService } from '@ghostfolio/api/services/portfolio/current-rate.service';
import { RulesService } from '@ghostfolio/api/services/portfolio/rules.service';
import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import { PropertyService } from '@ghostfolio/api/services/property/property.service';
import { DataGatheringService } from '@ghostfolio/api/services/queues/data-gathering/data-gathering.service';
import { PortfolioSnapshotService } from '@ghostfolio/api/services/queues/portfolio-snapshot/portfolio-snapshot.service';
import { RedisCacheService } from '@ghostfolio/api/services/redis-cache/redis-cache.service';
import { SubscriptionService } from '@ghostfolio/api/services/subscription/subscription.service';
import { SymbolProfileService } from '@ghostfolio/api/services/symbol-profile/symbol-profile.service';
import { TagService } from '@ghostfolio/api/services/tag/tag.service';
import { UserService } from '@ghostfolio/api/services/user/user.service';
import {
  TAG_ID_EMERGENCY_FUND,
  TAG_ID_EXCLUDE_FROM_ANALYSIS,
  UNKNOWN_KEY
} from '@ghostfolio/common/config';
import {
  Activity,
  AssetProfileIdentifier,
  Filter,
  PortfolioSummary
} from '@ghostfolio/common/interfaces';
import {
  PortfolioSnapshot,
  PortfolioSnapshotHolding
} from '@ghostfolio/common/models';
import {
  AccountWithBalance,
  DateRange,
  RequestWithUser
} from '@ghostfolio/common/types';

import { EventEmitter2 } from '@nestjs/event-emitter';
import { ThrottlerStorage } from '@nestjs/throttler';
import { AssetClass, AssetSubClass, DataSource, Prisma } from '@prisma/client';
import { Big } from 'big.js';
import { endOfDay } from 'date-fns';
import { randomUUID } from 'node:crypto';

import { PortfolioService } from './portfolio.service';

describe('PortfolioService', () => {
  let accountBalanceService: AccountBalanceService;
  let accountService: AccountService;
  let activitiesService: ActivitiesService;
  let configurationService: ConfigurationService;
  let currentRateService: CurrentRateService;
  let dataProviderService: DataProviderService;
  let exchangeRateDataService: ExchangeRateDataService;
  let portfolioCalculatorFactory: PortfolioCalculatorFactory;
  let portfolioService: PortfolioService;
  let symbolProfileService: SymbolProfileService;
  let userService: UserService;

  beforeEach(() => {
    configurationService = new ConfigurationService();

    dataProviderService = new DataProviderService(
      configurationService,
      [],
      {} as MarketDataService,
      {} as PrismaService,
      {} as PropertyService,
      {} as RedisCacheService
    );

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
      {} as AccountBalanceService,
      {} as EventEmitter2,
      exchangeRateDataService,
      {} as PrismaService,
      {} as TagService
    );

    activitiesService = new ActivitiesService(
      {} as AccountBalanceService,
      accountService,
      {} as AssetProfileSplitService,
      {} as BenchmarkService,
      {} as DataGatheringService,
      dataProviderService,
      {} as EventEmitter2,
      exchangeRateDataService,
      {} as MarketDataService,
      {} as PrismaService,
      {} as SymbolProfileService,
      {} as TagService
    );

    currentRateService = new CurrentRateService(
      activitiesService,
      dataProviderService,
      {} as MarketDataService
    );

    portfolioCalculatorFactory = new PortfolioCalculatorFactory(
      configurationService,
      {} as CurrentRateService,
      exchangeRateDataService,
      {} as PortfolioSnapshotService,
      {} as RedisCacheService
    );

    symbolProfileService = new SymbolProfileService({} as PrismaService);

    userService = new UserService(
      {} as ActivitiesService,
      {} as ConfigurationService,
      {} as EventEmitter2,
      {} as I18nService,
      {} as PrismaService,
      {} as PropertyService,
      {} as SubscriptionService,
      {} as TagService,
      {} as ThrottlerStorage
    );

    portfolioService = new PortfolioService(
      accountBalanceService,
      accountService,
      activitiesService,
      new BenchmarkService(
        dataProviderService,
        {} as MarketDataService,
        {} as PrismaService,
        {} as PropertyService,
        {} as RedisCacheService,
        symbolProfileService
      ),
      portfolioCalculatorFactory,
      currentRateService,
      dataProviderService,
      exchangeRateDataService,
      new I18nService(),
      {
        user: {
          settings: {
            settings: {}
          }
        }
      } as RequestWithUser,
      new RulesService(),
      symbolProfileService,
      userService
    );
  });

  describe('getAccounts', () => {
    const tagId = 'd6bf8b4a-8ef9-4b3f-9e2c-0a1b2c3d4e5f';

    const whereTagsOfActivity = { some: { OR: [{ id: tagId }] } };

    const whereActivityOfTag = {
      OR: [
        { account: { tags: { some: { OR: [{ tagId }] } } } },
        { tags: whereTagsOfActivity }
      ]
    };

    const whereActivityOfAssetClass = {
      SymbolProfile: {
        OR: [
          {
            AND: [
              { OR: [{ assetClass: AssetClass.EQUITY }] },
              {
                OR: [
                  { assetProfileOverrides: { assetClass: null } },
                  { assetProfileOverrides: { is: null } }
                ]
              }
            ]
          },
          {
            assetProfileOverrides: { OR: [{ assetClass: AssetClass.EQUITY }] }
          }
        ]
      }
    };

    const getAccountsQuery = async (filters?: Filter[]) => {
      const accountsSpy = jest
        .spyOn(accountService, 'accounts')
        .mockResolvedValue([]);

      jest.spyOn(portfolioService, 'getDetails').mockResolvedValue({
        accounts: {}
      } as unknown as Awaited<ReturnType<typeof portfolioService.getDetails>>);

      jest.spyOn(userService, 'user').mockResolvedValue(null);

      await portfolioService.getAccounts({ filters, userId: userDummyData.id });

      const { include, where } = accountsSpy.mock.calls[0][0];

      return {
        where,
        whereOfActivities: (
          include as { activities: { where?: Prisma.OrderWhereInput } }
        ).activities.where
      };
    };

    it('should not restrict the accounts and their activities without a filter', async () => {
      const { where, whereOfActivities } = await getAccountsQuery();

      expect(where).toEqual({ userId: userDummyData.id });
      expect(whereOfActivities).toBeUndefined();
    });

    it('should match an account with the tag filter by its own tags or by the tags of its activities', async () => {
      const { where, whereOfActivities } = await getAccountsQuery([
        { id: tagId, type: 'TAG' }
      ]);

      expect(where?.AND).toEqual([
        {
          OR: [
            { activities: { some: { tags: whereTagsOfActivity } } },
            { tags: { some: { OR: [{ tagId }] } } }
          ]
        }
      ]);

      expect(whereOfActivities).toEqual({ AND: [whereActivityOfTag] });
    });

    it('should restrict the accounts and their activities to the asset class filter', async () => {
      const { where, whereOfActivities } = await getAccountsQuery([
        { id: AssetClass.EQUITY, type: 'ASSET_CLASS' }
      ]);

      expect(where?.AND).toEqual([
        { activities: { some: whereActivityOfAssetClass } }
      ]);

      expect(whereOfActivities).toEqual({ AND: [whereActivityOfAssetClass] });
    });

    it('should restrict the accounts and their activities to the holding filter', async () => {
      const whereActivityOfHolding = {
        SymbolProfile: {
          AND: [{ dataSource: DataSource.YAHOO }, { symbol: 'AAPL' }]
        }
      };

      const { where, whereOfActivities } = await getAccountsQuery([
        { id: DataSource.YAHOO, type: 'DATA_SOURCE' },
        { id: 'AAPL', type: 'SYMBOL' }
      ]);

      expect(where?.AND).toEqual([
        { activities: { some: whereActivityOfHolding } }
      ]);

      expect(whereOfActivities).toEqual({ AND: [whereActivityOfHolding] });
    });

    it('should combine the filters of different types with a logical and', async () => {
      const { where, whereOfActivities } = await getAccountsQuery([
        { id: AssetClass.EQUITY, type: 'ASSET_CLASS' },
        { id: tagId, type: 'TAG' }
      ]);

      expect(where?.AND).toEqual([
        { activities: { some: whereActivityOfAssetClass } },
        {
          OR: [
            { activities: { some: { tags: whereTagsOfActivity } } },
            { tags: { some: { OR: [{ tagId }] } } }
          ]
        }
      ]);

      expect(whereOfActivities).toEqual({
        AND: [whereActivityOfAssetClass, whereActivityOfTag]
      });
    });

    it('should calculate the dividend and the interest of an account as quantity times unit price', async () => {
      jest.spyOn(accountService, 'accounts').mockResolvedValue([
        {
          activities: [
            {
              currency: 'USD',
              date: new Date('2024-01-02'),
              quantity: 2,
              SymbolProfile: { currency: 'USD' },
              tags: [],
              type: 'DIVIDEND',
              unitPrice: 10
            },
            {
              currency: 'USD',
              date: new Date('2024-01-03'),
              quantity: 3,
              SymbolProfile: { currency: 'USD' },
              tags: [],
              type: 'INTEREST',
              unitPrice: 5
            }
          ],
          balance: 0,
          currency: 'USD',
          id: 'account-id',
          name: 'Account'
        }
      ] as unknown as Awaited<ReturnType<typeof accountService.accounts>>);

      jest.spyOn(portfolioService, 'getDetails').mockResolvedValue({
        accounts: {}
      } as unknown as Awaited<ReturnType<typeof portfolioService.getDetails>>);

      jest.spyOn(userService, 'user').mockResolvedValue({
        settings: { settings: { baseCurrency: 'USD' } }
      } as unknown as Awaited<ReturnType<typeof userService.user>>);

      jest
        .spyOn(exchangeRateDataService, 'toCurrencyAtDate')
        .mockImplementation(async (value) => {
          return value;
        });

      jest
        .spyOn(exchangeRateDataService, 'toCurrency')
        .mockImplementation((value) => {
          return value;
        });

      const [account] = await portfolioService.getAccounts({
        userId: userDummyData.id
      });

      expect(account).toMatchObject({
        dividendInBaseCurrency: 20,
        interestInBaseCurrency: 15
      });
    });
  });

  describe('getAggregatedMarkets', () => {
    const getAggregatedMarkets = (holdings: object[]) => {
      return (
        portfolioService as unknown as {
          getAggregatedMarkets: (aHoldings: object[]) => {
            markets: Record<
              string,
              { valueInBaseCurrency: number; valueInPercentage: number }
            >;
            marketsAdvanced: Record<string, { valueInBaseCurrency: number }>;
          };
        }
      ).getAggregatedMarkets(holdings);
    };

    it('should distribute holdings with countries to their market and route holdings without countries (e.g. commodities) to the unknown bucket', () => {
      const holdings = [
        {
          // Gold (GC=F)
          assetProfile: { countries: [] },
          markets: { developedMarkets: 0, emergingMarkets: 0, otherMarkets: 0 },
          marketsAdvanced: {
            asiaPacific: 0,
            emergingMarkets: 0,
            europe: 0,
            japan: 0,
            northAmerica: 0,
            otherMarkets: 0
          },
          valueInBaseCurrency: 500
        },
        {
          // MSFT
          assetProfile: { countries: [{ code: 'US', weight: 1 }] },
          markets: { developedMarkets: 1, emergingMarkets: 0, otherMarkets: 0 },
          marketsAdvanced: {
            asiaPacific: 0,
            emergingMarkets: 0,
            europe: 0,
            japan: 0,
            northAmerica: 1,
            otherMarkets: 0
          },
          valueInBaseCurrency: 1000
        }
      ];

      const { markets, marketsAdvanced } = getAggregatedMarkets(holdings);

      expect(markets.developedMarkets.valueInBaseCurrency).toBe(1000);
      expect(markets[UNKNOWN_KEY].valueInBaseCurrency).toBe(500);

      expect(markets.developedMarkets.valueInPercentage).toBeCloseTo(
        1000 / 1500
      );
      expect(markets[UNKNOWN_KEY].valueInPercentage).toBeCloseTo(500 / 1500);

      expect(marketsAdvanced.northAmerica.valueInBaseCurrency).toBe(1000);
      expect(marketsAdvanced[UNKNOWN_KEY].valueInBaseCurrency).toBe(500);
    });

    it('should exclude cash and cryptocurrency holdings from the market distribution', () => {
      const holdings = [
        {
          // BTC
          assetProfile: {
            assetSubClass: AssetSubClass.CRYPTOCURRENCY,
            countries: []
          },
          markets: {
            developedMarkets: 0,
            emergingMarkets: 0,
            otherMarkets: 0
          },
          marketsAdvanced: {
            asiaPacific: 0,
            emergingMarkets: 0,
            europe: 0,
            japan: 0,
            northAmerica: 0,
            otherMarkets: 0
          },
          valueInBaseCurrency: 500
        },
        {
          // Cash (USD)
          assetProfile: {
            assetSubClass: AssetSubClass.CASH,
            countries: []
          },
          markets: {
            developedMarkets: 0,
            emergingMarkets: 0,
            otherMarkets: 0
          },
          marketsAdvanced: {
            asiaPacific: 0,
            emergingMarkets: 0,
            europe: 0,
            japan: 0,
            northAmerica: 0,
            otherMarkets: 0
          },
          valueInBaseCurrency: 250
        },
        {
          // MSFT
          assetProfile: { countries: [{ code: 'US', weight: 1 }] },
          markets: {
            developedMarkets: 1,
            emergingMarkets: 0,
            otherMarkets: 0
          },
          marketsAdvanced: {
            asiaPacific: 0,
            emergingMarkets: 0,
            europe: 0,
            japan: 0,
            northAmerica: 1,
            otherMarkets: 0
          },
          valueInBaseCurrency: 1000
        }
      ];

      const { markets, marketsAdvanced } = getAggregatedMarkets(holdings);

      expect(markets.developedMarkets.valueInBaseCurrency).toBe(1000);
      expect(markets[UNKNOWN_KEY].valueInBaseCurrency).toBe(0);

      expect(markets.developedMarkets.valueInPercentage).toBeCloseTo(1);
      expect(markets[UNKNOWN_KEY].valueInPercentage).toBe(0);

      expect(marketsAdvanced.northAmerica.valueInBaseCurrency).toBe(1000);
      expect(marketsAdvanced[UNKNOWN_KEY].valueInBaseCurrency).toBe(0);
      expect(marketsAdvanced.northAmerica.valueInPercentage).toBeCloseTo(1);
      expect(marketsAdvanced[UNKNOWN_KEY].valueInPercentage).toBe(0);
    });

    it('should not produce NaN percentages when the portfolio only holds cash and cryptocurrencies', () => {
      const holdings = [
        {
          // BTC
          assetProfile: {
            assetSubClass: AssetSubClass.CRYPTOCURRENCY,
            countries: []
          },
          markets: {
            developedMarkets: 0,
            emergingMarkets: 0,
            otherMarkets: 0
          },
          marketsAdvanced: {
            asiaPacific: 0,
            emergingMarkets: 0,
            europe: 0,
            japan: 0,
            northAmerica: 0,
            otherMarkets: 0
          },
          valueInBaseCurrency: 500
        },
        {
          // Cash (USD)
          assetProfile: {
            assetSubClass: AssetSubClass.CASH,
            countries: []
          },
          markets: {
            developedMarkets: 0,
            emergingMarkets: 0,
            otherMarkets: 0
          },
          marketsAdvanced: {
            asiaPacific: 0,
            emergingMarkets: 0,
            europe: 0,
            japan: 0,
            northAmerica: 0,
            otherMarkets: 0
          },
          valueInBaseCurrency: 250
        }
      ];

      const { markets, marketsAdvanced } = getAggregatedMarkets(holdings);

      for (const bucket of Object.values(markets)) {
        expect(bucket.valueInBaseCurrency).toBe(0);
        expect(bucket.valueInPercentage).toBe(0);
      }

      for (const bucket of Object.values(marketsAdvanced)) {
        expect(bucket.valueInBaseCurrency).toBe(0);
        expect(bucket.valueInPercentage).toBe(0);
      }
    });
  });

  describe('getCashSymbolProfiles', () => {
    it('should use the exchange-rate data source so the symbol-profile join in getDetails matches the calculator positions', () => {
      jest
        .spyOn(dataProviderService, 'getDataSourceForExchangeRates')
        .mockReturnValue(DataSource.YAHOO);

      const cashDetails: CashDetails = {
        accounts: [
          {
            balance: 2000,
            comment: null,
            createdAt: parseRequiredDate('2024-01-01'),
            currency: 'USD',
            id: randomUUID(),
            name: 'USD',
            platformId: null,
            updatedAt: parseRequiredDate('2024-01-01'),
            userId: userDummyData.id
          }
        ],
        balanceInBaseCurrency: 1820
      };

      const assetProfiles = (
        portfolioService as unknown as {
          getCashSymbolProfiles: (
            aCashDetails: CashDetails
          ) => AssetProfileIdentifier[];
        }
      ).getCashSymbolProfiles(cashDetails);

      expect(assetProfiles).toHaveLength(1);
      expect(assetProfiles[0].dataSource).toBe(DataSource.YAHOO);
      expect(assetProfiles[0].symbol).toBe('USD');
    });
  });

  describe('getDetails', () => {
    const setUpCashOnlyPortfolio = ({
      baseCurrency = 'CHF',
      emergencyFund,
      quantity = 2000
    }: {
      baseCurrency?: string;
      emergencyFund?: number;
      quantity?: number;
    } = {}) => {
      const cashAccount: AccountWithBalance = {
        balance: 2000,
        comment: null,
        createdAt: parseRequiredDate('2024-01-01'),
        currency: 'USD',
        id: randomUUID(),
        name: 'USD',
        platformId: null,
        updatedAt: parseRequiredDate('2024-01-01'),
        userId: userDummyData.id
      };

      jest.spyOn(accountService, 'getCashDetails').mockResolvedValue({
        accounts: [cashAccount],
        balanceInBaseCurrency: 1820
      });

      jest
        .spyOn(activitiesService, 'getActivitiesForPortfolioCalculator')
        .mockResolvedValue({ activities: [], count: 0 });

      jest
        .spyOn(dataProviderService, 'getDataSourceForExchangeRates')
        .mockReturnValue(DataSource.YAHOO);

      jest
        .spyOn(symbolProfileService, 'getSymbolProfiles')
        .mockResolvedValue([]);

      jest.spyOn(userService, 'user').mockResolvedValue({
        accounts: [],
        activitiesCount: 0,
        dataProviderGhostfolioDailyRequests: 0,
        id: userDummyData.id,
        settings: {
          settings: {
            baseCurrency,
            emergencyFund
          }
        }
      } as unknown as Awaited<ReturnType<typeof userService.user>>);

      const usdPosition = {
        activitiesCount: 1,
        averageInvestment: new Big(0),
        averageInvestmentWithCurrencyEffect: new Big(0),
        averagePrice: new Big(1),
        currency: 'USD',
        dataSource: DataSource.YAHOO,
        dateOfFirstActivity: '2024-01-01',
        dividend: new Big(0),
        dividendInBaseCurrency: new Big(0),
        fee: new Big(0),
        feeInBaseCurrency: new Big(0),
        grossPerformance: new Big(0),
        grossPerformancePercentage: new Big(0),
        grossPerformancePercentageWithCurrencyEffect: new Big(0),
        grossPerformanceWithCurrencyEffect: new Big(0),
        investment: new Big(1820),
        investmentWithCurrencyEffect: new Big(1820),
        marketPrice: 1,
        marketPriceInBaseCurrency: 0.91,
        netPerformance: new Big(0),
        netPerformancePercentage: new Big(0),
        netPerformancePercentageWithCurrencyEffectMap: {},
        netPerformanceWithCurrencyEffectMap: {},
        quantity: new Big(quantity),
        symbol: 'USD',
        tags: [],
        valueInBaseCurrency: new Big(1820)
      };

      jest
        .spyOn(portfolioCalculatorFactory, 'createCalculator')
        .mockReturnValue({
          getSnapshot: jest.fn().mockResolvedValue({
            activitiesCount: 1,
            createdAt: parseRequiredDate('2024-01-01'),
            currentValueInBaseCurrency: new Big(1820),
            errors: [],
            hasErrors: false,
            historicalData: [],
            positions: [usdPosition],
            totalFeesWithCurrencyEffect: new Big(0),
            totalInterestWithCurrencyEffect: new Big(0),
            totalInvestment: new Big(1820),
            totalInvestmentWithCurrencyEffect: new Big(1820),
            totalLiabilitiesWithCurrencyEffect: new Big(0)
          })
        } as unknown as ReturnType<
          typeof portfolioCalculatorFactory.createCalculator
        >);

      jest
        .spyOn(
          portfolioService as unknown as {
            getValueOfAccountsAndPlatforms: () => Promise<{
              accounts: object;
              platforms: object;
            }>;
          },
          'getValueOfAccountsAndPlatforms'
        )
        .mockResolvedValue({ accounts: {}, platforms: {} });
    };

    it('should return cash holdings when the calculator emits cash positions with the exchange-rate data source', async () => {
      setUpCashOnlyPortfolio();

      const { holdings } = await portfolioService.getDetails({
        filters: [],
        userId: userDummyData.id
      });

      expect(holdings).toEqual([
        expect.objectContaining({
          assetProfile: expect.objectContaining({
            dataSource: DataSource.YAHOO,
            symbol: 'USD'
          })
        })
      ]);
    });

    it('should replace the existing cash holding instead of adding a second one when filtering by the emergency fund tag', async () => {
      setUpCashOnlyPortfolio({ baseCurrency: 'USD', emergencyFund: 1000 });

      const { holdings } = await portfolioService.getDetails({
        filters: [{ id: TAG_ID_EMERGENCY_FUND, type: 'TAG' }],
        userId: userDummyData.id
      });

      expect(holdings).toHaveLength(1);
      expect(holdings[0].assetProfile.symbol).toBe('USD');
      expect(holdings[0].valueInBaseCurrency).toBe(1000);
    });

    it('should include closed holdings when all holdings are requested', async () => {
      setUpCashOnlyPortfolio({ quantity: 0 });

      const { holdings } = await portfolioService.getDetails({
        filters: [],
        includeAllHoldings: true,
        userId: userDummyData.id
      });

      expect(holdings).toHaveLength(1);
      expect(holdings[0].quantity).toBe(0);
    });

    it.each([
      { holdingType: 'ACTIVE', quantity: 2000 },
      { holdingType: 'CLOSED', quantity: 0 }
    ])(
      'should return $holdingType holdings when the holding type is specified',
      async ({ holdingType, quantity }) => {
        setUpCashOnlyPortfolio({ quantity });

        const { holdings } = await portfolioService.getDetails({
          filters: [{ id: holdingType, type: 'HOLDING_TYPE' }],
          userId: userDummyData.id
        });

        expect(holdings).toHaveLength(1);
        expect(holdings[0].quantity).toBe(quantity);
      }
    );

    it('should remove the holding type only from the snapshot filters', async () => {
      setUpCashOnlyPortfolio({ quantity: 0 });

      await portfolioService.getDetails({
        filters: [
          { id: AssetClass.EQUITY, type: 'ASSET_CLASS' },
          { id: 'CLOSED', type: 'HOLDING_TYPE' }
        ],
        userId: userDummyData.id
      });

      expect(portfolioCalculatorFactory.createCalculator).toHaveBeenCalledWith(
        expect.objectContaining({
          filters: [{ id: AssetClass.EQUITY, type: 'ASSET_CLASS' }]
        })
      );
      expect(
        activitiesService.getActivitiesForPortfolioCalculator
      ).toHaveBeenCalledWith({
        filters: [{ id: AssetClass.EQUITY, type: 'ASSET_CLASS' }],
        userCurrency: 'CHF',
        userId: userDummyData.id
      });
    });

    it('should preserve performance percentages and omit valueInBaseCurrency in the holdings table when an exchange rate is missing', async () => {
      jest.spyOn(userService, 'user').mockResolvedValue(null);
      jest
        .spyOn(accountBalanceService, 'getAccountBalanceItems')
        .mockResolvedValue([]);
      jest
        .spyOn(activitiesService, 'getActivitiesForPortfolioCalculator')
        .mockResolvedValue({ activities: [], count: 0 });
      jest.spyOn(accountService, 'getAccounts').mockResolvedValue([]);
      jest.spyOn(accountService, 'getCashDetails').mockResolvedValue({
        accounts: [],
        balanceInBaseCurrency: 0
      });
      jest.spyOn(symbolProfileService, 'getSymbolProfiles').mockResolvedValue([
        {
          activitiesCount: 1,
          assetClass: AssetClass.EQUITY,
          assetSubClass: AssetSubClass.STOCK,
          countries: [],
          createdAt: new Date(),
          currency: 'EUR',
          dataSource: DataSource.YAHOO,
          holdings: [],
          id: 'nvda-id',
          isActive: true,
          name: 'NVIDIA',
          sectors: [],
          symbol: 'NVDA',
          updatedAt: new Date()
        }
      ]);

      const snapshot: PortfolioSnapshot = {
        activitiesCount: 1,
        createdAt: new Date(),
        currentValueInBaseCurrency: new Big(0),
        dividendYieldPercent: new Big(0),
        dividendYieldPercentWithCurrencyEffect: new Big(0),
        errors: [{ dataSource: DataSource.YAHOO, symbol: 'NVDA' }],
        hasErrors: true,
        historicalData: [],
        positions: [
          {
            activitiesCount: 1,
            averageInvestment: new Big(0),
            averageInvestmentWithCurrencyEffect: new Big(0),
            averagePrice: new Big(120),
            currency: 'EUR',
            dataSource: DataSource.YAHOO,
            dateOfFirstActivity: '2025-06-08',
            dividend: new Big(0),
            dividendInBaseCurrency: new Big(0),
            dividendYieldPercent: new Big(0),
            dividendYieldPercentWithCurrencyEffect: new Big(0),
            fee: new Big(5),
            feeInBaseCurrency: new Big(0),
            grossPerformance: new Big(0),
            grossPerformancePercentage: new Big(10).div(240),
            grossPerformancePercentageWithCurrencyEffect: new Big(10).div(240),
            grossPerformanceWithCurrencyEffect: new Big(0),
            hasMissingExchangeRate: true,
            investment: new Big(0),
            investmentWithCurrencyEffect: new Big(0),
            marketPrice: 125,
            marketPriceInBaseCurrency: 0,
            netPerformance: new Big(0),
            netPerformancePercentage: new Big(5).div(240),
            netPerformancePercentageWithCurrencyEffectMap: {
              max: new Big(5).div(240)
            },
            netPerformanceWithCurrencyEffectMap: {},
            quantity: new Big(2),
            symbol: 'NVDA',
            tags: [],
            valueInBaseCurrency: new Big(0)
          }
        ],
        totalCashInBaseCurrency: new Big(0),
        totalFeesWithCurrencyEffect: new Big(0),
        totalInterestWithCurrencyEffect: new Big(0),
        totalInvestment: new Big(0),
        totalInvestmentWithCurrencyEffect: new Big(0),
        totalLiabilitiesWithCurrencyEffect: new Big(0)
      };

      jest
        .spyOn(PortfolioCalculator.prototype, 'getSnapshot')
        .mockResolvedValue(snapshot);

      const { hasErrors, holdings, markets, marketsAdvanced } =
        await portfolioService.getDetails({
          filters: [],
          userId: userDummyData.id,
          withMarkets: true
        });

      expect(hasErrors).toBe(true);
      expect(holdings).toEqual([
        expect.objectContaining({
          allocationInPercentage: 0,
          netPerformance: 0,
          netPerformancePercent: 5 / 240,
          netPerformancePercentWithCurrencyEffect: 5 / 240,
          netPerformanceWithCurrencyEffect: 0,
          valueInBaseCurrency: undefined
        })
      ]);
      expect(markets?.developedMarkets.valueInPercentage).toBe(0);
      expect(marketsAdvanced?.northAmerica.valueInPercentage).toBe(0);
    });
  });

  describe('getHoldings', () => {
    const activeHolding = {
      assetProfile: {
        isin: 'US0378331005',
        name: 'Apple',
        symbol: 'AAPL'
      },
      quantity: 1
    };

    const closedHolding = {
      assetProfile: {
        isin: 'US5949181045',
        name: 'Microsoft',
        symbol: 'MSFT'
      },
      quantity: 0
    };

    beforeEach(() => {
      jest.spyOn(portfolioService, 'getDetails').mockResolvedValue({
        holdings: [activeHolding, closedHolding]
      } as unknown as Awaited<ReturnType<typeof portfolioService.getDetails>>);
    });

    it('should request all holdings when the holding type is not specified', async () => {
      const holdings = await portfolioService.getHoldings({
        dateRange: 'max',
        userId: userDummyData.id
      });

      expect(holdings).toEqual([activeHolding, closedHolding]);
      expect(portfolioService.getDetails).toHaveBeenCalledWith({
        dateRange: 'max',
        filters: undefined,
        includeAllHoldings: true,
        userId: userDummyData.id
      });
    });

    it('should find a closed holding when the holding type is not specified', async () => {
      const holdings = await portfolioService.getHoldings({
        dateRange: 'max',
        filters: [{ id: 'Microsoft', type: 'SEARCH_QUERY' }],
        userId: userDummyData.id
      });

      expect(holdings).toEqual([closedHolding]);
    });

    it.each(['ACTIVE', 'CLOSED'])(
      'should not request all holdings when the holding type is %s',
      async (holdingType) => {
        await portfolioService.getHoldings({
          dateRange: 'max',
          filters: [{ id: holdingType, type: 'HOLDING_TYPE' }],
          userId: userDummyData.id
        });

        expect(portfolioService.getDetails).toHaveBeenCalledWith({
          dateRange: 'max',
          filters: [{ id: holdingType, type: 'HOLDING_TYPE' }],
          includeAllHoldings: false,
          userId: userDummyData.id
        });
      }
    );
  });

  describe('getHolding', () => {
    const dataSource = DataSource.YAHOO;
    const symbol = 'AAPL';
    const includedActivity = {
      assetProfile: { dataSource, symbol },
      tags: []
    } as unknown as Activity;

    beforeEach(() => {
      jest.spyOn(userService, 'user').mockResolvedValue({
        id: userDummyData.id,
        settings: { settings: { baseCurrency: 'USD' } }
      } as unknown as Awaited<ReturnType<typeof userService.user>>);

      jest
        .spyOn(symbolProfileService, 'getSymbolProfiles')
        .mockResolvedValue([]);

      jest
        .spyOn(portfolioCalculatorFactory, 'createCalculator')
        .mockReturnValue({
          getHoldingBalancesByDate: jest.fn().mockReturnValue([]),
          getSnapshot: jest.fn().mockResolvedValue({ positions: [] })
        } as unknown as PortfolioCalculator);
    });

    it('keeps the cached path when the holding has included and excluded activities', async () => {
      const excludedActivity = {
        ...includedActivity,
        tags: [{ id: TAG_ID_EXCLUDE_FROM_ANALYSIS }]
      } as Activity;
      const getActivities = jest
        .spyOn(activitiesService, 'getActivitiesForPortfolioCalculator')
        .mockResolvedValueOnce({ activities: [includedActivity], count: 1 })
        .mockResolvedValue({
          activities: [includedActivity, excludedActivity],
          count: 2
        });

      await portfolioService.getHolding({
        dataSource,
        symbol,
        userId: userDummyData.id,
        withExcludedActivities: true
      });

      expect(getActivities).toHaveBeenCalledTimes(1);
      expect(getActivities).toHaveBeenCalledWith({
        userCurrency: 'USD',
        userId: userDummyData.id
      });
      expect(portfolioCalculatorFactory.createCalculator).toHaveBeenCalledWith(
        expect.objectContaining({
          activities: [includedActivity],
          filters: undefined,
          usePortfolioSnapshotCache: true
        })
      );
    });

    it.each([
      {
        account: { tags: [{ id: TAG_ID_EXCLUDE_FROM_ANALYSIS }] },
        name: 'account',
        tags: []
      },
      {
        account: { tags: [] },
        name: 'activity tag',
        tags: [{ id: TAG_ID_EXCLUDE_FROM_ANALYSIS }]
      }
    ])(
      'uses the direct path for a holding excluded by its $name',
      async ({ account, tags }) => {
        const excludedActivity = {
          ...includedActivity,
          account,
          tags
        } as Activity;

        const getActivities = jest
          .spyOn(activitiesService, 'getActivitiesForPortfolioCalculator')
          .mockResolvedValueOnce({ activities: [], count: 0 })
          .mockResolvedValueOnce({
            activities: [excludedActivity],
            count: 1
          });

        await portfolioService.getHolding({
          dataSource,
          symbol,
          userId: userDummyData.id,
          withExcludedActivities: true
        });

        expect(getActivities).toHaveBeenCalledTimes(2);
        expect(getActivities).toHaveBeenLastCalledWith({
          filters: [
            { id: dataSource, type: 'DATA_SOURCE' },
            { id: symbol, type: 'SYMBOL' }
          ],
          userCurrency: 'USD',
          userId: userDummyData.id,
          withExcludedAccountsAndActivities: true
        });
        expect(
          portfolioCalculatorFactory.createCalculator
        ).toHaveBeenCalledWith(
          expect.objectContaining({
            activities: [excludedActivity],
            filters: [
              { id: dataSource, type: 'DATA_SOURCE' },
              { id: symbol, type: 'SYMBOL' }
            ],
            usePortfolioSnapshotCache: false
          })
        );
      }
    );

    it('does not load excluded activities by default', async () => {
      const getActivities = jest
        .spyOn(activitiesService, 'getActivitiesForPortfolioCalculator')
        .mockResolvedValue({ activities: [], count: 0 });

      const holding = await portfolioService.getHolding({
        dataSource,
        symbol,
        userId: userDummyData.id
      });

      expect(holding).toBeUndefined();
      expect(getActivities).toHaveBeenCalledTimes(1);
      expect(
        portfolioCalculatorFactory.createCalculator
      ).not.toHaveBeenCalled();
    });

    function createHoldingPosition(
      overrides: Partial<PortfolioSnapshotHolding> = {}
    ): PortfolioSnapshotHolding {
      return {
        dataSource,
        symbol,
        activitiesCount: 1,
        averageInvestment: new Big(0),
        averageInvestmentWithCurrencyEffect: new Big(0),
        averagePrice: new Big(120),
        currency: 'EUR',
        dateOfFirstActivity: '2025-06-08',
        dividend: new Big(0),
        dividendInBaseCurrency: new Big(0),
        dividendYieldPercent: new Big(0),
        dividendYieldPercentWithCurrencyEffect: new Big(0),
        fee: new Big(5),
        feeInBaseCurrency: new Big(0),
        grossPerformance: null,
        grossPerformancePercentage: null,
        grossPerformancePercentageWithCurrencyEffect: null,
        grossPerformanceWithCurrencyEffect: null,
        investment: new Big(0),
        investmentWithCurrencyEffect: new Big(0),
        marketPrice: 125,
        marketPriceInBaseCurrency: 125,
        netPerformance: null,
        netPerformancePercentage: null,
        netPerformancePercentageWithCurrencyEffectMap: null,
        netPerformanceWithCurrencyEffectMap: null,
        quantity: new Big(2),
        tags: [],
        valueInBaseCurrency: new Big(250),
        ...overrides
      };
    }

    function setupHoldingMocks(position: PortfolioSnapshotHolding) {
      const snapshot: PortfolioSnapshot = {
        activitiesCount: position.activitiesCount,
        createdAt: new Date(),
        currentValueInBaseCurrency: position.valueInBaseCurrency,
        dividendYieldPercent: position.dividendYieldPercent,
        dividendYieldPercentWithCurrencyEffect:
          position.dividendYieldPercentWithCurrencyEffect,
        errors: [],
        hasErrors: Boolean(position.hasMissingExchangeRate),
        historicalData: [],
        positions: [position],
        totalCashInBaseCurrency: new Big(0),
        totalFeesWithCurrencyEffect: position.feeInBaseCurrency,
        totalInterestWithCurrencyEffect: new Big(0),
        totalInvestment: position.investment,
        totalInvestmentWithCurrencyEffect:
          position.investmentWithCurrencyEffect,
        totalLiabilitiesWithCurrencyEffect: new Big(0)
      };

      jest.spyOn(userService, 'user').mockResolvedValue(null);

      jest
        .spyOn(activitiesService, 'getActivitiesForPortfolioCalculator')
        .mockResolvedValue({
          activities: [
            {
              ...includedActivity,
              date: parseRequiredDate('2025-06-08'),
              feeInAssetProfileCurrency: position.fee.toNumber(),
              feeInBaseCurrency: position.feeInBaseCurrency.toNumber(),
              quantity: position.quantity.toNumber(),
              type: 'BUY',
              unitPriceInAssetProfileCurrency: position.averagePrice.toNumber()
            }
          ],
          count: 1
        });

      const dataProvider: DataProviderInterface = {
        canHandle: () => true,
        getAssetProfile: async () => undefined,
        getDataProviderInfo: () => ({ isPremium: false }),
        getDividends: async () => ({}),
        getHistorical: async () => ({}),
        getName: () => dataSource,
        getQuotes: async () => ({}),
        getTestSymbol: () => undefined,
        search: async () => ({ items: [] })
      };

      jest.spyOn(dataProviderService, 'getHistorical').mockResolvedValue({});
      jest
        .spyOn(dataProviderService, 'getDataProvider')
        .mockReturnValue(dataProvider);

      jest.spyOn(portfolioCalculatorFactory, 'createCalculator').mockRestore();
      jest
        .spyOn(PortfolioCalculator.prototype, 'getHoldingBalancesByDate')
        .mockReturnValue([]);
      jest
        .spyOn(PortfolioCalculator.prototype, 'getSnapshot')
        .mockResolvedValue(snapshot);
    }

    it('omits base-currency and performance values when the holding has a missing exchange rate', async () => {
      setupHoldingMocks(
        createHoldingPosition({
          dividendInBaseCurrency: new Big(10),
          dividendYieldPercent: new Big(0.01),
          dividendYieldPercentWithCurrencyEffect: new Big(0.01),
          fee: new Big(5),
          feeInBaseCurrency: new Big(5),
          grossPerformance: new Big(10),
          grossPerformancePercentage: new Big(0.04),
          grossPerformancePercentageWithCurrencyEffect: new Big(0.04),
          grossPerformanceWithCurrencyEffect: new Big(10),
          hasMissingExchangeRate: true,
          investmentWithCurrencyEffect: new Big(240),
          netPerformance: new Big(5),
          netPerformancePercentage: new Big(0.02),
          netPerformancePercentageWithCurrencyEffectMap: {
            max: new Big(0.02)
          },
          netPerformanceWithCurrencyEffectMap: {
            max: new Big(5)
          }
        })
      );

      const holding = await portfolioService.getHolding({
        dataSource,
        symbol,
        userId: userDummyData.id
      });

      expect(holding).toMatchObject({
        averagePrice: 120,
        dividendInBaseCurrency: undefined,
        dividendYieldPercent: undefined,
        dividendYieldPercentWithCurrencyEffect: undefined,
        feeInBaseCurrency: undefined,
        grossPerformance: undefined,
        grossPerformancePercent: undefined,
        grossPerformancePercentWithCurrencyEffect: undefined,
        grossPerformanceWithCurrencyEffect: undefined,
        investmentInBaseCurrencyWithCurrencyEffect: undefined,
        marketPrice: 125,
        netPerformance: undefined,
        netPerformancePercent: undefined,
        netPerformancePercentWithCurrencyEffect: undefined,
        netPerformanceWithCurrencyEffect: undefined,
        quantity: 2,
        value: undefined
      });
    });

    it('omits feeInBaseCurrency even when fee is zero if exchange rate is missing', async () => {
      setupHoldingMocks(
        createHoldingPosition({
          fee: new Big(0),
          hasMissingExchangeRate: true
        })
      );

      const holding = await portfolioService.getHolding({
        dataSource,
        symbol,
        userId: userDummyData.id
      });

      expect(holding?.feeInBaseCurrency).toBeUndefined();
      expect(holding?.value).toBeUndefined();
    });

    it('returns value from valueInBaseCurrency when exchange rate is available', async () => {
      setupHoldingMocks(
        createHoldingPosition({
          dividendInBaseCurrency: new Big(10),
          dividendYieldPercent: new Big(0.01),
          dividendYieldPercentWithCurrencyEffect: new Big(0.01),
          fee: new Big(5),
          feeInBaseCurrency: new Big(5.5),
          grossPerformance: new Big(15),
          grossPerformancePercentage: new Big(0.04),
          grossPerformancePercentageWithCurrencyEffect: new Big(0.04),
          grossPerformanceWithCurrencyEffect: new Big(15),
          investmentWithCurrencyEffect: new Big(264),
          netPerformance: new Big(9.5),
          netPerformancePercentage: new Big(0.02),
          netPerformancePercentageWithCurrencyEffectMap: {
            max: new Big(0.02)
          },
          netPerformanceWithCurrencyEffectMap: {
            max: new Big(9.5)
          },
          valueInBaseCurrency: new Big(275)
        })
      );

      const holding = await portfolioService.getHolding({
        dataSource,
        symbol,
        userId: userDummyData.id
      });

      expect(holding).toMatchObject({
        dividendInBaseCurrency: 10,
        feeInBaseCurrency: 5.5,
        investmentInBaseCurrencyWithCurrencyEffect: 264,
        value: 275
      });
    });
  });

  describe('getInvestments', () => {
    afterEach(() => {
      jest.useRealTimers();
    });

    it.each(['2025', 'ytd'] as DateRange[])(
      'should exclude the investment of the start date of the date range %s',
      async (dateRange) => {
        jest
          .useFakeTimers()
          .setSystemTime(parseRequiredDate('2025-06-15').getTime());

        jest
          .spyOn(activitiesService, 'getActivitiesForPortfolioCalculator')
          .mockResolvedValue({ activities: [{} as Activity], count: 1 });

        jest
          .spyOn(portfolioCalculatorFactory, 'createCalculator')
          .mockReturnValue({
            getSnapshot: jest.fn().mockResolvedValue({
              historicalData: [
                { date: '2024-12-31', investmentValueWithCurrencyEffect: 100 },
                { date: '2025-01-01', investmentValueWithCurrencyEffect: 200 }
              ]
            })
          } as unknown as PortfolioCalculator);

        jest.spyOn(userService, 'user').mockResolvedValue({
          id: userDummyData.id,
          settings: {
            settings: {
              baseCurrency: 'CHF'
            }
          }
        } as unknown as Awaited<ReturnType<typeof userService.user>>);

        const { investments } = await portfolioService.getInvestments({
          dateRange,
          userId: userDummyData.id
        });

        expect(investments).toEqual([{ date: '2025-01-01', investment: 200 }]);
      }
    );
  });

  describe('getPerformance', () => {
    let getPerformanceOfCalculator: jest.Mock;

    beforeEach(() => {
      jest
        .useFakeTimers()
        .setSystemTime(parseRequiredDate('2025-06-15').getTime());

      getPerformanceOfCalculator = jest.fn();

      jest
        .spyOn(accountBalanceService, 'getAccountBalanceItems')
        .mockResolvedValue([]);

      jest
        .spyOn(activitiesService, 'getActivitiesForPortfolioCalculator')
        .mockResolvedValue({ activities: [{} as Activity], count: 1 });

      jest
        .spyOn(portfolioCalculatorFactory, 'createCalculator')
        .mockReturnValue({
          getPerformance: getPerformanceOfCalculator,
          getSnapshot: jest.fn().mockResolvedValue({
            errors: [],
            hasErrors: false,
            historicalData: [{ date: '2023-03-01' }]
          })
        } as unknown as PortfolioCalculator);

      jest.spyOn(userService, 'user').mockResolvedValue({
        id: userDummyData.id,
        settings: {
          settings: {
            baseCurrency: 'CHF'
          }
        }
      } as unknown as Awaited<ReturnType<typeof userService.user>>);
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('should return the chart of the date range without a group', async () => {
      getPerformanceOfCalculator.mockResolvedValueOnce({
        chart: [
          { date: '2023-03-01', netPerformance: 0 },
          { date: '2025-06-15', netPerformance: 600 }
        ]
      });

      const { chart, dateOfFirstActivity, performance } =
        await portfolioService.getPerformance({
          dateRange: 'max',
          userId: userDummyData.id
        });

      expect(getPerformanceOfCalculator).toHaveBeenCalledTimes(1);
      expect(getPerformanceOfCalculator).toHaveBeenCalledWith({
        end: endOfDay(parseRequiredDate('2025-06-15')),
        start: new Date(0)
      });
      expect(chart).toEqual([
        { date: '2023-03-01', netPerformance: 0 },
        { date: '2025-06-15', netPerformance: 600 }
      ]);
      expect(dateOfFirstActivity).toEqual(parseRequiredDate('2023-03-01'));
      expect(performance.netPerformance).toBe(600);
    });

    it('should return one chart item per calendar year since the first activity when grouped by year', async () => {
      getPerformanceOfCalculator
        .mockResolvedValueOnce({
          chart: [
            { date: '2023-03-01', netPerformance: 0 },
            { date: '2023-12-31', netPerformance: 100 },
            { date: '2024-12-31', netPerformance: 300 },
            { date: '2025-06-15', netPerformance: 600 }
          ]
        })
        .mockResolvedValueOnce({
          chart: [
            { date: '2023-03-01', netPerformance: 0 },
            { date: '2023-12-31', netPerformance: 100 }
          ]
        })
        .mockResolvedValueOnce({
          chart: [
            { date: '2023-12-31', netPerformance: 0 },
            { date: '2024-12-31', netPerformance: 200 }
          ]
        })
        .mockResolvedValueOnce({
          chart: [
            { date: '2024-12-31', netPerformance: 0 },
            { date: '2025-06-15', netPerformance: 300 }
          ]
        });

      const { chart, performance } = await portfolioService.getPerformance({
        dateRange: 'max',
        groupBy: 'year',
        userId: userDummyData.id
      });

      expect(getPerformanceOfCalculator).toHaveBeenCalledTimes(4);
      expect(getPerformanceOfCalculator).toHaveBeenNthCalledWith(2, {
        end: endOfDay(parseRequiredDate('2023-12-31')),
        start: new Date(0)
      });
      expect(getPerformanceOfCalculator).toHaveBeenNthCalledWith(3, {
        end: endOfDay(parseRequiredDate('2024-12-31')),
        start: endOfDay(parseRequiredDate('2023-12-31'))
      });
      expect(getPerformanceOfCalculator).toHaveBeenNthCalledWith(4, {
        end: endOfDay(parseRequiredDate('2025-06-15')),
        start: endOfDay(parseRequiredDate('2024-12-31'))
      });
      expect(chart).toEqual([
        {
          date: '2023-01-01',
          investmentValueWithCurrencyEffect: 0,
          netPerformance: 100
        },
        {
          date: '2024-01-01',
          investmentValueWithCurrencyEffect: 0,
          netPerformance: 200
        },
        {
          date: '2025-01-01',
          investmentValueWithCurrencyEffect: 0,
          netPerformance: 300
        }
      ]);
      expect(performance.netPerformance).toBe(600);
    });

    it('should return the same chart item for a calendar year as for its date range when grouped by year', async () => {
      getPerformanceOfCalculator
        .mockResolvedValueOnce({
          chart: [
            { date: '2023-12-31', netPerformance: 0 },
            { date: '2024-12-31', netPerformance: 200 }
          ]
        })
        .mockResolvedValueOnce({
          chart: [
            { date: '2023-12-31', netPerformance: 0 },
            { date: '2024-12-31', netPerformance: 200 }
          ]
        });

      const { chart, performance } = await portfolioService.getPerformance({
        dateRange: '2024',
        groupBy: 'year',
        userId: userDummyData.id
      });

      expect(getPerformanceOfCalculator).toHaveBeenCalledTimes(2);
      expect(getPerformanceOfCalculator).toHaveBeenNthCalledWith(
        2,
        getPerformanceOfCalculator.mock.calls[0][0]
      );
      expect(chart).toEqual([
        {
          date: '2024-01-01',
          investmentValueWithCurrencyEffect: 0,
          netPerformance: 200
        }
      ]);
      expect(performance.netPerformance).toBe(200);
    });

    it('should clip the first calendar year to the date range when grouped by year', async () => {
      getPerformanceOfCalculator
        .mockResolvedValueOnce({
          chart: [
            { date: '2024-06-15', netPerformance: 0 },
            { date: '2024-12-31', netPerformance: 100 },
            { date: '2025-06-15', netPerformance: 300 }
          ]
        })
        .mockResolvedValueOnce({
          chart: [
            { date: '2024-06-15', netPerformance: 0 },
            { date: '2024-12-31', netPerformance: 100 }
          ]
        })
        .mockResolvedValueOnce({
          chart: [
            { date: '2024-12-31', netPerformance: 0 },
            { date: '2025-06-15', netPerformance: 200 }
          ]
        });

      const { chart, performance } = await portfolioService.getPerformance({
        dateRange: '1y',
        groupBy: 'year',
        userId: userDummyData.id
      });

      expect(getPerformanceOfCalculator).toHaveBeenCalledTimes(3);
      expect(getPerformanceOfCalculator).toHaveBeenNthCalledWith(2, {
        end: endOfDay(parseRequiredDate('2024-12-31')),
        start: parseRequiredDate('2024-06-15')
      });
      expect(getPerformanceOfCalculator).toHaveBeenNthCalledWith(3, {
        end: endOfDay(parseRequiredDate('2025-06-15')),
        start: endOfDay(parseRequiredDate('2024-12-31'))
      });
      expect(chart).toEqual([
        {
          date: '2024-01-01',
          investmentValueWithCurrencyEffect: 0,
          netPerformance: 100
        },
        {
          date: '2025-01-01',
          investmentValueWithCurrencyEffect: 0,
          netPerformance: 200
        }
      ]);
      expect(performance.netPerformance).toBe(300);
    });

    it('should start the first calendar year at the start date of the date range on 1 January when grouped by year', async () => {
      jest.setSystemTime(parseRequiredDate('2026-01-01').getTime());

      getPerformanceOfCalculator
        .mockResolvedValueOnce({
          chart: [
            { date: '2025-01-01', netPerformance: 0 },
            { date: '2025-12-31', netPerformance: 100 },
            { date: '2026-01-01', netPerformance: 150 }
          ]
        })
        .mockResolvedValueOnce({
          chart: [
            { date: '2025-01-01', netPerformance: 0 },
            { date: '2025-12-31', netPerformance: 100 }
          ]
        })
        .mockResolvedValueOnce({
          chart: [
            { date: '2025-12-31', netPerformance: 0 },
            { date: '2026-01-01', netPerformance: 50 }
          ]
        });

      const { chart } = await portfolioService.getPerformance({
        dateRange: '1y',
        groupBy: 'year',
        userId: userDummyData.id
      });

      expect(getPerformanceOfCalculator).toHaveBeenCalledTimes(3);
      expect(getPerformanceOfCalculator).toHaveBeenNthCalledWith(1, {
        end: endOfDay(parseRequiredDate('2026-01-01')),
        start: parseRequiredDate('2025-01-01')
      });
      expect(getPerformanceOfCalculator).toHaveBeenNthCalledWith(2, {
        end: endOfDay(parseRequiredDate('2025-12-31')),
        start: parseRequiredDate('2025-01-01')
      });
      expect(getPerformanceOfCalculator).toHaveBeenNthCalledWith(3, {
        end: endOfDay(parseRequiredDate('2026-01-01')),
        start: endOfDay(parseRequiredDate('2025-12-31'))
      });
      expect(chart).toEqual([
        {
          date: '2025-01-01',
          investmentValueWithCurrencyEffect: 0,
          netPerformance: 100
        },
        {
          date: '2026-01-01',
          investmentValueWithCurrencyEffect: 0,
          netPerformance: 50
        }
      ]);
    });

    it('should add up the investment of each calendar year when grouped by year', async () => {
      getPerformanceOfCalculator
        .mockResolvedValueOnce({
          chart: [
            { date: '2023-12-31', investmentValueWithCurrencyEffect: 0 },
            { date: '2024-03-01', investmentValueWithCurrencyEffect: 1000 },
            { date: '2024-12-31', investmentValueWithCurrencyEffect: 300 },
            { date: '2025-06-15', investmentValueWithCurrencyEffect: 200 }
          ]
        })
        .mockResolvedValueOnce({
          chart: [
            { date: '2023-12-31', investmentValueWithCurrencyEffect: 0 },
            { date: '2024-03-01', investmentValueWithCurrencyEffect: 1000 },
            { date: '2024-12-31', investmentValueWithCurrencyEffect: 300 }
          ]
        })
        .mockResolvedValueOnce({
          chart: [
            { date: '2024-12-31', investmentValueWithCurrencyEffect: 300 },
            { date: '2025-06-15', investmentValueWithCurrencyEffect: 200 }
          ]
        });

      const { chart } = await portfolioService.getPerformance({
        dateRange: 'max',
        groupBy: 'year',
        userId: userDummyData.id
      });

      expect(chart).toEqual([
        { date: '2024-01-01', investmentValueWithCurrencyEffect: 1300 },
        { date: '2025-01-01', investmentValueWithCurrencyEffect: 200 }
      ]);
    });

    describe('with an empty chart of the date range', () => {
      const historicalData = [
        { date: '2023-03-01' },
        {
          date: '2025-06-12',
          dividendInBaseCurrency: 50,
          netPerformance: 600,
          netPerformanceInPercentage: 0.6,
          netPerformanceInPercentageWithCurrencyEffect: 0.5,
          netPerformanceWithCurrencyEffect: 500,
          netWorth: 2000,
          totalInvestment: 1000,
          totalInvestmentValueWithCurrencyEffect: 1100,
          valueWithCurrencyEffect: 1600
        }
      ];

      beforeEach(() => {
        getPerformanceOfCalculator.mockResolvedValueOnce({ chart: [] });

        jest
          .spyOn(portfolioCalculatorFactory, 'createCalculator')
          .mockReturnValue({
            getPerformance: getPerformanceOfCalculator,
            getSnapshot: jest.fn().mockResolvedValue({
              historicalData,
              errors: [],
              hasErrors: false
            })
          } as unknown as PortfolioCalculator);
      });

      it('should return the latest values of the portfolio snapshot without any performance when the portfolio snapshot ends before the date range', async () => {
        const { chart, performance } = await portfolioService.getPerformance({
          dateRange: '1d',
          userId: userDummyData.id
        });

        expect(chart).toEqual([]);
        expect(performance).toEqual({
          currentNetWorth: 2000,
          currentValueInBaseCurrency: 1600,
          dividendInBaseCurrency: 0,
          dividendPercentageWithCurrencyEffect: 0,
          netPerformance: 0,
          netPerformancePercentage: 0,
          netPerformancePercentageWithCurrencyEffect: 0,
          netPerformanceWithCurrencyEffect: 0,
          totalInvestment: 1000,
          totalInvestmentValueWithCurrencyEffect: 1100
        });
      });

      it('should return no values when the portfolio snapshot ends after the date range', async () => {
        const { chart, performance } = await portfolioService.getPerformance({
          dateRange: '2022',
          userId: userDummyData.id
        });

        expect(chart).toEqual([]);
        expect(performance).toEqual({
          currentNetWorth: 0,
          currentValueInBaseCurrency: 0,
          dividendInBaseCurrency: 0,
          dividendPercentageWithCurrencyEffect: 0,
          netPerformance: 0,
          netPerformancePercentage: 0,
          netPerformancePercentageWithCurrencyEffect: 0,
          netPerformanceWithCurrencyEffect: 0,
          totalInvestment: 0,
          totalInvestmentValueWithCurrencyEffect: 0
        });
      });
    });
  });

  describe('getSummary', () => {
    const getSummary = (args: object) => {
      return (
        portfolioService as unknown as {
          getSummary: (aArgs: object) => Promise<PortfolioSummary>;
        }
      ).getSummary(args);
    };

    function createExcludedActivity({
      currency = 'CHF',
      quantity,
      symbol,
      type,
      unitPrice
    }: Pick<Activity, 'quantity' | 'type' | 'unitPrice'> & {
      currency?: string;
      symbol: string;
    }) {
      return {
        currency,
        quantity,
        type,
        unitPrice,
        account: { tags: [{ id: TAG_ID_EXCLUDE_FROM_ANALYSIS }] },
        assetProfile: { currency, symbol, dataSource: DataSource.YAHOO },
        tags: []
      } as unknown as Activity;
    }

    function createPortfolioCalculator(
      errors: PortfolioSnapshot['errors'] = []
    ) {
      return {
        getFeesInBaseCurrency: jest.fn().mockResolvedValue(new Big(0)),
        getInterestInBaseCurrency: jest.fn().mockResolvedValue(new Big(0)),
        getLiabilitiesInBaseCurrency: jest.fn().mockResolvedValue(new Big(0)),
        getSnapshot: jest.fn().mockResolvedValue({
          errors,
          currentValueInBaseCurrency: new Big(3000),
          dividendYieldPercent: new Big(0),
          dividendYieldPercentWithCurrencyEffect: new Big(0),
          totalCashInBaseCurrency: new Big(1000),
          totalInvestment: new Big(2000),
          totalInvestmentWithCurrencyEffect: new Big(2000)
        }),
        getStartDate: jest.fn().mockReturnValue(parseRequiredDate('2024-01-01'))
      } as unknown as PortfolioCalculator;
    }

    beforeEach(() => {
      jest
        .spyOn(activitiesService, 'getActivitiesForPortfolioCalculator')
        .mockResolvedValue({ activities: [], count: 0 });

      jest
        .spyOn(exchangeRateDataService, 'toCurrency')
        .mockImplementation((aValue) => aValue);

      jest.spyOn(portfolioService, 'getPerformance').mockResolvedValue({
        performance: {
          currentValueInBaseCurrency: 3000,
          dividendInBaseCurrency: 50,
          netPerformance: 500,
          netPerformancePercentage: 0.2,
          netPerformancePercentageWithCurrencyEffect: 0.2,
          netPerformanceWithCurrencyEffect: 500
        }
      } as Awaited<ReturnType<typeof portfolioService.getPerformance>>);

      jest.spyOn(userService, 'user').mockResolvedValue({
        id: userDummyData.id,
        settings: {
          settings: {
            baseCurrency: 'CHF'
          }
        }
      } as unknown as Awaited<ReturnType<typeof userService.user>>);
    });

    it('should derive the cash and net worth from the account balance when there are no excluded accounts, no emergency fund and no liabilities', async () => {
      jest.spyOn(accountService, 'getCashDetails').mockResolvedValue({
        accounts: [],
        balanceInBaseCurrency: 1000
      });

      const portfolioCalculator = createPortfolioCalculator();

      const summary = await getSummary({
        portfolioCalculator,
        balanceInBaseCurrency: 1000,
        emergencyFundHoldingsValueInBaseCurrency: 0,
        filteredValueInBaseCurrency: new Big(3000),
        userCurrency: 'CHF',
        userId: userDummyData.id
      });

      expect(summary.cash).toBe(1000);
      expect(summary.dividendInBaseCurrency).toBe(50);
      expect(summary.emergencyFund.total).toBe(0);
      expect(summary.excludedAccountsAndActivities).toBe(0);
      expect(summary.totalAssetsInBaseCurrency).toBe(3000);
      expect(summary.totalValueInBaseCurrency).toBe(3000);
    });

    it('should value the open holdings of excluded accounts at the current market price', async () => {
      jest.spyOn(accountService, 'getCashDetails').mockResolvedValue({
        accounts: [],
        balanceInBaseCurrency: 1500
      });

      jest
        .spyOn(activitiesService, 'getActivitiesForPortfolioCalculator')
        .mockResolvedValue({
          activities: [
            createExcludedActivity({
              quantity: 10,
              symbol: 'AAPL',
              type: 'BUY',
              unitPrice: 100
            }),
            createExcludedActivity({
              quantity: 4,
              symbol: 'AAPL',
              type: 'SELL',
              unitPrice: 150
            }),
            createExcludedActivity({
              quantity: 5,
              symbol: 'MSFT',
              type: 'BUY',
              unitPrice: 100
            }),
            createExcludedActivity({
              quantity: 5,
              symbol: 'MSFT',
              type: 'SELL',
              unitPrice: 120
            })
          ],
          count: 4
        });

      const getValues = jest
        .spyOn(currentRateService, 'getValues')
        .mockResolvedValue({
          dataProviderInfos: [],
          errors: [],
          values: [
            {
              dataSource: DataSource.YAHOO,
              date: new Date(),
              marketPrice: 200,
              symbol: 'AAPL'
            }
          ]
        });

      const summary = await getSummary({
        balanceInBaseCurrency: 1000,
        emergencyFundHoldingsValueInBaseCurrency: 0,
        filteredValueInBaseCurrency: new Big(3000),
        portfolioCalculator: createPortfolioCalculator(),
        userCurrency: 'CHF',
        userId: userDummyData.id
      });

      // The closed holding (MSFT) does not need a market price
      expect(getValues).toHaveBeenCalledWith(
        expect.objectContaining({
          assetProfileIdentifiersWithQuotes: [
            { dataSource: DataSource.YAHOO, symbol: 'AAPL' }
          ],
          dataGatheringItems: [{ dataSource: DataSource.YAHOO, symbol: 'AAPL' }]
        })
      );

      // 500 (balance of excluded accounts) + 6 * 200 (AAPL) + 0 (MSFT)
      expect(summary.excludedAccountsAndActivities).toBe(1700);
      expect(summary.totalValueInBaseCurrency).toBe(4700);
    });

    it('should convert the market value of an excluded holding from the currency of the asset profile to the user currency', async () => {
      jest.spyOn(accountService, 'getCashDetails').mockResolvedValue({
        accounts: [],
        balanceInBaseCurrency: 1000
      });

      jest
        .spyOn(activitiesService, 'getActivitiesForPortfolioCalculator')
        .mockResolvedValue({
          activities: [
            createExcludedActivity({
              currency: 'USD',
              quantity: 10,
              symbol: 'AAPL',
              type: 'BUY',
              unitPrice: 100
            }),
            createExcludedActivity({
              currency: 'USD',
              quantity: 4,
              symbol: 'AAPL',
              type: 'SELL',
              unitPrice: 150
            })
          ],
          count: 2
        });

      jest.spyOn(currentRateService, 'getValues').mockResolvedValue({
        dataProviderInfos: [],
        errors: [],
        values: [
          {
            dataSource: DataSource.YAHOO,
            date: new Date(),
            marketPrice: 200,
            symbol: 'AAPL'
          }
        ]
      });

      jest
        .spyOn(exchangeRateDataService, 'toCurrency')
        .mockImplementation((aValue, aFromCurrency, aToCurrency) => {
          return aFromCurrency === 'USD' && aToCurrency === 'CHF'
            ? aValue * 0.8
            : aValue;
        });

      const summary = await getSummary({
        balanceInBaseCurrency: 1000,
        emergencyFundHoldingsValueInBaseCurrency: 0,
        filteredValueInBaseCurrency: new Big(3000),
        portfolioCalculator: createPortfolioCalculator(),
        userCurrency: 'CHF',
        userId: userDummyData.id
      });

      // 6 * 200 USD (AAPL) * 0.8 (USDCHF)
      expect(summary.excludedAccountsAndActivities).toBe(960);
      expect(summary.totalValueInBaseCurrency).toBe(3960);
    });

    it('should fall back to the unit price of the latest activity of an excluded holding without a market price', async () => {
      jest.spyOn(accountService, 'getCashDetails').mockResolvedValue({
        accounts: [],
        balanceInBaseCurrency: 1000
      });

      jest
        .spyOn(activitiesService, 'getActivitiesForPortfolioCalculator')
        .mockResolvedValue({
          activities: [
            createExcludedActivity({
              quantity: 10,
              symbol: 'AAPL',
              type: 'BUY',
              unitPrice: 100
            }),
            createExcludedActivity({
              quantity: 4,
              symbol: 'AAPL',
              type: 'SELL',
              unitPrice: 150
            })
          ],
          count: 2
        });

      jest.spyOn(currentRateService, 'getValues').mockResolvedValue({
        dataProviderInfos: [],
        errors: [],
        values: []
      });

      const summary = await getSummary({
        balanceInBaseCurrency: 1000,
        emergencyFundHoldingsValueInBaseCurrency: 0,
        filteredValueInBaseCurrency: new Big(3000),
        portfolioCalculator: createPortfolioCalculator(),
        userCurrency: 'CHF',
        userId: userDummyData.id
      });

      // 6 * 150 (unit price of the latest activity)
      expect(summary.excludedAccountsAndActivities).toBe(900);
      expect(summary.totalValueInBaseCurrency).toBe(3900);
    });

    it('should omit buying power when cash has missing exchange rates', async () => {
      jest.spyOn(userService, 'user').mockResolvedValue({
        id: userDummyData.id,
        settings: {
          settings: {
            baseCurrency: 'EUR',
            emergencyFund: 5000
          }
        }
      } as unknown as Awaited<ReturnType<typeof userService.user>>);

      jest.spyOn(accountService, 'getCashDetails').mockResolvedValue({
        accounts: [],
        balanceInBaseCurrency: 0,
        hasErrors: true
      });

      const summary = await getSummary({
        balanceInBaseCurrency: 0,
        emergencyFundHoldingsValueInBaseCurrency: 0,
        filteredValueInBaseCurrency: new Big(3000),
        hasCashErrors: true,
        portfolioCalculator: createPortfolioCalculator(),
        userCurrency: 'EUR',
        userId: userDummyData.id
      });

      expect(summary.cash).toBeUndefined();
      expect(summary.hasMissingExchangeRates).toBe(true);
    });

    it('should flag hasMissingExchangeRates when an excluded holding has no exchange rate', async () => {
      jest.spyOn(accountService, 'getCashDetails').mockResolvedValue({
        accounts: [],
        balanceInBaseCurrency: 1000,
        hasErrors: false
      });

      jest
        .spyOn(activitiesService, 'getActivitiesForPortfolioCalculator')
        .mockResolvedValue({
          activities: [
            createExcludedActivity({
              currency: 'USD',
              quantity: 2,
              symbol: 'NVDA',
              type: 'BUY',
              unitPrice: 120
            })
          ],
          count: 1
        });

      jest.spyOn(currentRateService, 'getValues').mockResolvedValue({
        dataProviderInfos: [],
        errors: [],
        values: []
      });

      jest
        .spyOn(exchangeRateDataService, 'toCurrency')
        .mockReturnValue(undefined);

      const summary = await getSummary({
        balanceInBaseCurrency: 1000,
        emergencyFundHoldingsValueInBaseCurrency: 0,
        filteredValueInBaseCurrency: new Big(3000),
        portfolioCalculator: createPortfolioCalculator(),
        userCurrency: 'CHF',
        userId: userDummyData.id
      });

      expect(summary.excludedAccountsAndActivities).toBe(0);
      expect(summary.hasMissingExchangeRates).toBe(true);
    });

    it('should flag hasMissingExchangeRates when the snapshot has a missing exchange rate error', async () => {
      jest.spyOn(accountService, 'getCashDetails').mockResolvedValue({
        accounts: [],
        balanceInBaseCurrency: 1000,
        hasErrors: false
      });

      const summary = await getSummary({
        balanceInBaseCurrency: 1000,
        emergencyFundHoldingsValueInBaseCurrency: 0,
        filteredValueInBaseCurrency: new Big(3000),
        portfolioCalculator: createPortfolioCalculator([
          {
            currency: 'USD',
            dataSource: DataSource.MANUAL,
            reason: 'MISSING_EXCHANGE_RATE',
            symbol: 'mortgage-id'
          }
        ]),
        userCurrency: 'CHF',
        userId: userDummyData.id
      });

      expect(summary.hasMissingExchangeRates).toBe(true);
    });
  });

  describe('getReport', () => {
    it('fails EmergencyFundCoverage when cash has no exchange rate and summary.cash is undefined', async () => {
      jest.spyOn(userService, 'user').mockResolvedValue({
        id: userDummyData.id,
        settings: {
          settings: {
            baseCurrency: 'EUR',
            emergencyFund: 5000
          }
        }
      } as unknown as Awaited<ReturnType<typeof userService.user>>);

      jest.spyOn(portfolioService, 'getDetails').mockResolvedValue({
        accounts: {},
        createdAt: new Date(),
        hasErrors: true,
        holdings: [],
        platforms: {},
        summary: {
          activityCount: 0,
          annualizedPerformancePercent: 0,
          annualizedPerformancePercentWithCurrencyEffect: 0,
          cash: undefined,
          currentNetWorth: 0,
          currentValueInBaseCurrency: 0,
          dividendInBaseCurrency: 0,
          dividendPercentageWithCurrencyEffect: 0,
          dividendYieldPercent: 0,
          dividendYieldPercentWithCurrencyEffect: 0,
          emergencyFund: {
            assets: 0,
            cash: 5000,
            total: 5000
          },
          excludedAccountsAndActivities: 0,
          fees: 0,
          fireWealth: {
            today: {
              valueInBaseCurrency: 0
            }
          },
          grossPerformance: 0,
          grossPerformanceWithCurrencyEffect: 0,
          interestInBaseCurrency: 0,
          liabilitiesInBaseCurrency: 0,
          netPerformance: 0,
          netPerformancePercentage: 0,
          netPerformancePercentageWithCurrencyEffect: 0,
          netPerformanceWithCurrencyEffect: 0,
          totalAssetsInBaseCurrency: 0,
          totalBuy: 0,
          totalCashInBaseCurrency: 0,
          totalInvestment: 0,
          totalInvestmentValueWithCurrencyEffect: 0,
          totalSell: 0,
          totalValueInBaseCurrency: 0
        }
      });

      const report = await portfolioService.getReport({
        userId: userDummyData.id
      });

      const emergencyFundCategory = report.xRay.categories.find(({ key }) => {
        return key === 'emergencyFund';
      });
      const coverageRule = emergencyFundCategory?.rules?.find(({ key }) => {
        return key === 'EmergencyFundCoverage';
      });

      expect(coverageRule?.value).toBe(false);

      const liquidityCategory = report.xRay.categories.find(({ key }) => {
        return key === 'liquidity';
      });

      expect(liquidityCategory?.rules).toBeUndefined();
    });

    it('passes EmergencyFundCoverage when the cash is equal to the emergency fund', async () => {
      jest.spyOn(userService, 'user').mockResolvedValue({
        id: userDummyData.id,
        settings: {
          settings: {
            baseCurrency: 'EUR',
            emergencyFund: 5000
          }
        }
      } as unknown as Awaited<ReturnType<typeof userService.user>>);

      jest.spyOn(portfolioService, 'getDetails').mockResolvedValue({
        accounts: {},
        holdings: [],
        summary: {
          cash: 0,
          emergencyFund: {
            assets: 0,
            cash: 5000,
            total: 5000
          },
          totalCashInBaseCurrency: 4999.999999999999
        }
      } as unknown as Awaited<ReturnType<typeof portfolioService.getDetails>>);

      const report = await portfolioService.getReport({
        userId: userDummyData.id
      });

      const emergencyFundCategory = report.xRay.categories.find(({ key }) => {
        return key === 'emergencyFund';
      });
      const coverageRule = emergencyFundCategory?.rules?.find(({ key }) => {
        return key === 'EmergencyFundCoverage';
      });

      expect(coverageRule?.value).toBe(true);
    });
  });

  describe('getValueOfAccountsAndPlatforms', () => {
    const getValueOfAccountsAndPlatforms = (args: object) => {
      return (
        portfolioService as unknown as {
          getValueOfAccountsAndPlatforms: (aArgs: object) => Promise<{
            accounts: Record<
              string,
              {
                balance: number;
                quantity?: number;
                valueInBaseCurrency: number;
              }
            >;
            platforms: Record<string, { valueInBaseCurrency: number }>;
          }>;
        }
      ).getValueOfAccountsAndPlatforms(args);
    };

    const account = {
      balance: 100,
      currency: 'USD',
      id: randomUUID(),
      name: 'Account 1',
      platform: { name: 'Platform 1' },
      platformId: randomUUID()
    };

    beforeEach(() => {
      jest
        .spyOn(accountService, 'accounts')
        .mockResolvedValue([account] as unknown as AccountWithBalance[]);

      jest
        .spyOn(accountService, 'getAccounts')
        .mockResolvedValue([account] as unknown as AccountWithBalance[]);

      jest
        .spyOn(exchangeRateDataService, 'toCurrency')
        .mockImplementation((aValue) => aValue);
    });

    it('should group activities without an account into the unknown bucket of accounts and platforms', async () => {
      const { accounts, platforms } = await getValueOfAccountsAndPlatforms({
        activities: [
          {
            account,
            accountId: account.id,
            assetProfile: { dataSource: DataSource.YAHOO, symbol: 'AAPL' },
            quantity: 1,
            type: 'BUY'
          },
          {
            account: null,
            accountId: null,
            assetProfile: { dataSource: DataSource.YAHOO, symbol: 'BABA' },
            quantity: 2,
            type: 'BUY'
          }
        ],
        filters: [],
        portfolioItemsNow: {
          'YAHOO-AAPL': { marketPriceInBaseCurrency: 10 },
          'YAHOO-BABA': { marketPriceInBaseCurrency: 20 }
        },
        userCurrency: 'USD',
        userId: userDummyData.id
      });

      // 100 (balance) + 1 * 10 (activity)
      expect(accounts[account.id].valueInBaseCurrency).toBe(110);
      expect(platforms[account.platformId].valueInBaseCurrency).toBe(110);

      // 2 * 20 (activity without an account)
      expect(accounts[UNKNOWN_KEY].valueInBaseCurrency).toBe(40);
      expect(platforms[UNKNOWN_KEY].valueInBaseCurrency).toBe(40);
    });

    it('should not create an unknown bucket when every activity has an account', async () => {
      const { accounts, platforms } = await getValueOfAccountsAndPlatforms({
        activities: [
          {
            account,
            accountId: account.id,
            assetProfile: { dataSource: DataSource.YAHOO, symbol: 'AAPL' },
            quantity: 1,
            type: 'BUY'
          }
        ],
        filters: [],
        portfolioItemsNow: {
          'YAHOO-AAPL': { marketPriceInBaseCurrency: 10 }
        },
        userCurrency: 'USD',
        userId: userDummyData.id
      });

      expect(accounts[UNKNOWN_KEY]).toBeUndefined();
      expect(platforms[UNKNOWN_KEY]).toBeUndefined();
    });

    it('should not accumulate rounding errors of activities cancelling each other out', async () => {
      const { accounts, platforms } = await getValueOfAccountsAndPlatforms({
        activities: [
          {
            account,
            accountId: account.id,
            assetProfile: { dataSource: DataSource.YAHOO, symbol: 'AAPL' },
            quantity: 0.1,
            type: 'BUY'
          },
          {
            account,
            accountId: account.id,
            assetProfile: { dataSource: DataSource.YAHOO, symbol: 'AAPL' },
            quantity: 0.2,
            type: 'BUY'
          },
          {
            account,
            accountId: account.id,
            assetProfile: { dataSource: DataSource.YAHOO, symbol: 'AAPL' },
            quantity: 0.3,
            type: 'SELL'
          }
        ],
        filters: [],
        portfolioItemsNow: {
          'YAHOO-AAPL': { marketPriceInBaseCurrency: 1234.5678 }
        },
        userCurrency: 'USD',
        userId: userDummyData.id
      });

      // 100 (balance) + 0 (activities)
      expect(accounts[account.id].valueInBaseCurrency).toBe(100);
      expect(platforms[account.platformId].valueInBaseCurrency).toBe(100);
    });

    it('should aggregate the quantity per account if the activities are filtered by a single holding', async () => {
      const { accounts } = await getValueOfAccountsAndPlatforms({
        activities: [
          {
            account,
            accountId: account.id,
            assetProfile: { dataSource: DataSource.YAHOO, symbol: 'AAPL' },
            quantity: 0.1,
            type: 'BUY'
          },
          {
            account,
            accountId: account.id,
            assetProfile: { dataSource: DataSource.YAHOO, symbol: 'AAPL' },
            quantity: 0.2,
            type: 'BUY'
          }
        ],
        filters: [{ id: 'AAPL', type: 'SYMBOL' }],
        portfolioItemsNow: {
          'YAHOO-AAPL': { marketPriceInBaseCurrency: 10 }
        },
        userCurrency: 'USD',
        userId: userDummyData.id
      });

      expect(accounts[account.id].quantity).toBe(0.3);
    });

    it('should not expose a quantity if the activities are not filtered by a single holding', async () => {
      const { accounts } = await getValueOfAccountsAndPlatforms({
        activities: [
          {
            account,
            accountId: account.id,
            assetProfile: { dataSource: DataSource.YAHOO, symbol: 'AAPL' },
            quantity: 1,
            type: 'BUY'
          }
        ],
        filters: [],
        portfolioItemsNow: {
          'YAHOO-AAPL': { marketPriceInBaseCurrency: 10 }
        },
        userCurrency: 'USD',
        userId: userDummyData.id
      });

      expect(accounts[account.id].quantity).toBeUndefined();
    });

    it('should only consider accounts of the current user if the activities are filtered by a single account', async () => {
      const accountsSpy = jest.spyOn(accountService, 'accounts');

      await getValueOfAccountsAndPlatforms({
        activities: [],
        filters: [{ id: account.id, type: 'ACCOUNT' }],
        portfolioItemsNow: {},
        userCurrency: 'USD',
        userId: userDummyData.id
      });

      expect(accountsSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: userDummyData.id, id: account.id }
        })
      );
    });

    it('should exclude the cash balance if the activities are filtered by a single holding', async () => {
      const { accounts, platforms } = await getValueOfAccountsAndPlatforms({
        activities: [
          {
            account,
            accountId: account.id,
            assetProfile: { dataSource: DataSource.YAHOO, symbol: 'AAPL' },
            quantity: 1,
            type: 'BUY'
          }
        ],
        filters: [{ id: 'AAPL', type: 'SYMBOL' }],
        portfolioItemsNow: {
          'YAHOO-AAPL': { marketPriceInBaseCurrency: 10 }
        },
        userCurrency: 'USD',
        userId: userDummyData.id
      });

      // 1 * 10 (activity), without the balance of 100
      expect(accounts[account.id].valueInBaseCurrency).toBe(10);
      expect(platforms[account.platformId].valueInBaseCurrency).toBe(10);
    });

    it('should exclude the cash balance if the activities are filtered by an asset class other than liquidity', async () => {
      const { accounts, platforms } = await getValueOfAccountsAndPlatforms({
        activities: [
          {
            account,
            accountId: account.id,
            assetProfile: { dataSource: DataSource.YAHOO, symbol: 'AAPL' },
            quantity: 1,
            type: 'BUY'
          }
        ],
        filters: [{ id: AssetClass.EQUITY, type: 'ASSET_CLASS' }],
        portfolioItemsNow: {
          'YAHOO-AAPL': { marketPriceInBaseCurrency: 10 }
        },
        userCurrency: 'USD',
        userId: userDummyData.id
      });

      expect(accounts[account.id].balance).toBe(100);

      // 1 * 10 (activity), without the balance of 100
      expect(accounts[account.id].valueInBaseCurrency).toBe(10);
      expect(platforms[account.platformId].valueInBaseCurrency).toBe(10);
    });

    it('should include the cash balance if the activities are filtered by asset classes including liquidity', async () => {
      const { accounts, platforms } = await getValueOfAccountsAndPlatforms({
        activities: [
          {
            account,
            accountId: account.id,
            assetProfile: { dataSource: DataSource.YAHOO, symbol: 'AAPL' },
            quantity: 1,
            type: 'BUY'
          }
        ],
        filters: [
          { id: AssetClass.EQUITY, type: 'ASSET_CLASS' },
          { id: AssetClass.LIQUIDITY, type: 'ASSET_CLASS' }
        ],
        portfolioItemsNow: {
          'YAHOO-AAPL': { marketPriceInBaseCurrency: 10 }
        },
        userCurrency: 'USD',
        userId: userDummyData.id
      });

      // 100 (balance) + 1 * 10 (activity)
      expect(accounts[account.id].valueInBaseCurrency).toBe(110);
      expect(platforms[account.platformId].valueInBaseCurrency).toBe(110);
    });

    it('should include the cash balance if the activities are filtered by a tag', async () => {
      const { accounts, platforms } = await getValueOfAccountsAndPlatforms({
        activities: [
          {
            account,
            accountId: account.id,
            assetProfile: { dataSource: DataSource.YAHOO, symbol: 'AAPL' },
            quantity: 1,
            type: 'BUY'
          }
        ],
        filters: [{ id: randomUUID(), type: 'TAG' }],
        portfolioItemsNow: {
          'YAHOO-AAPL': { marketPriceInBaseCurrency: 10 }
        },
        userCurrency: 'USD',
        userId: userDummyData.id
      });

      // 100 (balance) + 1 * 10 (activity)
      expect(accounts[account.id].valueInBaseCurrency).toBe(110);
      expect(platforms[account.platformId].valueInBaseCurrency).toBe(110);
    });

    it('should not accumulate rounding errors of the balances of accounts sharing a platform', async () => {
      const platformId = randomUUID();

      jest.spyOn(accountService, 'getAccounts').mockResolvedValue([
        { ...account, platformId, balance: 0.1, id: randomUUID() },
        { ...account, platformId, balance: 0.2, id: randomUUID() }
      ] as unknown as AccountWithBalance[]);

      const { platforms } = await getValueOfAccountsAndPlatforms({
        activities: [],
        filters: [],
        portfolioItemsNow: {},
        userCurrency: 'USD',
        userId: userDummyData.id
      });

      // 0.1 (balance) + 0.2 (balance)
      expect(platforms[platformId].valueInBaseCurrency).toBe(0.3);
    });

    it('sets hasMissingExchangeRate only when an account has an open holding without an exchange rate', async () => {
      const openAccount = {
        ...account,
        balance: 0,
        currency: 'EUR',
        id: 'account-open'
      };
      const closedAccount = {
        ...account,
        balance: 0,
        currency: 'EUR',
        id: 'account-closed'
      };

      jest
        .spyOn(accountService, 'getAccounts')
        .mockResolvedValue([
          openAccount,
          closedAccount
        ] as unknown as AccountWithBalance[]);

      const { accounts } = await getValueOfAccountsAndPlatforms({
        activities: [
          {
            account: openAccount,
            accountId: openAccount.id,
            assetProfile: { dataSource: DataSource.YAHOO, symbol: 'NVDA' },
            quantity: 2,
            type: 'BUY'
          },
          {
            account: closedAccount,
            accountId: closedAccount.id,
            assetProfile: { dataSource: DataSource.YAHOO, symbol: 'NVDA' },
            quantity: 2,
            type: 'BUY'
          },
          {
            account: closedAccount,
            accountId: closedAccount.id,
            assetProfile: { dataSource: DataSource.YAHOO, symbol: 'NVDA' },
            quantity: 2,
            type: 'SELL'
          }
        ],
        filters: [],
        portfolioItemsNow: {
          'YAHOO-NVDA': {
            hasMissingExchangeRate: true,
            marketPriceInBaseCurrency: 0
          }
        },
        userCurrency: 'EUR',
        userId: userDummyData.id
      });

      expect(accounts[openAccount.id]).toMatchObject({
        hasMissingExchangeRate: true,
        valueInBaseCurrency: 0
      });
      expect(accounts[closedAccount.id]).toMatchObject({
        valueInBaseCurrency: 0
      });
      expect(
        (accounts[closedAccount.id] as { hasMissingExchangeRate?: boolean })
          .hasMissingExchangeRate
      ).toBeUndefined();
    });
  });

  describe('getAccountsWithAggregations', () => {
    it('omits converted values on accounts without an exchange rate and excludes them from totals', async () => {
      jest.spyOn(userService, 'user').mockResolvedValue({
        id: userDummyData.id,
        settings: {
          settings: {
            baseCurrency: 'IDR'
          }
        }
      } as unknown as Awaited<ReturnType<typeof userService.user>>);

      jest.spyOn(accountService, 'accounts').mockResolvedValue([
        {
          activities: [],
          balance: 500,
          comment: null,
          createdAt: parseRequiredDate('2025-01-01'),
          currency: 'IDR',
          id: 'account-idr',
          name: 'IDR Account',
          platformId: null,
          updatedAt: parseRequiredDate('2025-01-01'),
          userId: userDummyData.id
        },
        {
          activities: [],
          balance: 100,
          comment: null,
          createdAt: parseRequiredDate('2025-01-01'),
          currency: 'USD',
          id: 'account-usd',
          name: 'USD Account',
          platformId: null,
          updatedAt: parseRequiredDate('2025-01-01'),
          userId: userDummyData.id
        }
      ]);

      jest.spyOn(portfolioService, 'getDetails').mockResolvedValue({
        accounts: {
          'account-idr': {
            balance: 500,
            currency: 'IDR',
            name: 'IDR Account',
            valueInBaseCurrency: 500
          },
          'account-usd': {
            balance: 100,
            currency: 'USD',
            name: 'USD Account',
            valueInBaseCurrency: 0
          }
        },
        createdAt: new Date(),
        hasErrors: true,
        holdings: [],
        platforms: {}
      });

      jest
        .spyOn(exchangeRateDataService, 'toCurrency')
        .mockImplementation((value, fromCurrency, toCurrency) => {
          return fromCurrency === toCurrency ? value : undefined;
        });

      const response = await portfolioService.getAccountsWithAggregations({
        userId: userDummyData.id
      });

      expect(response.totalBalanceInBaseCurrency).toBe(500);
      expect(response.totalValueInBaseCurrency).toBe(500);
      expect(response.accounts).toEqual([
        expect.objectContaining({
          allocationInPercentage: 1,
          balanceInBaseCurrency: 500,
          id: 'account-idr',
          value: 500,
          valueInBaseCurrency: 500
        }),
        expect.objectContaining({
          allocationInPercentage: 0,
          balanceInBaseCurrency: undefined,
          id: 'account-usd',
          value: undefined,
          valueInBaseCurrency: undefined
        })
      ]);
    });

    it('keeps the convertible value of an account when its cash balance has no exchange rate', async () => {
      jest.spyOn(userService, 'user').mockResolvedValue({
        id: userDummyData.id,
        settings: {
          settings: {
            baseCurrency: 'EUR'
          }
        }
      } as unknown as Awaited<ReturnType<typeof userService.user>>);

      jest.spyOn(accountService, 'accounts').mockResolvedValue([
        {
          activities: [],
          balance: 100,
          comment: null,
          createdAt: parseRequiredDate('2025-01-01'),
          currency: 'IDR',
          id: 'account-mixed',
          name: 'Mixed Account',
          platformId: null,
          updatedAt: parseRequiredDate('2025-01-01'),
          userId: userDummyData.id
        }
      ]);

      jest.spyOn(portfolioService, 'getDetails').mockResolvedValue({
        accounts: {
          'account-mixed': {
            balance: 100,
            currency: 'IDR',
            name: 'Mixed Account',
            valueInBaseCurrency: 10000
          }
        },
        createdAt: new Date(),
        hasErrors: false,
        holdings: [],
        platforms: {}
      });

      jest
        .spyOn(exchangeRateDataService, 'toCurrency')
        .mockImplementation((value, fromCurrency, toCurrency) => {
          return fromCurrency === toCurrency ? value : undefined;
        });

      const response = await portfolioService.getAccountsWithAggregations({
        userId: userDummyData.id
      });

      expect(response.totalBalanceInBaseCurrency).toBe(0);
      expect(response.totalValueInBaseCurrency).toBe(10000);
      expect(response.accounts).toEqual([
        expect.objectContaining({
          allocationInPercentage: 1,
          balanceInBaseCurrency: undefined,
          id: 'account-mixed',
          value: undefined,
          valueInBaseCurrency: 10000
        })
      ]);
    });

    it('omits valueInBaseCurrency and value when an account has 0 cash and only holdings without an exchange rate', async () => {
      jest.spyOn(userService, 'user').mockResolvedValue({
        id: userDummyData.id,
        settings: {
          settings: {
            baseCurrency: 'EUR'
          }
        }
      } as unknown as Awaited<ReturnType<typeof userService.user>>);

      jest.spyOn(accountService, 'accounts').mockResolvedValue([
        {
          activities: [],
          balance: 0,
          comment: null,
          createdAt: parseRequiredDate('2025-01-01'),
          currency: 'EUR',
          id: 'account-eur',
          name: 'EUR Account',
          platformId: null,
          updatedAt: parseRequiredDate('2025-01-01'),
          userId: userDummyData.id
        }
      ]);

      jest.spyOn(portfolioService, 'getDetails').mockResolvedValue({
        accounts: {
          'account-eur': {
            balance: 0,
            currency: 'EUR',
            hasMissingExchangeRate: true,
            name: 'EUR Account',
            valueInBaseCurrency: 0
          }
        },
        createdAt: new Date(),
        hasErrors: true,
        holdings: [],
        platforms: {}
      });

      jest
        .spyOn(exchangeRateDataService, 'toCurrency')
        .mockImplementation((value, fromCurrency, toCurrency) => {
          return fromCurrency === toCurrency ? value : undefined;
        });

      const response = await portfolioService.getAccountsWithAggregations({
        userId: userDummyData.id
      });

      expect(response.totalValueInBaseCurrency).toBe(0);
      expect(response.accounts).toEqual([
        expect.objectContaining({
          balanceInBaseCurrency: 0,
          id: 'account-eur',
          value: undefined,
          valueInBaseCurrency: undefined
        })
      ]);
    });
  });
});
