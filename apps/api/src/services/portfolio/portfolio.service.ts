import { getFactor } from '@ghostfolio/api/helper/portfolio.helper';
import { AccountClusterRiskCurrentInvestment } from '@ghostfolio/api/models/rules/account-cluster-risk/current-investment';
import { AccountClusterRiskSingleAccount } from '@ghostfolio/api/models/rules/account-cluster-risk/single-account';
import { AssetClassClusterRiskEquity } from '@ghostfolio/api/models/rules/asset-class-cluster-risk/equity';
import { AssetClassClusterRiskFixedIncome } from '@ghostfolio/api/models/rules/asset-class-cluster-risk/fixed-income';
import { CurrencyClusterRiskBaseCurrencyCurrentInvestment } from '@ghostfolio/api/models/rules/currency-cluster-risk/base-currency-current-investment';
import { CurrencyClusterRiskCurrentInvestment } from '@ghostfolio/api/models/rules/currency-cluster-risk/current-investment';
import { EconomicMarketClusterRiskDevelopedMarkets } from '@ghostfolio/api/models/rules/economic-market-cluster-risk/developed-markets';
import { EconomicMarketClusterRiskEmergingMarkets } from '@ghostfolio/api/models/rules/economic-market-cluster-risk/emerging-markets';
import { EmergencyFundCoverage } from '@ghostfolio/api/models/rules/emergency-fund/emergency-fund-coverage';
import { EmergencyFundSetup } from '@ghostfolio/api/models/rules/emergency-fund/emergency-fund-setup';
import { FeeRatioTotalInvestmentVolume } from '@ghostfolio/api/models/rules/fees/fee-ratio-total-investment-volume';
import { BuyingPower } from '@ghostfolio/api/models/rules/liquidity/buying-power';
import { RegionalMarketClusterRiskAsiaPacific } from '@ghostfolio/api/models/rules/regional-market-cluster-risk/asia-pacific';
import { RegionalMarketClusterRiskEmergingMarkets } from '@ghostfolio/api/models/rules/regional-market-cluster-risk/emerging-markets';
import { RegionalMarketClusterRiskEurope } from '@ghostfolio/api/models/rules/regional-market-cluster-risk/europe';
import { RegionalMarketClusterRiskJapan } from '@ghostfolio/api/models/rules/regional-market-cluster-risk/japan';
import { RegionalMarketClusterRiskNorthAmerica } from '@ghostfolio/api/models/rules/regional-market-cluster-risk/north-america';
import { AccountBalanceService } from '@ghostfolio/api/services/account-balance/account-balance.service';
import { AccountService } from '@ghostfolio/api/services/account/account.service';
import { CashDetails } from '@ghostfolio/api/services/account/interfaces/cash-details.interface';
import { ActivitiesService } from '@ghostfolio/api/services/activities/activities.service';
import { BenchmarkService } from '@ghostfolio/api/services/benchmark/benchmark.service';
import { DataProviderService } from '@ghostfolio/api/services/data-provider/data-provider.service';
import { ExchangeRateDataService } from '@ghostfolio/api/services/exchange-rate-data/exchange-rate-data.service';
import { I18nService } from '@ghostfolio/api/services/i18n/i18n.service';
import { MarketDataService } from '@ghostfolio/api/services/market-data/market-data.service';
import { SymbolProfileService } from '@ghostfolio/api/services/symbol-profile/symbol-profile.service';
import { UserService } from '@ghostfolio/api/services/user/user.service';
import {
  getAnnualizedPerformancePercent,
  getIntervalFromDateRange
} from '@ghostfolio/common/calculation-helper';
import {
  DEFAULT_CURRENCY,
  DEFAULT_DATE_RANGE,
  DEFAULT_LANGUAGE_CODE,
  TAG_ID_DRAFT,
  TAG_ID_EMERGENCY_FUND,
  TAG_ID_EXCLUDE_FROM_ANALYSIS,
  UNKNOWN_KEY
} from '@ghostfolio/common/config';
import { SubscriptionType } from '@ghostfolio/common/enums';
import {
  DATE_FORMAT,
  getAssetProfileIdentifier,
  getSum,
  isAccountExcluded,
  isDraftActivity,
  parseDate,
  resetHours,
  resolveUserSettings
} from '@ghostfolio/common/helper';
import {
  AccountsResponse,
  Activity,
  AssetProfileIdentifier,
  EnhancedAssetProfile,
  Filter,
  HistoricalDataItem,
  InvestmentItem,
  PortfolioDetails,
  PortfolioHoldingResponse,
  PortfolioInvestmentsResponse,
  PortfolioPerformanceResponse,
  PortfolioPosition,
  PortfolioReportResponse,
  PortfolioReportRule,
  PortfolioSummary,
  UserSettings
} from '@ghostfolio/common/interfaces';
import { PortfolioSnapshotHolding } from '@ghostfolio/common/models';
import {
  AccountWithBalance,
  AccountWithValue,
  DateRange,
  GroupBy,
  Market,
  MarketAdvanced,
  RequestWithUser,
  UserWithSettings
} from '@ghostfolio/common/types';
import { PerformanceCalculationType } from '@ghostfolio/common/types/performance-calculation-type.type';

import { utc } from '@date-fns/utc';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { REQUEST } from '@nestjs/core';
import {
  Type as ActivityType,
  AssetClass,
  AssetSubClass,
  DataSource,
  Order,
  Platform,
  Prisma,
  Tag
} from '@prisma/client';
import { Big } from 'big.js';
import {
  addDays,
  differenceInDays,
  endOfDay,
  format,
  isAfter,
  isBefore,
  isSameMonth,
  isSameYear,
  min,
  parseISO,
  set,
  startOfDay,
  subDays
} from 'date-fns';
import { groupBy, uniq } from 'lodash-es';

import { PortfolioCalculator } from './calculator/portfolio-calculator';
import { PortfolioCalculatorFactory } from './calculator/portfolio-calculator.factory';
import { CurrentRateService } from './current-rate.service';
import { DateQuery } from './interfaces/date-query.interface';
import { RulesService } from './rules.service';

const Fuse = require('fuse.js');

const asiaPacificMarkets = require('../../assets/countries/asia-pacific-markets.json');
const developedMarkets = require('../../assets/countries/developed-markets.json');
const emergingMarkets = require('../../assets/countries/emerging-markets.json');
const europeMarkets = require('../../assets/countries/europe-markets.json');

@Injectable()
export class PortfolioService {
  private readonly logger = new Logger(PortfolioService.name);

  public constructor(
    private readonly accountBalanceService: AccountBalanceService,
    private readonly accountService: AccountService,
    private readonly activitiesService: ActivitiesService,
    private readonly benchmarkService: BenchmarkService,
    private readonly calculatorFactory: PortfolioCalculatorFactory,
    private readonly currentRateService: CurrentRateService,
    private readonly dataProviderService: DataProviderService,
    private readonly exchangeRateDataService: ExchangeRateDataService,
    private readonly i18nService: I18nService,
    @Inject(REQUEST) private readonly request: RequestWithUser,
    private readonly rulesService: RulesService,
    private readonly marketDataService: MarketDataService,
    private readonly symbolProfileService: SymbolProfileService,
    private readonly userService: UserService
  ) {}

  public async getAccounts({
    filters,
    userId,
    withExcludedAccounts = false
  }: {
    filters?: Filter[];
    userId: string;
    withExcludedAccounts?: boolean;
  }): Promise<AccountWithValue[]> {
    const where: Prisma.AccountWhereInput = { userId };

    const {
      ACCOUNT: filtersByAccount = [],
      ASSET_CLASS: filtersByAssetClass = [],
      DATA_SOURCE: [filterByDataSource] = [],
      SYMBOL: [filterBySymbol] = [],
      TAG: filtersByTag = []
    } = groupBy(filters, ({ type }) => {
      return type;
    });

    if (filtersByAccount.length > 0) {
      where.id = {
        in: filtersByAccount.map(({ id }) => {
          return id;
        })
      };
    }

    const whereAccountConditions: Prisma.AccountWhereInput[] = [];
    const whereActivityConditions: Prisma.OrderWhereInput[] = [];

    if (filtersByAssetClass.length > 0) {
      const whereAssetClassConditions = filtersByAssetClass.map(({ id }) => {
        return { assetClass: AssetClass[id] };
      });

      const whereActivityOfAssetClass: Prisma.OrderWhereInput = {
        SymbolProfile: {
          OR: [
            {
              AND: [
                { OR: whereAssetClassConditions },
                {
                  OR: [
                    { assetProfileOverrides: { assetClass: null } },
                    { assetProfileOverrides: { is: null } }
                  ]
                }
              ]
            },
            {
              assetProfileOverrides: { OR: whereAssetClassConditions }
            }
          ]
        }
      };

      whereAccountConditions.push({
        activities: { some: whereActivityOfAssetClass }
      });

      whereActivityConditions.push(whereActivityOfAssetClass);
    }

    if (filterByDataSource && filterBySymbol) {
      const whereActivityOfHolding: Prisma.OrderWhereInput = {
        SymbolProfile: {
          AND: [
            { dataSource: filterByDataSource.id as DataSource },
            { symbol: filterBySymbol.id }
          ]
        }
      };

      whereAccountConditions.push({
        activities: { some: whereActivityOfHolding }
      });

      whereActivityConditions.push(whereActivityOfHolding);
    }

    if (filtersByTag.length > 0) {
      const whereTagsOfAccount: Prisma.TagsOnAccountsListRelationFilter = {
        some: {
          OR: filtersByTag.map(({ id }) => {
            return { tagId: id };
          })
        }
      };

      const whereTagsOfActivity: Prisma.TagListRelationFilter = {
        some: {
          OR: filtersByTag.map(({ id }) => {
            return { id };
          })
        }
      };

      const whereActivityOfTag: Prisma.OrderWhereInput = {
        OR: [
          { account: { tags: whereTagsOfAccount } },
          { tags: whereTagsOfActivity }
        ]
      };

      whereAccountConditions.push({
        OR: [
          { activities: { some: { tags: whereTagsOfActivity } } },
          { tags: whereTagsOfAccount }
        ]
      });

      whereActivityConditions.push(whereActivityOfTag);
    }

    if (whereAccountConditions.length > 0) {
      where.AND = whereAccountConditions;
    }

    const whereActivity: Prisma.OrderWhereInput | undefined =
      whereActivityConditions.length > 0
        ? { AND: whereActivityConditions }
        : undefined;

    const filtersWithoutSearchQueryFilter = filters?.filter(({ type }) => {
      return type !== 'SEARCH_QUERY';
    });

    const [accounts, details, user] = await Promise.all([
      this.accountService.accounts({
        where,
        include: {
          activities: {
            include: {
              SymbolProfile: true,
              tags: {
                select: {
                  id: true
                },
                where: {
                  id: TAG_ID_DRAFT
                }
              }
            },
            where: whereActivity
          },
          platform: true,
          tags: true
        },
        orderBy: { name: 'asc' }
      }),
      this.getDetails({
        userId,
        withExcludedAccounts,
        filters: filtersWithoutSearchQueryFilter
      }),
      this.userService.user({ id: userId })
    ]);

    const userCurrency = this.getUserCurrency(user);

    return Promise.all(
      accounts.map(async (account) => {
        let activitiesCount = 0;
        let dividendInBaseCurrency = 0;
        let interestInBaseCurrency = 0;

        for (const {
          currency,
          date,
          quantity,
          SymbolProfile,
          tags,
          type,
          unitPrice
        } of account.activities ?? []) {
          activitiesCount += 1;

          if (isDraftActivity({ tags })) {
            continue;
          }

          switch (type) {
            case ActivityType.DIVIDEND:
              dividendInBaseCurrency +=
                (await this.exchangeRateDataService.toCurrencyAtDate(
                  new Big(quantity).mul(unitPrice).toNumber(),
                  currency ?? SymbolProfile?.currency ?? userCurrency,
                  userCurrency,
                  date
                )) ?? 0;
              break;
            case ActivityType.INTEREST:
              interestInBaseCurrency +=
                (await this.exchangeRateDataService.toCurrencyAtDate(
                  new Big(quantity).mul(unitPrice).toNumber(),
                  currency ?? SymbolProfile?.currency ?? userCurrency,
                  userCurrency,
                  date
                )) ?? 0;
              break;
          }
        }

        const quantityOfHolding = filterBySymbol
          ? (details.accounts[account.id]?.quantity ?? 0)
          : undefined;

        const balanceInBaseCurrency = this.exchangeRateDataService.toCurrency(
          account.balance,
          account.currency ?? userCurrency,
          userCurrency
        );

        const valueOfAccountInBaseCurrency =
          details.accounts[account.id]?.valueInBaseCurrency ?? 0;

        const hasMissingExchangeRate =
          balanceInBaseCurrency === undefined ||
          Boolean(details.accounts[account.id]?.hasMissingExchangeRate);

        // Omit the value only if no part of the account can be converted
        const valueInBaseCurrency =
          hasMissingExchangeRate && valueOfAccountInBaseCurrency === 0
            ? undefined
            : valueOfAccountInBaseCurrency;

        const result = {
          ...account,
          activitiesCount,
          balanceInBaseCurrency,
          dividendInBaseCurrency,
          interestInBaseCurrency,
          valueInBaseCurrency,
          allocationInPercentage: 0,
          quantity: quantityOfHolding,
          value:
            valueInBaseCurrency === undefined
              ? undefined
              : this.exchangeRateDataService.toCurrency(
                  valueInBaseCurrency,
                  userCurrency,
                  account.currency ?? userCurrency
                )
        };

        delete result.activities;

        return result;
      })
    );
  }

  public async getAccountsWithAggregations({
    filters,
    userId,
    withExcludedAccounts = false
  }: {
    filters?: Filter[];
    userId: string;
    withExcludedAccounts?: boolean;
  }): Promise<AccountsResponse> {
    let accounts = await this.getAccounts({
      filters,
      userId,
      withExcludedAccounts
    });

    let activitiesCount = 0;

    const { SEARCH_QUERY: [filterBySearchQuery] = [] } = groupBy(
      filters,
      ({ type }) => {
        return type;
      }
    );

    if (filterBySearchQuery) {
      const fuse = new Fuse(accounts, {
        keys: ['name', 'platform.name'],
        threshold: 0.3
      });

      accounts = fuse.search(filterBySearchQuery.id).map(({ item }) => {
        return item;
      });
    }

    let totalBalanceInBaseCurrency = new Big(0);
    let totalDividendInBaseCurrency = new Big(0);
    let totalInterestInBaseCurrency = new Big(0);
    let totalValueInBaseCurrency = new Big(0);

    for (const account of accounts) {
      activitiesCount += account.activitiesCount;

      totalBalanceInBaseCurrency = totalBalanceInBaseCurrency.plus(
        account.balanceInBaseCurrency ?? 0
      );
      totalDividendInBaseCurrency = totalDividendInBaseCurrency.plus(
        account.dividendInBaseCurrency
      );
      totalInterestInBaseCurrency = totalInterestInBaseCurrency.plus(
        account.interestInBaseCurrency
      );
      totalValueInBaseCurrency = totalValueInBaseCurrency.plus(
        account.valueInBaseCurrency ?? 0
      );
    }

    for (const account of accounts) {
      account.allocationInPercentage =
        totalValueInBaseCurrency.toNumber() > Number.EPSILON
          ? Big(account.valueInBaseCurrency ?? 0)
              .div(totalValueInBaseCurrency)
              .toNumber()
          : 0;
    }

    return {
      accounts,
      activitiesCount,
      totalBalanceInBaseCurrency: totalBalanceInBaseCurrency.toNumber(),
      totalDividendInBaseCurrency: totalDividendInBaseCurrency.toNumber(),
      totalInterestInBaseCurrency: totalInterestInBaseCurrency.toNumber(),
      totalValueInBaseCurrency: totalValueInBaseCurrency.toNumber()
    };
  }

  public getDividends({
    activities,
    groupBy
  }: {
    activities: Activity[];
    groupBy?: GroupBy;
  }): InvestmentItem[] {
    let dividends = activities.map(({ date, valueInBaseCurrency }) => {
      return {
        date: format(date, DATE_FORMAT),
        investment: valueInBaseCurrency ?? 0
      };
    });

    if (groupBy) {
      dividends = this.getDividendsByGroup({ dividends, groupBy });
    }

    return dividends;
  }

  public async getHoldings({
    dateRange,
    filters,
    userId
  }: {
    dateRange: DateRange;
    filters?: Filter[];
    userId: string;
  }) {
    const {
      HOLDING_TYPE: [filterByHoldingType] = [],
      SEARCH_QUERY: [filterBySearchQuery] = []
    } = groupBy(filters, ({ type }) => {
      return type;
    });

    const filtersWithoutSearchQueryFilter = filters?.filter(({ type }) => {
      return type !== 'SEARCH_QUERY';
    });

    let { holdings } = await this.getDetails({
      dateRange,
      userId,
      filters: filtersWithoutSearchQueryFilter,
      includeAllHoldings: !filterByHoldingType
    });

    if (filterBySearchQuery) {
      const fuse = new Fuse(holdings, {
        keys: ['assetProfile.isin', 'assetProfile.name', 'assetProfile.symbol'],
        threshold: 0.3
      });

      holdings = fuse.search(filterBySearchQuery.id).map(({ item }) => {
        return item;
      });
    }

    return holdings;
  }

  public async getInvestments({
    dateRange,
    filters,
    groupBy,
    userId
  }: {
    dateRange: DateRange;
    filters?: Filter[];
    groupBy?: GroupBy;
    userId: string;
  }): Promise<PortfolioInvestmentsResponse> {
    const user = await this.userService.user({ id: userId });
    const userCurrency = this.getUserCurrency(user);
    const savingsRate = (user?.settings?.settings as UserSettings)?.savingsRate;

    const { endDate, startDate } = getIntervalFromDateRange({ dateRange });

    const { activities } =
      await this.activitiesService.getActivitiesForPortfolioCalculator({
        filters,
        userCurrency,
        userId
      });

    if (activities.length === 0) {
      return {
        savingsRate,
        investments: [],
        streaks: { currentStreak: 0, longestStreak: 0 }
      };
    }

    const portfolioCalculator = this.calculatorFactory.createCalculator({
      activities,
      filters,
      userId,
      calculationType: this.getUserPerformanceCalculationType(user),
      currency: userCurrency,
      subscriptionType: user?.subscription?.type
    });

    const { historicalData } = await portfolioCalculator.getSnapshot();

    const items = historicalData.filter((historicalDataItem) => {
      const parsedDate = parseDate(historicalDataItem.date);

      if (!parsedDate) {
        return false;
      }

      const date = resetHours(parsedDate);

      return (
        isAfter(date, resetHours(startDate)) &&
        !isAfter(date, resetHours(endDate))
      );
    });

    let investments: InvestmentItem[];

    if (groupBy) {
      investments = portfolioCalculator.getInvestmentsByGroup({
        groupBy,
        data: items
      });
    } else {
      investments = items.map(({ date, investmentValueWithCurrencyEffect }) => {
        return {
          date,
          investment: investmentValueWithCurrencyEffect ?? 0
        };
      });
    }

    let streaks: PortfolioInvestmentsResponse['streaks'] = {
      currentStreak: 0,
      longestStreak: 0
    };

    if (savingsRate) {
      streaks = this.getStreaks({
        investments,
        savingsRate: groupBy === 'year' ? 12 * savingsRate : savingsRate
      });
    }

    return {
      investments,
      savingsRate,
      streaks
    };
  }

  public async getDetails({
    dateRange = DEFAULT_DATE_RANGE,
    filters,
    includeAllHoldings = false,
    user: userFromCaller,
    userId,
    withExcludedAccounts = false,
    withMarkets = false,
    withSummary = false
  }: {
    dateRange?: DateRange;
    filters?: Filter[];
    includeAllHoldings?: boolean;
    user?: UserWithSettings | null;
    userId: string;
    withExcludedAccounts?: boolean;
    withMarkets?: boolean;
    withSummary?: boolean;
  }): Promise<PortfolioDetails & { hasErrors: boolean }> {
    const user =
      userFromCaller ?? (await this.userService.user({ id: userId }));
    const userCurrency = this.getUserCurrency(user);

    const emergencyFund = new Big(
      (user?.settings?.settings as UserSettings)?.emergencyFund ?? 0
    );

    const portfolioSnapshotFilters = filters?.filter(({ type }) => {
      return type !== 'HOLDING_TYPE';
    });

    const { activities } =
      await this.activitiesService.getActivitiesForPortfolioCalculator({
        userCurrency,
        userId,
        filters: portfolioSnapshotFilters
      });

    const portfolioCalculator = this.calculatorFactory.createCalculator({
      activities,
      userId,
      calculationType: this.getUserPerformanceCalculationType(user),
      currency: userCurrency,
      filters: portfolioSnapshotFilters,
      subscriptionType: user?.subscription?.type
    });

    const { createdAt, currentValueInBaseCurrency, hasErrors, positions } =
      await portfolioCalculator.getSnapshot();

    const cashDetails = await this.accountService.getCashDetails({
      filters,
      userId,
      currency: userCurrency
    });

    const holdings: PortfolioDetails['holdings'] = [];

    const {
      HOLDING_TYPE: [filterByHoldingType] = [],
      TAG: [filterByTag] = []
    } = groupBy(filters, ({ type }) => {
      return type;
    });

    const isFilteredByClosedHoldings = filterByHoldingType?.id === 'CLOSED';

    let filteredValueInBaseCurrency = currentValueInBaseCurrency;

    const assetProfileIdentifiers = positions.map(({ dataSource, symbol }) => {
      return {
        dataSource,
        symbol
      };
    });

    const symbolProfiles = await this.symbolProfileService.getSymbolProfiles(
      assetProfileIdentifiers
    );

    const cashSymbolProfiles = this.getCashSymbolProfiles(cashDetails);
    symbolProfiles.push(...cashSymbolProfiles);

    const symbolProfileMap: {
      [assetProfileIdentifier: string]: EnhancedAssetProfile;
    } = {};

    for (const symbolProfile of symbolProfiles) {
      symbolProfileMap[
        getAssetProfileIdentifier({
          dataSource: symbolProfile.dataSource,
          symbol: symbolProfile.symbol
        })
      ] = symbolProfile;
    }

    const portfolioItemsNow: {
      [assetProfileIdentifier: string]: PortfolioSnapshotHolding;
    } = {};

    for (const position of positions) {
      portfolioItemsNow[getAssetProfileIdentifier(position)] = position;
    }

    const [marketData1DayAgo, marketData7DaysAgo, marketData30DaysAgo] =
      await Promise.all([
        this.getMarketDataForReferenceDaysAgo({
          assetProfileIdentifiers,
          days: 1
        }),
        this.getMarketDataForReferenceDaysAgo({
          assetProfileIdentifiers,
          days: 7
        }),
        this.getMarketDataForReferenceDaysAgo({
          assetProfileIdentifiers,
          days: 30
        })
      ]);

    for (const {
      activitiesCount,
      dataSource,
      dateOfFirstActivity,
      dividend,
      grossPerformance,
      grossPerformanceWithCurrencyEffect,
      grossPerformancePercentage,
      grossPerformancePercentageWithCurrencyEffect,
      hasMissingExchangeRate,
      investment,
      marketPrice,
      netPerformance,
      netPerformancePercentage,
      netPerformancePercentageWithCurrencyEffectMap,
      netPerformanceWithCurrencyEffectMap,
      quantity,
      symbol,
      tags,
      valueInBaseCurrency
    } of positions) {
      if (!includeAllHoldings) {
        if (isFilteredByClosedHoldings && !quantity.eq(0)) {
          // Ignore positions with a quantity
          continue;
        }

        if (!isFilteredByClosedHoldings && quantity.eq(0)) {
          // Ignore positions without any quantity
          continue;
        }
      }

      const assetProfile =
        symbolProfileMap[getAssetProfileIdentifier({ dataSource, symbol })];

      if (!assetProfile) {
        this.logger.warn(
          `Asset profile not found for ${symbol} (${dataSource})`
        );

        continue;
      }

      let markets: PortfolioPosition['markets'];
      let marketsAdvanced: PortfolioPosition['marketsAdvanced'];

      if (withMarkets) {
        ({ markets, marketsAdvanced } = this.getMarkets({
          assetProfile
        }));
      }

      const assetProfileIdentifier = getAssetProfileIdentifier({
        dataSource,
        symbol
      });

      const performance1DayPercent = this.getPerformanceSinceReferenceDay({
        marketDataReferenceDay: marketData1DayAgo[assetProfileIdentifier],
        marketPrice
      });

      const performance7DaysPercent = this.getPerformanceSinceReferenceDay({
        marketDataReferenceDay: marketData7DaysAgo[assetProfileIdentifier],
        marketPrice
      });

      const performance30DaysPercent = this.getPerformanceSinceReferenceDay({
        marketDataReferenceDay: marketData30DaysAgo[assetProfileIdentifier],
        marketPrice
      });

      holdings.push({
        activitiesCount,
        markets,
        marketsAdvanced,
        marketPrice,
        ...(performance1DayPercent !== undefined
          ? { performance1DayPercent }
          : {}),
        ...(performance7DaysPercent !== undefined
          ? { performance7DaysPercent }
          : {}),
        ...(performance30DaysPercent !== undefined
          ? { performance30DaysPercent }
          : {}),
        tags,
        allocationInPercentage: filteredValueInBaseCurrency.eq(0)
          ? 0
          : valueInBaseCurrency.div(filteredValueInBaseCurrency).toNumber(),
        assetProfile: {
          assetClass: assetProfile.assetClass,
          assetSubClass: assetProfile.assetSubClass,
          countries: assetProfile.countries,
          currency: assetProfile.currency,
          dataSource: assetProfile.dataSource,
          holdings: assetProfile.holdings.map(
            ({ allocationInPercentage, name }) => {
              return {
                allocationInPercentage,
                name,
                valueInBaseCurrency: valueInBaseCurrency
                  .mul(allocationInPercentage)
                  .toNumber()
              };
            }
          ),
          isin: assetProfile.isin,
          name: assetProfile.name,
          sectors: assetProfile.sectors,
          symbol: assetProfile.symbol,
          url: assetProfile.url
        },
        dateOfFirstActivity: parseDate(dateOfFirstActivity),
        dividend: dividend?.toNumber() ?? 0,
        grossPerformance: grossPerformance?.toNumber() ?? 0,
        grossPerformancePercent: grossPerformancePercentage?.toNumber() ?? 0,
        grossPerformancePercentWithCurrencyEffect:
          grossPerformancePercentageWithCurrencyEffect?.toNumber() ?? 0,
        grossPerformanceWithCurrencyEffect:
          grossPerformanceWithCurrencyEffect?.toNumber() ?? 0,
        investment: investment.toNumber(),
        netPerformance: netPerformance?.toNumber() ?? 0,
        netPerformancePercent: netPerformancePercentage?.toNumber() ?? 0,
        netPerformancePercentWithCurrencyEffect:
          netPerformancePercentageWithCurrencyEffectMap?.[
            dateRange
          ]?.toNumber() ?? 0,
        netPerformanceWithCurrencyEffect:
          netPerformanceWithCurrencyEffectMap?.[dateRange]?.toNumber() ?? 0,
        quantity: quantity.toNumber(),
        valueInBaseCurrency: hasMissingExchangeRate
          ? undefined
          : valueInBaseCurrency.toNumber()
      });
    }

    const { accounts, platforms } = await this.getValueOfAccountsAndPlatforms({
      activities,
      filters,
      portfolioItemsNow,
      userCurrency,
      userId,
      withExcludedAccounts
    });

    if (filters?.length === 1 && filterByTag?.id === TAG_ID_EMERGENCY_FUND) {
      const emergencyFundCashPositions = this.getCashPositions({
        cashDetails,
        userCurrency,
        value: filteredValueInBaseCurrency
      });

      const emergencyFundInCash = emergencyFund
        .minus(
          this.getEmergencyFundHoldingsValueInBaseCurrency({
            holdings
          })
        )
        .toNumber();

      filteredValueInBaseCurrency = emergencyFund;

      accounts[UNKNOWN_KEY] = {
        balance: 0,
        currency: userCurrency,
        name: UNKNOWN_KEY,
        valueInBaseCurrency: emergencyFundInCash
      };

      const emergencyFundCashHolding = {
        ...emergencyFundCashPositions[userCurrency],
        investment: emergencyFundInCash,
        valueInBaseCurrency: emergencyFundInCash
      };

      const emergencyFundCashHoldingAssetProfileIdentifier =
        getAssetProfileIdentifier(emergencyFundCashHolding.assetProfile);

      const indexOfEmergencyFundCashHolding = holdings.findIndex(
        ({ assetProfile }) => {
          return (
            getAssetProfileIdentifier(assetProfile) ===
            emergencyFundCashHoldingAssetProfileIdentifier
          );
        }
      );

      if (indexOfEmergencyFundCashHolding >= 0) {
        holdings[indexOfEmergencyFundCashHolding] = emergencyFundCashHolding;
      } else {
        holdings.push(emergencyFundCashHolding);
      }
    }

    let markets: PortfolioDetails['markets'];
    let marketsAdvanced: PortfolioDetails['marketsAdvanced'];

    if (withMarkets) {
      ({ markets, marketsAdvanced } = this.getAggregatedMarkets(holdings));
    }

    let summary: PortfolioSummary | undefined;

    if (withSummary) {
      summary = await this.getSummary({
        filteredValueInBaseCurrency,
        portfolioCalculator,
        userCurrency,
        userId,
        balanceInBaseCurrency: cashDetails.balanceInBaseCurrency,
        emergencyFundHoldingsValueInBaseCurrency:
          this.getEmergencyFundHoldingsValueInBaseCurrency({
            holdings
          }),
        hasCashErrors: Boolean(cashDetails.hasErrors)
      });
    }

    return {
      accounts,
      createdAt,
      hasErrors,
      holdings,
      markets,
      marketsAdvanced,
      platforms,
      summary
    };
  }

  public async getHolding({
    dataSource,
    symbol,
    userId,
    withExcludedActivities = false
  }: {
    userId: string;
    withExcludedActivities?: boolean;
  } & AssetProfileIdentifier): Promise<PortfolioHoldingResponse | undefined> {
    const user = await this.userService.user({ id: userId });
    const userCurrency = this.getUserCurrency(user);

    const holdingFilters: Filter[] = [
      { id: dataSource, type: 'DATA_SOURCE' },
      { id: symbol, type: 'SYMBOL' }
    ];

    let { activities } =
      await this.activitiesService.getActivitiesForPortfolioCalculator({
        userCurrency,
        userId
      });

    let hasActivitiesOfHolding = activities.some(({ assetProfile }) => {
      return (
        assetProfile.dataSource === dataSource && assetProfile.symbol === symbol
      );
    });

    const isExcludedHolding = withExcludedActivities && !hasActivitiesOfHolding;

    if (isExcludedHolding) {
      ({ activities } =
        await this.activitiesService.getActivitiesForPortfolioCalculator({
          userCurrency,
          userId,
          filters: holdingFilters,
          withExcludedAccountsAndActivities: true
        }));

      hasActivitiesOfHolding = activities.length > 0;
    }

    if (!hasActivitiesOfHolding) {
      return undefined;
    }

    const [symbolProfile] = await this.symbolProfileService.getSymbolProfiles([
      { dataSource, symbol }
    ]);

    const assetProfile: PortfolioHoldingResponse['assetProfile'] =
      symbolProfile ?? {
        dataSource,
        symbol,
        assetClass: AssetClass.LIQUIDITY,
        assetSubClass: AssetSubClass.CASH,
        countries: [],
        currency: symbol,
        name: symbol,
        sectors: []
      };

    const portfolioCalculator = this.calculatorFactory.createCalculator({
      activities,
      userId,
      calculationType: this.getUserPerformanceCalculationType(user),
      currency: userCurrency,
      filters: isExcludedHolding ? holdingFilters : undefined,
      usePortfolioSnapshotCache: !isExcludedHolding,
      subscriptionType: user?.subscription?.type
    });

    const holdingBalancesByDate =
      portfolioCalculator.getHoldingBalancesByDate();

    const { positions } = await portfolioCalculator.getSnapshot();

    const holding = positions.find((position) => {
      return position.dataSource === dataSource && position.symbol === symbol;
    });

    if (!holding) {
      return undefined;
    }

    const {
      activitiesCount,
      averagePrice,
      dateOfFirstActivity,
      dividendInBaseCurrency,
      dividendYieldPercent,
      dividendYieldPercentWithCurrencyEffect,
      feeInBaseCurrency,
      grossPerformance,
      grossPerformancePercentage,
      grossPerformancePercentageWithCurrencyEffect,
      grossPerformanceWithCurrencyEffect,
      hasMissingExchangeRate,
      investmentWithCurrencyEffect,
      marketPrice,
      netPerformance,
      netPerformancePercentage,
      netPerformancePercentageWithCurrencyEffectMap,
      netPerformanceWithCurrencyEffectMap,
      quantity,
      tags,
      valueInBaseCurrency
    } = holding;

    const activitiesOfHolding = activities.filter((activity) => {
      return (
        activity.assetProfile.dataSource === dataSource &&
        activity.assetProfile.symbol === symbol
      );
    });

    const historicalData = await this.dataProviderService.getHistorical({
      assetProfileIdentifiers: [{ dataSource, symbol }],
      from: parseISO(dateOfFirstActivity, { in: utc }),
      to: new Date()
    });

    const [firstActivity] = activitiesOfHolding;
    const referenceUnitPrice =
      firstActivity?.unitPriceInAssetProfileCurrency ?? marketPrice;

    const historicalDataArray: HistoricalDataItem[] = [];
    let marketPriceMax = Math.max(referenceUnitPrice, marketPrice);
    let marketPriceMaxDate =
      marketPrice > referenceUnitPrice
        ? new Date()
        : (firstActivity?.date ?? new Date());
    let marketPriceMin = Math.min(referenceUnitPrice, marketPrice);

    const historicalDataItems =
      historicalData[getAssetProfileIdentifier({ dataSource, symbol })];

    if (historicalDataItems) {
      let j = -1;
      for (const [date, { marketPrice }] of Object.entries(
        historicalDataItems
      )) {
        const parsedDate = parseDate(date);

        while (j + 1 < holdingBalancesByDate.length) {
          const nextBalanceDate = parseDate(holdingBalancesByDate[j + 1].date);

          if (
            !nextBalanceDate ||
            !parsedDate ||
            isAfter(nextBalanceDate, parsedDate)
          ) {
            break;
          }

          j++;
        }

        let currentAveragePrice = 0;
        let currentQuantity = 0;

        const holdingBalance = holdingBalancesByDate[j]?.holdings.find(
          ({ symbol: holdingBalanceSymbol }) => {
            return holdingBalanceSymbol === symbol;
          }
        );

        if (holdingBalance) {
          currentAveragePrice = holdingBalance.averagePrice.toNumber();
          currentQuantity = holdingBalance.quantity.toNumber();
        }

        historicalDataArray.push({
          date,
          averagePrice: currentAveragePrice,
          marketPrice:
            historicalDataArray.length > 0 ? marketPrice : currentAveragePrice,
          quantity: currentQuantity
        });

        if (marketPrice > marketPriceMax) {
          marketPriceMax = marketPrice;
          marketPriceMaxDate = parseISO(date);
        }
        marketPriceMin = Math.min(
          marketPrice ?? Number.MAX_SAFE_INTEGER,
          marketPriceMin
        );
      }
    } else {
      // Add historical entry for buy date, if no historical data available
      historicalDataArray.push({
        averagePrice: referenceUnitPrice,
        date: dateOfFirstActivity,
        marketPrice: referenceUnitPrice,
        quantity: firstActivity?.quantity ?? quantity.toNumber()
      });
    }

    const performancePercent =
      this.benchmarkService.calculateChangeInPercentage(
        marketPriceMax,
        marketPrice
      );

    return {
      activitiesCount,
      dateOfFirstActivity,
      marketPrice,
      marketPriceMax,
      marketPriceMin,
      assetProfile: {
        assetClass: assetProfile.assetClass,
        assetSubClass: assetProfile.assetSubClass,
        countries: assetProfile.countries,
        currency: assetProfile.currency,
        dataSource: assetProfile.dataSource,
        isin: assetProfile.isin,
        name: assetProfile.name,
        sectors: assetProfile.sectors,
        symbol: assetProfile.symbol,
        userId: assetProfile.userId
      },
      averagePrice: averagePrice.toNumber(),
      dataProviderInfo: this.dataProviderService
        .getDataProvider(dataSource)
        .getDataProviderInfo(),
      dividendInBaseCurrency: hasMissingExchangeRate
        ? undefined
        : dividendInBaseCurrency.toNumber(),
      dividendYieldPercent: hasMissingExchangeRate
        ? undefined
        : dividendYieldPercent.toNumber(),
      dividendYieldPercentWithCurrencyEffect: hasMissingExchangeRate
        ? undefined
        : dividendYieldPercentWithCurrencyEffect.toNumber(),
      feeInBaseCurrency: hasMissingExchangeRate
        ? undefined
        : feeInBaseCurrency.toNumber(),
      grossPerformance: hasMissingExchangeRate
        ? undefined
        : grossPerformance?.toNumber(),
      grossPerformancePercent: hasMissingExchangeRate
        ? undefined
        : grossPerformancePercentage?.toNumber(),
      grossPerformancePercentWithCurrencyEffect: hasMissingExchangeRate
        ? undefined
        : grossPerformancePercentageWithCurrencyEffect?.toNumber(),
      grossPerformanceWithCurrencyEffect: hasMissingExchangeRate
        ? undefined
        : grossPerformanceWithCurrencyEffect?.toNumber(),
      historicalData: historicalDataArray,
      investmentInBaseCurrencyWithCurrencyEffect: hasMissingExchangeRate
        ? undefined
        : investmentWithCurrencyEffect?.toNumber(),
      netPerformance: hasMissingExchangeRate
        ? undefined
        : netPerformance?.toNumber(),
      netPerformancePercent: hasMissingExchangeRate
        ? undefined
        : netPerformancePercentage?.toNumber(),
      netPerformancePercentWithCurrencyEffect: hasMissingExchangeRate
        ? undefined
        : netPerformancePercentageWithCurrencyEffectMap?.['max']?.toNumber(),
      netPerformanceWithCurrencyEffect: hasMissingExchangeRate
        ? undefined
        : netPerformanceWithCurrencyEffectMap?.['max']?.toNumber(),
      performances: {
        allTimeHigh: {
          performancePercent,
          date: marketPriceMaxDate
        }
      },
      quantity: quantity.toNumber(),
      tags: tags ?? [],
      value: hasMissingExchangeRate ? undefined : valueInBaseCurrency.toNumber()
    };
  }

  public async getPerformance({
    dateRange = DEFAULT_DATE_RANGE,
    filters,
    groupBy,
    userId
  }: {
    dateRange?: DateRange;
    filters?: Filter[];
    groupBy?: Extract<GroupBy, 'year'>;
    userId: string;
    withExcludedAccounts?: boolean;
  }): Promise<PortfolioPerformanceResponse> {
    const user = await this.userService.user({ id: userId });
    const userCurrency = this.getUserCurrency(user);

    const [accountBalanceItems, { activities }] = await Promise.all([
      this.accountBalanceService.getAccountBalanceItems({
        filters,
        userId,
        userCurrency
      }),
      this.activitiesService.getActivitiesForPortfolioCalculator({
        filters,
        userCurrency,
        userId
      })
    ]);

    if (accountBalanceItems.length === 0 && activities.length === 0) {
      return {
        chart: [],
        dateOfFirstActivity: undefined,
        hasErrors: false,
        performance: {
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
        }
      };
    }

    const portfolioCalculator = this.calculatorFactory.createCalculator({
      accountBalanceItems,
      activities,
      filters,
      userId,
      calculationType: this.getUserPerformanceCalculationType(user),
      currency: userCurrency,
      subscriptionType: user?.subscription?.type
    });

    const { errors, hasErrors, historicalData } =
      await portfolioCalculator.getSnapshot();

    const { endDate, startDate } = getIntervalFromDateRange({ dateRange });

    const { chart: chartOfDateRange } =
      await portfolioCalculator.getPerformance({
        end: endDate,
        start: startDate
      });

    // An expired portfolio snapshot can end before the date range until its
    // computation in the background is complete. In this case, the performance
    // in the date range is not known, but the latest values are available.
    const latestHistoricalDataItem = historicalData.at(-1);
    const latestHistoricalDataItemDate = latestHistoricalDataItem
      ? parseDate(latestHistoricalDataItem.date)
      : undefined;

    const latestValues =
      latestHistoricalDataItem &&
      latestHistoricalDataItemDate &&
      isBefore(latestHistoricalDataItemDate, startDate)
        ? latestHistoricalDataItem
        : undefined;

    const {
      dividendInBaseCurrency = 0,
      dividendInPercentageWithCurrencyEffect = 0,
      netPerformance = 0,
      netPerformanceInPercentage = 0,
      netPerformanceInPercentageWithCurrencyEffect = 0,
      netPerformanceWithCurrencyEffect = 0,
      netWorth,
      totalInvestment = 0,
      totalInvestmentValueWithCurrencyEffect = 0,
      valueWithCurrencyEffect = 0
    } = chartOfDateRange?.at(-1) ?? {
      dividendInBaseCurrency: 0,
      dividendInPercentageWithCurrencyEffect: 0,
      netPerformance: 0,
      netPerformanceInPercentage: 0,
      netPerformanceInPercentageWithCurrencyEffect: 0,
      netPerformanceWithCurrencyEffect: 0,
      netWorth: latestValues?.netWorth ?? 0,
      totalInvestment: latestValues?.totalInvestment ?? 0,
      totalInvestmentValueWithCurrencyEffect:
        latestValues?.totalInvestmentValueWithCurrencyEffect ?? 0,
      valueWithCurrencyEffect: latestValues?.valueWithCurrencyEffect ?? 0
    };

    const chart =
      groupBy === 'year'
        ? await this.getPerformanceByYear({
            chartOfDateRange,
            endDate,
            portfolioCalculator,
            startDate
          })
        : chartOfDateRange;

    return {
      chart,
      errors,
      hasErrors,
      dateOfFirstActivity: parseDate(historicalData[0]?.date),
      performance: {
        dividendInBaseCurrency,
        netPerformance,
        netPerformanceWithCurrencyEffect,
        totalInvestment,
        totalInvestmentValueWithCurrencyEffect,
        currentNetWorth: netWorth,
        currentValueInBaseCurrency: valueWithCurrencyEffect,
        dividendPercentageWithCurrencyEffect:
          dividendInPercentageWithCurrencyEffect,
        netPerformancePercentage: netPerformanceInPercentage,
        netPerformancePercentageWithCurrencyEffect:
          netPerformanceInPercentageWithCurrencyEffect
      }
    };
  }

  public async getReport({
    userId
  }: {
    userId: string;
  }): Promise<PortfolioReportResponse> {
    const user = await this.userService.user({ id: userId });

    // The rules are evaluated against the portfolio of the (potentially
    // impersonated) user, while the translations follow the language of the
    // authenticated user
    const userSettings = resolveUserSettings({
      impersonationUserSettings: user?.settings?.settings as UserSettings,
      userSettings: this.request.user.settings.settings as UserSettings
    });

    const languageCode = userSettings.language ?? DEFAULT_LANGUAGE_CODE;

    const { accounts, holdings, markets, marketsAdvanced, summary } =
      await this.getDetails({
        user,
        userId,
        withMarkets: true,
        withSummary: true
      });

    const cashBalanceInBaseCurrency =
      summary?.cash === undefined
        ? (summary?.totalCashInBaseCurrency ?? 0)
        : new Big(summary.cash).plus(summary.emergencyFund.cash).toNumber();

    const emergencyFundInBaseCurrency = userSettings.emergencyFund ?? 0;

    const emergencyFundHoldingsValueInBaseCurrency =
      this.getEmergencyFundHoldingsValueInBaseCurrency({ holdings });

    const totalEmergencyFundInBaseCurrency = this.getTotalEmergencyFund({
      emergencyFundHoldingsValueInBaseCurrency,
      userSettings
    }).toNumber();

    const hasOpenHoldings = holdings.length > 0;

    const marketsAdvancedTotalInBaseCurrency = getSum(
      Object.values(marketsAdvanced ?? {}).map(({ valueInBaseCurrency }) => {
        return new Big(valueInBaseCurrency ?? 0);
      })
    ).toNumber();

    const marketsTotalInBaseCurrency = getSum(
      Object.values(markets ?? {}).map(({ valueInBaseCurrency }) => {
        return new Big(valueInBaseCurrency ?? 0);
      })
    ).toNumber();

    const categories: PortfolioReportResponse['xRay']['categories'] = [
      {
        key: 'liquidity',
        name: this.i18nService.getTranslation({
          languageCode,
          id: 'rule.liquidity.category'
        }),
        rules:
          summary?.cash === undefined
            ? undefined
            : await this.rulesService.evaluate(
                [
                  new BuyingPower({
                    languageCode,
                    buyingPower: summary.cash,
                    exchangeRateDataService: this.exchangeRateDataService,
                    i18nService: this.i18nService
                  })
                ],
                userSettings
              )
      },
      {
        key: 'emergencyFund',
        name: this.i18nService.getTranslation({
          languageCode,
          id: 'rule.emergencyFund.category'
        }),
        rules: await this.rulesService.evaluate(
          [
            new EmergencyFundSetup({
              languageCode,
              emergencyFundInBaseCurrency: totalEmergencyFundInBaseCurrency,
              exchangeRateDataService: this.exchangeRateDataService,
              i18nService: this.i18nService
            }),
            // The coverage is only meaningful once an emergency fund has been
            // set up, either by an amount or by the tagged holdings
            ...(totalEmergencyFundInBaseCurrency > 0
              ? [
                  new EmergencyFundCoverage({
                    cashBalanceInBaseCurrency,
                    emergencyFundHoldingsValueInBaseCurrency,
                    emergencyFundInBaseCurrency,
                    languageCode,
                    exchangeRateDataService: this.exchangeRateDataService,
                    i18nService: this.i18nService
                  })
                ]
              : [])
          ],
          userSettings
        )
      },
      {
        key: 'currencyClusterRisk',
        name: this.i18nService.getTranslation({
          languageCode,
          id: 'rule.currencyClusterRisk.category'
        }),
        rules: hasOpenHoldings
          ? await this.rulesService.evaluate(
              [
                new CurrencyClusterRiskBaseCurrencyCurrentInvestment({
                  holdings,
                  languageCode,
                  exchangeRateDataService: this.exchangeRateDataService,
                  i18nService: this.i18nService
                }),
                new CurrencyClusterRiskCurrentInvestment({
                  holdings,
                  languageCode,
                  exchangeRateDataService: this.exchangeRateDataService,
                  i18nService: this.i18nService
                })
              ],
              userSettings
            )
          : undefined
      },
      {
        key: 'assetClassClusterRisk',
        name: this.i18nService.getTranslation({
          languageCode,
          id: 'rule.assetClassClusterRisk.category'
        }),
        rules: hasOpenHoldings
          ? await this.rulesService.evaluate(
              [
                new AssetClassClusterRiskEquity({
                  holdings,
                  languageCode,
                  exchangeRateDataService: this.exchangeRateDataService,
                  i18nService: this.i18nService
                }),
                new AssetClassClusterRiskFixedIncome({
                  holdings,
                  languageCode,
                  exchangeRateDataService: this.exchangeRateDataService,
                  i18nService: this.i18nService
                })
              ],
              userSettings
            )
          : undefined
      },
      {
        key: 'accountClusterRisk',
        name: this.i18nService.getTranslation({
          languageCode,
          id: 'rule.accountClusterRisk.category'
        }),
        rules:
          (summary?.activityCount ?? 0) > 0
            ? await this.rulesService.evaluate(
                [
                  new AccountClusterRiskCurrentInvestment({
                    accounts,
                    languageCode,
                    exchangeRateDataService: this.exchangeRateDataService,
                    i18nService: this.i18nService
                  }),
                  new AccountClusterRiskSingleAccount({
                    accounts,
                    languageCode,
                    exchangeRateDataService: this.exchangeRateDataService,
                    i18nService: this.i18nService
                  })
                ],
                userSettings
              )
            : undefined
      },
      {
        key: 'economicMarketClusterRisk',
        name: this.i18nService.getTranslation({
          languageCode,
          id: 'rule.economicMarketClusterRisk.category'
        }),
        rules: hasOpenHoldings
          ? await this.rulesService.evaluate(
              [
                new EconomicMarketClusterRiskDevelopedMarkets({
                  languageCode,
                  currentValueInBaseCurrency: marketsTotalInBaseCurrency,
                  developedMarketsValueInBaseCurrency:
                    markets?.developedMarkets.valueInBaseCurrency ?? 0,
                  exchangeRateDataService: this.exchangeRateDataService,
                  i18nService: this.i18nService
                }),
                new EconomicMarketClusterRiskEmergingMarkets({
                  languageCode,
                  currentValueInBaseCurrency: marketsTotalInBaseCurrency,
                  emergingMarketsValueInBaseCurrency:
                    markets?.emergingMarkets.valueInBaseCurrency ?? 0,
                  exchangeRateDataService: this.exchangeRateDataService,
                  i18nService: this.i18nService
                })
              ],
              userSettings
            )
          : undefined
      },
      {
        key: 'regionalMarketClusterRisk',
        name: this.i18nService.getTranslation({
          languageCode,
          id: 'rule.regionalMarketClusterRisk.category'
        }),
        rules: hasOpenHoldings
          ? await this.rulesService.evaluate(
              [
                new RegionalMarketClusterRiskAsiaPacific({
                  languageCode,
                  asiaPacificValueInBaseCurrency:
                    marketsAdvanced?.asiaPacific.valueInBaseCurrency ?? 0,
                  currentValueInBaseCurrency:
                    marketsAdvancedTotalInBaseCurrency,
                  exchangeRateDataService: this.exchangeRateDataService,
                  i18nService: this.i18nService
                }),
                new RegionalMarketClusterRiskEmergingMarkets({
                  languageCode,
                  currentValueInBaseCurrency:
                    marketsAdvancedTotalInBaseCurrency,
                  emergingMarketsValueInBaseCurrency:
                    marketsAdvanced?.emergingMarkets.valueInBaseCurrency ?? 0,
                  exchangeRateDataService: this.exchangeRateDataService,
                  i18nService: this.i18nService
                }),
                new RegionalMarketClusterRiskEurope({
                  languageCode,
                  currentValueInBaseCurrency:
                    marketsAdvancedTotalInBaseCurrency,
                  europeValueInBaseCurrency:
                    marketsAdvanced?.europe.valueInBaseCurrency ?? 0,
                  exchangeRateDataService: this.exchangeRateDataService,
                  i18nService: this.i18nService
                }),
                new RegionalMarketClusterRiskJapan({
                  languageCode,
                  currentValueInBaseCurrency:
                    marketsAdvancedTotalInBaseCurrency,
                  japanValueInBaseCurrency:
                    marketsAdvanced?.japan.valueInBaseCurrency ?? 0,
                  exchangeRateDataService: this.exchangeRateDataService,
                  i18nService: this.i18nService
                }),
                new RegionalMarketClusterRiskNorthAmerica({
                  languageCode,
                  currentValueInBaseCurrency:
                    marketsAdvancedTotalInBaseCurrency,
                  northAmericaValueInBaseCurrency:
                    marketsAdvanced?.northAmerica.valueInBaseCurrency ?? 0,
                  exchangeRateDataService: this.exchangeRateDataService,
                  i18nService: this.i18nService
                })
              ],
              userSettings
            )
          : undefined
      },
      {
        key: 'fees',
        name: this.i18nService.getTranslation({
          languageCode,
          id: 'rule.fees.category'
        }),
        rules: await this.rulesService.evaluate(
          [
            new FeeRatioTotalInvestmentVolume({
              languageCode,
              exchangeRateDataService: this.exchangeRateDataService,
              fees: summary?.fees ?? 0,
              i18nService: this.i18nService,
              totalInvestmentVolumeInBaseCurrency:
                (summary?.totalBuy ?? 0) + (summary?.totalSell ?? 0)
            })
          ],
          userSettings
        )
      }
    ];

    return {
      xRay: {
        categories,
        statistics: this.getReportStatistics(
          categories.flatMap(({ rules }) => {
            return rules ?? [];
          })
        )
      }
    };
  }

  public async updateTags({
    dataSource,
    symbol,
    tags,
    userId
  }: {
    tags: Tag[];
    userId: string;
  } & AssetProfileIdentifier) {
    await this.activitiesService.assignTags({
      dataSource,
      symbol,
      tags,
      userId
    });
  }

  private getAggregatedMarkets(holdings: PortfolioPosition[]): {
    markets: PortfolioDetails['markets'];
    marketsAdvanced: PortfolioDetails['marketsAdvanced'];
  } {
    const markets: Record<
      Market,
      {
        id: Market;
        valueInBaseCurrency: number;
        valueInPercentage: number;
      }
    > = {
      [UNKNOWN_KEY]: {
        id: UNKNOWN_KEY,
        valueInBaseCurrency: 0,
        valueInPercentage: 0
      },
      developedMarkets: {
        id: 'developedMarkets',
        valueInBaseCurrency: 0,
        valueInPercentage: 0
      },
      emergingMarkets: {
        id: 'emergingMarkets',
        valueInBaseCurrency: 0,
        valueInPercentage: 0
      },
      otherMarkets: {
        id: 'otherMarkets',
        valueInBaseCurrency: 0,
        valueInPercentage: 0
      }
    };

    const marketsAdvanced: Record<
      MarketAdvanced,
      {
        id: MarketAdvanced;
        valueInBaseCurrency: number;
        valueInPercentage: number;
      }
    > = {
      [UNKNOWN_KEY]: {
        id: UNKNOWN_KEY,
        valueInBaseCurrency: 0,
        valueInPercentage: 0
      },
      asiaPacific: {
        id: 'asiaPacific',
        valueInBaseCurrency: 0,
        valueInPercentage: 0
      },
      emergingMarkets: {
        id: 'emergingMarkets',
        valueInBaseCurrency: 0,
        valueInPercentage: 0
      },
      europe: {
        id: 'europe',
        valueInBaseCurrency: 0,
        valueInPercentage: 0
      },
      japan: {
        id: 'japan',
        valueInBaseCurrency: 0,
        valueInPercentage: 0
      },
      northAmerica: {
        id: 'northAmerica',
        valueInBaseCurrency: 0,
        valueInPercentage: 0
      },
      otherMarkets: {
        id: 'otherMarkets',
        valueInBaseCurrency: 0,
        valueInPercentage: 0
      }
    };

    for (const position of holdings) {
      const value = position.valueInBaseCurrency ?? 0;

      if (
        position.assetProfile.countries.length > 0 &&
        position.markets &&
        position.marketsAdvanced
      ) {
        markets.developedMarkets.valueInBaseCurrency +=
          position.markets.developedMarkets * value;
        markets.emergingMarkets.valueInBaseCurrency +=
          position.markets.emergingMarkets * value;
        markets.otherMarkets.valueInBaseCurrency +=
          position.markets.otherMarkets * value;

        marketsAdvanced.asiaPacific.valueInBaseCurrency +=
          position.marketsAdvanced.asiaPacific * value;
        marketsAdvanced.emergingMarkets.valueInBaseCurrency +=
          position.marketsAdvanced.emergingMarkets * value;
        marketsAdvanced.europe.valueInBaseCurrency +=
          position.marketsAdvanced.europe * value;
        marketsAdvanced.japan.valueInBaseCurrency +=
          position.marketsAdvanced.japan * value;
        marketsAdvanced.northAmerica.valueInBaseCurrency +=
          position.marketsAdvanced.northAmerica * value;
        marketsAdvanced.otherMarkets.valueInBaseCurrency +=
          position.marketsAdvanced.otherMarkets * value;
      } else {
        markets[UNKNOWN_KEY].valueInBaseCurrency += value;
        marketsAdvanced[UNKNOWN_KEY].valueInBaseCurrency += value;
      }
    }

    const marketsTotalInBaseCurrency = getSum(
      Object.values(markets).map(({ valueInBaseCurrency }) => {
        return new Big(valueInBaseCurrency);
      })
    ).toNumber();

    for (const market of Object.values(markets)) {
      market.valueInPercentage =
        marketsTotalInBaseCurrency === 0
          ? 0
          : market.valueInBaseCurrency / marketsTotalInBaseCurrency;
    }

    const marketsAdvancedTotal =
      marketsAdvanced.asiaPacific.valueInBaseCurrency +
      marketsAdvanced.emergingMarkets.valueInBaseCurrency +
      marketsAdvanced.europe.valueInBaseCurrency +
      marketsAdvanced.japan.valueInBaseCurrency +
      marketsAdvanced.northAmerica.valueInBaseCurrency +
      marketsAdvanced.otherMarkets.valueInBaseCurrency +
      marketsAdvanced[UNKNOWN_KEY].valueInBaseCurrency;

    for (const market of Object.values(marketsAdvanced)) {
      market.valueInPercentage =
        marketsAdvancedTotal === 0
          ? 0
          : market.valueInBaseCurrency / marketsAdvancedTotal;
    }

    return { markets, marketsAdvanced };
  }

  private getCashPositions({
    cashDetails,
    userCurrency,
    value
  }: {
    cashDetails: CashDetails;
    userCurrency: string;
    value: Big;
  }) {
    const cashPositions: { [currency: string]: PortfolioPosition } = {
      [userCurrency]: this.getInitialCashPosition({
        balance: 0,
        currency: userCurrency
      })
    };

    for (const account of cashDetails.accounts) {
      const accountCurrency = account.currency ?? userCurrency;
      const convertedBalance = this.exchangeRateDataService.toCurrency(
        account.balance,
        accountCurrency,
        userCurrency
      );

      if (!convertedBalance) {
        continue;
      }

      if (cashPositions[accountCurrency]) {
        cashPositions[accountCurrency].investment += convertedBalance;
        cashPositions[accountCurrency].valueInBaseCurrency =
          (cashPositions[accountCurrency].valueInBaseCurrency ?? 0) +
          convertedBalance;
      } else {
        cashPositions[accountCurrency] = this.getInitialCashPosition({
          balance: convertedBalance,
          currency: accountCurrency
        });
      }
    }

    for (const cashPosition of Object.values(cashPositions)) {
      // Calculate allocations for each currency
      cashPosition.allocationInPercentage = value.gt(0)
        ? new Big(cashPosition.valueInBaseCurrency ?? 0).div(value).toNumber()
        : 0;
    }

    return cashPositions;
  }

  private getCashSymbolProfiles(cashDetails: CashDetails) {
    const cashSymbols = [
      ...new Set(
        cashDetails.accounts
          .map(({ currency }) => {
            return currency;
          })
          .filter((currency): currency is string => {
            return Boolean(currency);
          })
      )
    ];

    return cashSymbols.map<EnhancedAssetProfile>((currency) => {
      const account = cashDetails.accounts.find(
        ({ currency: accountCurrency }) => {
          return accountCurrency === currency;
        }
      );

      return {
        currency,
        activitiesCount: 0,
        assetClass: AssetClass.LIQUIDITY,
        assetSubClass: AssetSubClass.CASH,
        countries: [],
        createdAt: account?.createdAt ?? new Date(),
        dataSource: this.dataProviderService.getDataSourceForExchangeRates(),
        holdings: [],
        id: currency,
        isActive: true,
        name: currency,
        sectors: [],
        symbol: currency,
        updatedAt: account?.updatedAt ?? new Date()
      };
    });
  }

  private getDividendsByGroup({
    dividends,
    groupBy
  }: {
    dividends: InvestmentItem[];
    groupBy: GroupBy;
  }): InvestmentItem[] {
    if (dividends.length === 0) {
      return [];
    }

    const dividendsByGroup: InvestmentItem[] = [];
    let currentDate: Date | undefined;
    let investmentByGroup = new Big(0);

    for (const [index, dividend] of dividends.entries()) {
      const dividendDate = parseDate(dividend.date);

      if (!dividendDate) {
        continue;
      }

      if (
        currentDate &&
        isSameYear(dividendDate, currentDate) &&
        (groupBy === 'year' || isSameMonth(dividendDate, currentDate))
      ) {
        // Same group: Add up dividends

        investmentByGroup = investmentByGroup.plus(dividend.investment);
      } else {
        // New group: Store previous group and reset

        if (currentDate) {
          dividendsByGroup.push({
            date: format(
              set(currentDate, {
                date: 1,
                month: groupBy === 'year' ? 0 : currentDate.getMonth()
              }),
              DATE_FORMAT
            ),
            investment: investmentByGroup.toNumber()
          });
        }

        currentDate = dividendDate;
        investmentByGroup = new Big(dividend.investment);
      }

      if (index === dividends.length - 1 && currentDate) {
        // Store current month (latest order)
        dividendsByGroup.push({
          date: format(
            set(currentDate, {
              date: 1,
              month: groupBy === 'year' ? 0 : currentDate.getMonth()
            }),
            DATE_FORMAT
          ),
          investment: investmentByGroup.toNumber()
        });
      }
    }

    return dividendsByGroup;
  }

  private getEmergencyFundHoldingsValueInBaseCurrency({
    holdings
  }: {
    holdings: PortfolioDetails['holdings'];
  }) {
    // TODO: Use current value of activities instead of holdings
    // tagged with EMERGENCY_FUND_TAG_ID
    const emergencyFundHoldings = holdings.filter(({ tags }) => {
      return (
        tags?.some(({ id }) => {
          return id === TAG_ID_EMERGENCY_FUND;
        }) ?? false
      );
    });

    let valueInBaseCurrencyOfEmergencyFundHoldings = new Big(0);

    for (const { valueInBaseCurrency } of emergencyFundHoldings) {
      valueInBaseCurrencyOfEmergencyFundHoldings =
        valueInBaseCurrencyOfEmergencyFundHoldings.plus(
          valueInBaseCurrency ?? 0
        );
    }

    return valueInBaseCurrencyOfEmergencyFundHoldings.toNumber();
  }

  private getInitialCashPosition({
    balance,
    currency
  }: {
    balance: number;
    currency: string;
  }): PortfolioPosition {
    return {
      activitiesCount: 0,
      allocationInPercentage: 0,
      assetProfile: {
        currency,
        assetClass: AssetClass.LIQUIDITY,
        assetSubClass: AssetSubClass.CASH,
        countries: [],
        dataSource: this.dataProviderService.getDataSourceForExchangeRates(),
        holdings: [],
        name: currency,
        sectors: [],
        symbol: currency
      },
      dateOfFirstActivity: undefined,
      dividend: 0,
      grossPerformance: 0,
      grossPerformancePercent: 0,
      grossPerformancePercentWithCurrencyEffect: 0,
      grossPerformanceWithCurrencyEffect: 0,
      investment: balance,
      marketPrice: 0,
      netPerformance: 0,
      netPerformancePercent: 0,
      netPerformancePercentWithCurrencyEffect: 0,
      netPerformanceWithCurrencyEffect: 0,
      quantity: 0,
      tags: [],
      valueInBaseCurrency: balance
    };
  }

  private getMarkets({ assetProfile }: { assetProfile: EnhancedAssetProfile }) {
    const markets = {
      [UNKNOWN_KEY]: 0,
      developedMarkets: 0,
      emergingMarkets: 0,
      otherMarkets: 0
    };
    const marketsAdvanced = {
      [UNKNOWN_KEY]: 0,
      asiaPacific: 0,
      emergingMarkets: 0,
      europe: 0,
      japan: 0,
      northAmerica: 0,
      otherMarkets: 0
    };

    if (assetProfile.countries.length > 0) {
      for (const country of assetProfile.countries) {
        if (developedMarkets.includes(country.code)) {
          markets.developedMarkets = new Big(markets.developedMarkets)
            .plus(country.weight)
            .toNumber();
        } else if (emergingMarkets.includes(country.code)) {
          markets.emergingMarkets = new Big(markets.emergingMarkets)
            .plus(country.weight)
            .toNumber();
        } else {
          markets.otherMarkets = new Big(markets.otherMarkets)
            .plus(country.weight)
            .toNumber();
        }

        if (country.code === 'JP') {
          marketsAdvanced.japan = new Big(marketsAdvanced.japan)
            .plus(country.weight)
            .toNumber();
        } else if (country.code === 'CA' || country.code === 'US') {
          marketsAdvanced.northAmerica = new Big(marketsAdvanced.northAmerica)
            .plus(country.weight)
            .toNumber();
        } else if (asiaPacificMarkets.includes(country.code)) {
          marketsAdvanced.asiaPacific = new Big(marketsAdvanced.asiaPacific)
            .plus(country.weight)
            .toNumber();
        } else if (emergingMarkets.includes(country.code)) {
          marketsAdvanced.emergingMarkets = new Big(
            marketsAdvanced.emergingMarkets
          )
            .plus(country.weight)
            .toNumber();
        } else if (europeMarkets.includes(country.code)) {
          marketsAdvanced.europe = new Big(marketsAdvanced.europe)
            .plus(country.weight)
            .toNumber();
        } else {
          marketsAdvanced.otherMarkets = new Big(marketsAdvanced.otherMarkets)
            .plus(country.weight)
            .toNumber();
        }
      }
    }

    markets[UNKNOWN_KEY] = new Big(1)
      .minus(markets.developedMarkets)
      .minus(markets.emergingMarkets)
      .minus(markets.otherMarkets)
      .toNumber();

    marketsAdvanced[UNKNOWN_KEY] = new Big(1)
      .minus(marketsAdvanced.asiaPacific)
      .minus(marketsAdvanced.emergingMarkets)
      .minus(marketsAdvanced.europe)
      .minus(marketsAdvanced.japan)
      .minus(marketsAdvanced.northAmerica)
      .minus(marketsAdvanced.otherMarkets)
      .toNumber();

    return { markets, marketsAdvanced };
  }

  /**
   * Returns one chart item per calendar year of the date range, dated on
   * 1 January. Each year stands alone and is not accumulated, so its values
   * are the same as for the date range of the year (e.g. '2024'), clipped to
   * the requested date range. The investment is the sum of the year, the other
   * values are the ones at the end of the year. The first chart item of the
   * date range carries the values at its start date and belongs to the
   * previous period, like 31 December for a calendar year, so the years before
   * the first activity have no chart item.
   */
  private async getPerformanceByYear({
    chartOfDateRange,
    endDate,
    portfolioCalculator,
    startDate
  }: {
    chartOfDateRange: HistoricalDataItem[];
    endDate: Date;
    portfolioCalculator: PortfolioCalculator;
    startDate: Date;
  }): Promise<HistoricalDataItem[]> {
    const chart: HistoricalDataItem[] = [];

    const years = uniq(
      chartOfDateRange.slice(1).map(({ date }) => {
        return date.substring(0, 4);
      })
    );

    for (const [index, year] of years.entries()) {
      const { endDate: endDateOfYear, startDate: startDateOfYear } =
        getIntervalFromDateRange({ dateRange: year });

      const { chart: chartOfYear } = await portfolioCalculator.getPerformance({
        end: min([endDate, endDateOfYear]),
        start: index === 0 ? startDate : startDateOfYear
      });

      let investmentValueWithCurrencyEffect = new Big(0);

      for (const historicalDataItem of chartOfYear.slice(1)) {
        investmentValueWithCurrencyEffect =
          investmentValueWithCurrencyEffect.plus(
            historicalDataItem.investmentValueWithCurrencyEffect ?? 0
          );
      }

      chart.push({
        ...chartOfYear.at(-1),
        date: `${year}-01-01`,
        investmentValueWithCurrencyEffect:
          investmentValueWithCurrencyEffect.toNumber()
      });
    }

    return chart;
  }

  private getReportStatistics(
    evaluatedRules: PortfolioReportRule[]
  ): PortfolioReportResponse['xRay']['statistics'] {
    const rulesActiveCount = Object.values(evaluatedRules)
      .flat()
      .filter((rule) => {
        return rule?.isActive === true;
      }).length;

    const rulesFulfilledCount = Object.values(evaluatedRules)
      .flat()
      .filter((rule) => {
        return rule?.value === true;
      }).length;

    return { rulesActiveCount, rulesFulfilledCount };
  }

  private getStreaks({
    investments,
    savingsRate
  }: {
    investments: InvestmentItem[];
    savingsRate: number;
  }) {
    let currentStreak = 0;
    let longestStreak = 0;

    for (const { investment } of investments) {
      if (investment >= savingsRate) {
        currentStreak++;
        longestStreak = Math.max(longestStreak, currentStreak);
      } else {
        currentStreak = 0;
      }
    }

    return { currentStreak, longestStreak };
  }

  private async getSummary({
    balanceInBaseCurrency,
    emergencyFundHoldingsValueInBaseCurrency,
    filteredValueInBaseCurrency,
    hasCashErrors = false,
    portfolioCalculator,
    userCurrency,
    userId
  }: {
    balanceInBaseCurrency: number;
    emergencyFundHoldingsValueInBaseCurrency: number;
    filteredValueInBaseCurrency: Big;
    hasCashErrors?: boolean;
    portfolioCalculator: PortfolioCalculator;
    userCurrency: string;
    userId: string;
  }): Promise<PortfolioSummary> {
    const user = await this.userService.user({ id: userId });

    const { activities } =
      await this.activitiesService.getActivitiesForPortfolioCalculator({
        userCurrency,
        userId,
        withExcludedAccountsAndActivities: true
      });

    const excludedActivities: Activity[] = [];
    const nonExcludedActivities: Activity[] = [];

    for (const activity of activities) {
      if (this.isExcludedFromAnalysis(activity)) {
        excludedActivities.push(activity);
      } else {
        nonExcludedActivities.push(activity);
      }
    }

    const {
      dividendYieldPercent,
      dividendYieldPercentWithCurrencyEffect,
      errors,
      totalCashInBaseCurrency,
      totalInvestment,
      totalInvestmentWithCurrencyEffect,
      currentValueInBaseCurrency: totalAssetsInBaseCurrency
    } = await portfolioCalculator.getSnapshot();

    const { performance } = await this.getPerformance({
      userId
    });

    const {
      currentValueInBaseCurrency,
      dividendInBaseCurrency,
      dividendPercentageWithCurrencyEffect,
      netPerformance,
      netPerformancePercentage,
      netPerformancePercentageWithCurrencyEffect,
      netPerformanceWithCurrencyEffect
    } = performance;

    const totalEmergencyFund = this.getTotalEmergencyFund({
      emergencyFundHoldingsValueInBaseCurrency,
      userSettings: user?.settings?.settings as UserSettings
    });

    const dateOfFirstActivity = portfolioCalculator.getStartDate();

    const fees = await portfolioCalculator.getFeesInBaseCurrency();
    const interest = await portfolioCalculator.getInterestInBaseCurrency();

    const liabilities =
      await portfolioCalculator.getLiabilitiesInBaseCurrency();

    const totalBuy = this.getSumOfActivityType({
      userCurrency,
      activities: nonExcludedActivities,
      activityType: 'BUY'
    }).toNumber();

    const totalSell = this.getSumOfActivityType({
      userCurrency,
      activities: nonExcludedActivities,
      activityType: 'SELL'
    }).toNumber();

    const cash = hasCashErrors
      ? undefined
      : new Big(balanceInBaseCurrency)
          .minus(totalEmergencyFund)
          .plus(emergencyFundHoldingsValueInBaseCurrency)
          .toNumber();

    const [
      cashDetailsWithExcludedAccounts,
      {
        hasErrors: hasExcludedActivitiesErrors,
        value: valueOfExcludedActivitiesInBaseCurrency
      }
    ] = await Promise.all([
      this.accountService.getCashDetails({
        userId,
        currency: userCurrency,
        withExcludedAccounts: true
      }),
      this.getValueOfExcludedActivitiesInBaseCurrency({
        userCurrency,
        activities: excludedActivities,
        subscriptionType: user?.subscription?.type
      })
    ]);

    const hasMissingExchangeRates =
      hasCashErrors ||
      Boolean(cashDetailsWithExcludedAccounts.hasErrors) ||
      hasExcludedActivitiesErrors ||
      Boolean(
        errors?.some(({ reason }) => {
          return reason === 'MISSING_EXCHANGE_RATE';
        })
      );

    const excludedBalanceInBaseCurrency = new Big(
      cashDetailsWithExcludedAccounts.balanceInBaseCurrency
    ).minus(balanceInBaseCurrency);

    const excludedAccountsAndActivities = excludedBalanceInBaseCurrency
      .plus(valueOfExcludedActivitiesInBaseCurrency)
      .toNumber();

    // Exclude emergency fund from the financial independence calculation
    const fireWealthInBaseCurrency = new Big(totalAssetsInBaseCurrency).minus(
      totalEmergencyFund
    );

    const netWorth = new Big(totalAssetsInBaseCurrency)
      .plus(excludedAccountsAndActivities)
      .minus(liabilities)
      .toNumber();

    const daysInMarket = dateOfFirstActivity
      ? differenceInDays(new Date(), dateOfFirstActivity)
      : 0;

    const annualizedPerformancePercent = getAnnualizedPerformancePercent({
      daysInMarket,
      netPerformancePercentage: new Big(netPerformancePercentage)
    })?.toNumber();

    const annualizedPerformancePercentWithCurrencyEffect =
      getAnnualizedPerformancePercent({
        daysInMarket,
        netPerformancePercentage: new Big(
          netPerformancePercentageWithCurrencyEffect
        )
      })?.toNumber();

    return {
      annualizedPerformancePercent,
      annualizedPerformancePercentWithCurrencyEffect,
      cash,
      currentValueInBaseCurrency,
      dateOfFirstActivity,
      dividendInBaseCurrency,
      dividendPercentageWithCurrencyEffect,
      excludedAccountsAndActivities,
      netPerformance,
      netPerformancePercentage,
      netPerformancePercentageWithCurrencyEffect,
      netPerformanceWithCurrencyEffect,
      totalBuy,
      totalSell,
      activityCount: activities.filter(({ type }) => {
        return ['BUY', 'SELL'].includes(type);
      }).length,
      dividendYieldPercent: dividendYieldPercent.toNumber(),
      dividendYieldPercentWithCurrencyEffect:
        dividendYieldPercentWithCurrencyEffect.toNumber(),
      emergencyFund: {
        assets: emergencyFundHoldingsValueInBaseCurrency,
        cash: totalEmergencyFund
          .minus(emergencyFundHoldingsValueInBaseCurrency)
          .toNumber(),
        total: totalEmergencyFund.toNumber()
      },
      fees: fees.toNumber(),
      filteredValueInBaseCurrency: filteredValueInBaseCurrency.toNumber(),
      filteredValueInPercentage: netWorth
        ? filteredValueInBaseCurrency.div(netWorth).toNumber()
        : undefined,
      fireWealth: {
        today: {
          valueInBaseCurrency: fireWealthInBaseCurrency.gt(0)
            ? fireWealthInBaseCurrency.toNumber()
            : 0
        }
      },
      grossPerformance: new Big(netPerformance).plus(fees).toNumber(),
      grossPerformanceWithCurrencyEffect: new Big(
        netPerformanceWithCurrencyEffect
      )
        .plus(fees)
        .toNumber(),
      ...(hasMissingExchangeRates ? { hasMissingExchangeRates: true } : {}),
      interestInBaseCurrency: interest.toNumber(),
      liabilitiesInBaseCurrency: liabilities.toNumber(),
      totalAssetsInBaseCurrency: totalAssetsInBaseCurrency.toNumber(),
      totalCashInBaseCurrency: totalCashInBaseCurrency.toNumber(),
      totalInvestment: totalInvestment.toNumber(),
      totalInvestmentValueWithCurrencyEffect:
        totalInvestmentWithCurrencyEffect.toNumber(),
      totalValueInBaseCurrency: netWorth
    };
  }

  private getSumOfActivityType({
    activities,
    activityType,
    userCurrency
  }: {
    activities: Activity[];
    activityType: ActivityType;
    userCurrency: string;
  }) {
    return getSum(
      activities
        .filter((activity) => {
          return !isDraftActivity(activity) && activity.type === activityType;
        })
        .map(({ assetProfile, currency, quantity, unitPrice }) => {
          return new Big(
            this.exchangeRateDataService.toCurrency(
              new Big(quantity).mul(unitPrice).toNumber(),
              currency ?? assetProfile.currency ?? userCurrency,
              userCurrency
            ) ?? 0
          );
        })
    );
  }

  private getTotalEmergencyFund({
    emergencyFundHoldingsValueInBaseCurrency,
    userSettings
  }: {
    emergencyFundHoldingsValueInBaseCurrency: number;
    userSettings: UserSettings;
  }) {
    return new Big(
      Math.max(
        emergencyFundHoldingsValueInBaseCurrency,
        userSettings?.emergencyFund ?? 0
      )
    );
  }

  private getUserCurrency(aUser?: UserWithSettings | null) {
    return aUser?.settings?.settings.baseCurrency ?? DEFAULT_CURRENCY;
  }

  private getUserPerformanceCalculationType(
    aUser?: UserWithSettings | null
  ): PerformanceCalculationType {
    return (
      aUser?.settings?.settings.performanceCalculationType ??
      PerformanceCalculationType.ROAI
    );
  }

  private async getValueOfAccountsAndPlatforms({
    activities,
    filters = [],
    portfolioItemsNow,
    userCurrency,
    userId,
    withExcludedAccounts = false
  }: {
    activities: Activity[];
    filters?: Filter[];
    portfolioItemsNow: Record<string, PortfolioSnapshotHolding>;
    userCurrency: string;
    userId: string;
    withExcludedAccounts?: boolean;
  }) {
    const accounts: PortfolioDetails['accounts'] = {};
    const platforms: PortfolioDetails['platforms'] = {};

    const { SYMBOL: [filterBySymbol] = [] } = groupBy(filters, ({ type }) => {
      return type;
    });

    const isFilteredByAssetClassOtherThanLiquidity =
      this.activitiesService.isFilteredByAssetClassOtherThanLiquidity(filters);

    let currentAccounts: (AccountWithBalance & {
      Order?: Order[];
      platform?: Platform | null;
      tags?: Tag[];
    })[] = [];

    if (filters.length === 0) {
      currentAccounts = await this.accountService.getAccounts(userId);
    } else if (filters.length === 1 && filters[0].type === 'ACCOUNT') {
      currentAccounts = await this.accountService.accounts({
        include: { platform: true, tags: true },
        where: { userId, id: filters[0].id }
      });
    } else {
      const accountIds = Array.from(
        new Set(
          activities
            .map(({ accountId }) => {
              return accountId;
            })
            .filter((accountId): accountId is string => {
              return Boolean(accountId);
            })
        )
      );

      currentAccounts = await this.accountService.accounts({
        include: { platform: true, tags: true },
        where: { id: { in: accountIds } }
      });
    }

    currentAccounts = currentAccounts.filter((account) => {
      return withExcludedAccounts || !isAccountExcluded(account);
    });

    // Iterate over the accounts plus a null entry to group activities without
    // an account into the unknown bucket
    for (const account of [...currentAccounts, null]) {
      const currentAccountId = account?.id ?? UNKNOWN_KEY;
      const currentPlatformId = account?.platformId ?? UNKNOWN_KEY;

      const ordersByAccount = activities.filter(({ accountId }) => {
        return account ? accountId === account.id : !accountId;
      });

      if (account) {
        // The cash balance is not part of a holding or of an asset class other
        // than liquidity and would distort the value and thus the allocation
        // per account and platform
        const balanceInBaseCurrency =
          filterBySymbol || isFilteredByAssetClassOtherThanLiquidity
            ? 0
            : (this.exchangeRateDataService.toCurrency(
                account.balance,
                account.currency ?? userCurrency,
                userCurrency
              ) ?? 0);

        accounts[currentAccountId] = {
          balance: account.balance,
          currency: account.currency,
          name: account.name,
          valueInBaseCurrency: balanceInBaseCurrency
        };

        if (platforms[currentPlatformId]) {
          platforms[currentPlatformId].valueInBaseCurrency = new Big(
            platforms[currentPlatformId].valueInBaseCurrency
          )
            .plus(balanceInBaseCurrency)
            .toNumber();
        } else {
          platforms[currentPlatformId] = {
            balance: account.balance,
            currency: account.currency,
            name: account.platform?.name,
            valueInBaseCurrency: balanceInBaseCurrency
          };
        }
      }

      if (ordersByAccount.length === 0) {
        continue;
      }

      const quantityByAssetProfileIdentifier: { [id: string]: Big } = {};
      let quantityOfAccount = new Big(0);
      let valueOfAccountInBaseCurrency = new Big(0);

      for (const { assetProfile, quantity, type } of ordersByAccount) {
        const assetProfileIdentifier = getAssetProfileIdentifier(assetProfile);
        const currentQuantityOfSymbol = new Big(quantity).mul(getFactor(type));

        quantityByAssetProfileIdentifier[assetProfileIdentifier] = (
          quantityByAssetProfileIdentifier[assetProfileIdentifier] ?? new Big(0)
        ).plus(currentQuantityOfSymbol);

        quantityOfAccount = quantityOfAccount.plus(currentQuantityOfSymbol);

        valueOfAccountInBaseCurrency = valueOfAccountInBaseCurrency.plus(
          currentQuantityOfSymbol.mul(
            portfolioItemsNow[assetProfileIdentifier]
              ?.marketPriceInBaseCurrency ?? 0
          )
        );
      }

      const hasMissingExchangeRate = Object.entries(
        quantityByAssetProfileIdentifier
      ).some(([assetProfileIdentifier, quantity]) => {
        return (
          !quantity.eq(0) &&
          Boolean(
            portfolioItemsNow[assetProfileIdentifier]?.hasMissingExchangeRate
          )
        );
      });

      // The quantity is only meaningful if the activities are filtered by a
      // single holding
      const quantityOfHolding = filterBySymbol
        ? quantityOfAccount.toNumber()
        : undefined;

      if (accounts[currentAccountId]) {
        accounts[currentAccountId].quantity = quantityOfHolding;
        accounts[currentAccountId].valueInBaseCurrency = new Big(
          accounts[currentAccountId].valueInBaseCurrency
        )
          .plus(valueOfAccountInBaseCurrency)
          .toNumber();

        if (hasMissingExchangeRate) {
          accounts[currentAccountId].hasMissingExchangeRate = true;
        }
      } else {
        accounts[currentAccountId] = {
          balance: 0,
          currency: account?.currency,
          ...(hasMissingExchangeRate ? { hasMissingExchangeRate: true } : {}),
          name: account?.name,
          quantity: quantityOfHolding,
          valueInBaseCurrency: valueOfAccountInBaseCurrency.toNumber()
        };
      }

      if (platforms[currentPlatformId]) {
        platforms[currentPlatformId].valueInBaseCurrency = new Big(
          platforms[currentPlatformId].valueInBaseCurrency
        )
          .plus(valueOfAccountInBaseCurrency)
          .toNumber();
      } else {
        platforms[currentPlatformId] = {
          balance: 0,
          currency: account?.currency,
          name: account?.platform?.name,
          valueInBaseCurrency: valueOfAccountInBaseCurrency.toNumber()
        };
      }
    }

    return { accounts, platforms };
  }

  private async getValueOfExcludedActivitiesInBaseCurrency({
    activities,
    subscriptionType,
    userCurrency
  }: {
    activities: Activity[];
    subscriptionType?: SubscriptionType;
    userCurrency: string;
  }) {
    const holdings: {
      [assetProfileIdentifier: string]: {
        latestActivity: Activity;
        quantity: Big;
      };
    } = {};

    // The activities are sorted by date in ascending order
    for (const activity of activities) {
      const factor = getFactor(activity.type);

      if (factor === 0 || isDraftActivity(activity)) {
        continue;
      }

      const assetProfileIdentifier = getAssetProfileIdentifier(
        activity.assetProfile
      );

      const quantity = holdings[assetProfileIdentifier]?.quantity ?? new Big(0);

      holdings[assetProfileIdentifier] = {
        latestActivity: activity,
        quantity: quantity.plus(new Big(activity.quantity).mul(factor))
      };
    }

    const openHoldings = Object.values(holdings).filter(({ quantity }) => {
      return !quantity.eq(0);
    });

    const assetProfileIdentifiers: AssetProfileIdentifier[] = openHoldings.map(
      ({
        latestActivity: {
          assetProfile: { dataSource, symbol }
        }
      }) => {
        return { dataSource, symbol };
      }
    );

    const now = new Date();

    // Get the market prices of today with the same fallback as the portfolio
    // calculator
    const { values } =
      openHoldings.length > 0
        ? await this.currentRateService.getValues({
            subscriptionType,
            assetProfileIdentifiersWithQuotes: assetProfileIdentifiers,
            dataGatheringItems: assetProfileIdentifiers,
            dateQuery: {
              gte: startOfDay(now),
              lt: endOfDay(now)
            }
          })
        : { values: [] };

    let hasErrors = false;

    const value = getSum(
      openHoldings.map(({ latestActivity, quantity }) => {
        const { assetProfile, currency, unitPrice } = latestActivity;

        const marketPrice = values.find((value) => {
          return (
            getAssetProfileIdentifier(value) ===
            getAssetProfileIdentifier(assetProfile)
          );
        })?.marketPrice;

        const convertedValue = marketPrice
          ? this.exchangeRateDataService.toCurrency(
              quantity.mul(marketPrice).toNumber(),
              assetProfile.currency ?? userCurrency,
              userCurrency
            )
          : // Fall back to the unit price of the latest activity without a
            // market price
            this.exchangeRateDataService.toCurrency(
              quantity.mul(unitPrice).toNumber(),
              currency ?? assetProfile.currency ?? userCurrency,
              userCurrency
            );

        if (convertedValue === undefined) {
          hasErrors = true;

          return new Big(0);
        }

        return new Big(convertedValue);
      })
    );

    return { hasErrors, value };
  }

  private isExcludedFromAnalysis(activity: Activity) {
    return (
      isAccountExcluded(activity.account) ||
      activity.tags?.some(({ id }) => {
        return id === TAG_ID_EXCLUDE_FROM_ANALYSIS;
      }) === true
    );
  }
  private async getMarketDataForReferenceDaysAgo({
    assetProfileIdentifiers,
    days
  }: {
    assetProfileIdentifiers: AssetProfileIdentifier[];
    days: number;
  }): Promise<{ [assetProfileIdentifier: string]: number }> {
    const referenceDate = subDays(resetHours(new Date()), days);

    const dateQuery: DateQuery = {
      gte: subDays(referenceDate, 5),
      lt: addDays(referenceDate, 1)
    };

    const marketDataMap: { [assetProfileIdentifier: string]: number } = {};

    for (const { dataSource, symbol } of assetProfileIdentifiers) {
      const marketData = await this.marketDataService.getRange({
        dateQuery,
        assetProfileIdentifiers: [{ dataSource, symbol }]
      });

      // Nearest available trading day on or before the reference date
      const referencePrice = [...marketData]
        .reverse()
        .find(({ marketPrice }) => {
          return marketPrice > 0;
        })?.marketPrice;

      if (referencePrice) {
        marketDataMap[getAssetProfileIdentifier({ dataSource, symbol })] =
          referencePrice;
      }
    }

    return marketDataMap;
  }

  private getPerformanceSinceReferenceDay({
    marketDataReferenceDay,
    marketPrice
  }: {
    marketDataReferenceDay?: number;
    marketPrice: number;
  }): number | undefined {
    if (!marketDataReferenceDay || !marketPrice) {
      return undefined;
    }

    return this.benchmarkService.calculateChangeInPercentage(
      marketDataReferenceDay,
      marketPrice
    );
  }
}
