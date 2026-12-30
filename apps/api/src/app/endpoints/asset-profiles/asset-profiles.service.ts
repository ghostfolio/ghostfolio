import { PortfolioChangedEvent } from '@ghostfolio/api/events/portfolio-changed.event';
import { ActivitiesService } from '@ghostfolio/api/services/activities/activities.service';
import { AssetProfileSplitService } from '@ghostfolio/api/services/asset-profile-split/asset-profile-split.service';
import { BenchmarkService } from '@ghostfolio/api/services/benchmark/benchmark.service';
import { DataProviderService } from '@ghostfolio/api/services/data-provider/data-provider.service';
import { ExchangeRateDataService } from '@ghostfolio/api/services/exchange-rate-data/exchange-rate-data.service';
import { MarketDataService } from '@ghostfolio/api/services/market-data/market-data.service';
import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import { PropertyService } from '@ghostfolio/api/services/property/property.service';
import { DataGatheringService } from '@ghostfolio/api/services/queues/data-gathering/data-gathering.service';
import { SymbolProfileService } from '@ghostfolio/api/services/symbol-profile/symbol-profile.service';
import {
  ghostfolioPrefix,
  PROPERTY_CURRENCIES
} from '@ghostfolio/common/config';
import { UpdateAssetProfileDto } from '@ghostfolio/common/dtos';
import {
  applyAssetProfileOverrides,
  canDeleteAssetProfile,
  canMergeAssetProfile,
  getAssetProfileIdentifier,
  getCurrencyFromSymbol,
  getStartOfUtcDate,
  hasGhostfolioPrefix,
  isCurrency
} from '@ghostfolio/common/helper';
import {
  AdminMarketDataDetails,
  AssetProfileIdentifier,
  AssetProfileItem,
  AssetProfilesResponse,
  AssetResponse,
  DataProviderInfo,
  EnhancedAssetProfile,
  Filter
} from '@ghostfolio/common/interfaces';
import { MarketDataPreset } from '@ghostfolio/common/types';

import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  AssetClass,
  AssetSubClass,
  DataSource,
  Prisma,
  SymbolProfile
} from '@prisma/client';
import { isBefore } from 'date-fns';
import { StatusCodes, getReasonPhrase } from 'http-status-codes';
import { groupBy } from 'lodash-es';
import { randomUUID } from 'node:crypto';

@Injectable()
export class AssetProfilesService {
  private readonly logger = new Logger(AssetProfilesService.name);

  public constructor(
    private readonly activitiesService: ActivitiesService,
    private readonly assetProfileSplitService: AssetProfileSplitService,
    private readonly benchmarkService: BenchmarkService,
    private readonly dataGatheringService: DataGatheringService,
    private readonly dataProviderService: DataProviderService,
    private readonly eventEmitter: EventEmitter2,
    private readonly exchangeRateDataService: ExchangeRateDataService,
    private readonly marketDataService: MarketDataService,
    private readonly prismaService: PrismaService,
    private readonly propertyService: PropertyService,
    private readonly symbolProfileService: SymbolProfileService
  ) {}

  public async addAssetProfile({
    currency,
    dataSource,
    symbol
  }: AssetProfileIdentifier & { currency: string }): Promise<
    SymbolProfile | never
  > {
    try {
      if (dataSource === 'MANUAL') {
        if (!hasGhostfolioPrefix(symbol)) {
          throw new BadRequestException(
            `symbol ("${symbol}") must start with the prefix "${ghostfolioPrefix}_" for the data source ("${dataSource}")`
          );
        }

        return await this.symbolProfileService.add({
          currency,
          dataSource,
          symbol
        });
      }

      const assetProfiles = await this.dataProviderService.getAssetProfiles([
        { dataSource, symbol }
      ]);

      const assetProfile =
        assetProfiles[getAssetProfileIdentifier({ dataSource, symbol })];

      if (!assetProfile?.currency) {
        throw new BadRequestException(
          `Asset profile not found for ${symbol} (${dataSource})`
        );
      }

      return await this.symbolProfileService.add(
        assetProfile as Prisma.SymbolProfileCreateInput
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          `Asset profile of ${symbol} (${dataSource}) already exists`
        );
      }

      throw error;
    }
  }

  public async createSplit({
    dataSource,
    date,
    denominator,
    numerator,
    symbol,
    symbolProfileId
  }: {
    date: Date;
    denominator: number;
    numerator: number;
    symbolProfileId: string;
  } & AssetProfileIdentifier) {
    const assetProfileSplit = await this.assetProfileSplitService.upsert({
      date,
      denominator,
      numerator,
      symbolProfileId
    });

    await this.gatherSymbolAndEmitPortfolioChangedEvents({
      dataSource,
      symbol,
      symbolProfileId
    });

    return assetProfileSplit;
  }

  public async deleteProfileData({
    dataSource,
    symbol
  }: AssetProfileIdentifier) {
    const [assetProfile] = await this.symbolProfileService.getSymbolProfiles([
      { dataSource, symbol }
    ]);

    if (assetProfile) {
      const benchmarkAssetProfiles =
        await this.benchmarkService.getBenchmarkAssetProfiles();

      const isBenchmark = benchmarkAssetProfiles.some(({ id }) => {
        return id === assetProfile.id;
      });

      if (
        !canDeleteAssetProfile({
          isBenchmark,
          activitiesCount: assetProfile.activitiesCount,
          symbol: assetProfile.symbol,
          watchedByCount: assetProfile.watchedByCount ?? 0
        })
      ) {
        throw new HttpException(
          getReasonPhrase(StatusCodes.FORBIDDEN),
          StatusCodes.FORBIDDEN
        );
      }
    }

    const currency = getCurrencyFromSymbol(symbol);

    const customCurrencies = await this.propertyService.getByKey<string[]>(
      PROPERTY_CURRENCIES,
      { skipCache: true }
    );

    if (customCurrencies.includes(currency)) {
      await this.marketDataService.deleteMany({ dataSource, symbol });

      const updatedCustomCurrencies = customCurrencies.filter(
        (customCurrency) => {
          return customCurrency !== currency;
        }
      );

      await this.propertyService.put({
        key: PROPERTY_CURRENCIES,
        value: JSON.stringify(updatedCustomCurrencies)
      });

      await this.exchangeRateDataService.initialize();
    } else {
      // A currency pair has market data, but no asset profile, hence the
      // asset profile is deleted with deleteMany(), which does not throw if
      // no record exists
      await this.prismaService.$transaction([
        this.prismaService.marketData.deleteMany({
          where: { dataSource, symbol }
        }),
        this.prismaService.symbolProfile.deleteMany({
          where: { dataSource, symbol }
        })
      ]);
    }
  }

  public async deleteSplit({
    dataSource,
    id,
    symbol,
    symbolProfileId
  }: {
    id: string;
    symbolProfileId: string;
  } & AssetProfileIdentifier) {
    const isDeleted = await this.assetProfileSplitService.deleteById({
      id,
      symbolProfileId
    });

    if (!isDeleted) {
      throw new NotFoundException();
    }

    await this.gatherSymbolAndEmitPortfolioChangedEvents({
      dataSource,
      symbol,
      symbolProfileId
    });
  }

  /**
   * Gathers the market data of the given asset profile and invalidates the
   * portfolio snapshots of the affected users as soon as it is available.
   * Emitting the events earlier would recompute the snapshots from
   * split-adjusted quantities and not yet split-adjusted market prices.
   *
   * With withImmediateInvalidation the snapshots are invalidated a second
   * time, before the gathering. This is necessary if the snapshots are already
   * wrong without new market data, because the invalidation after the
   * gathering is held in memory and is therefore lost if the process restarts.
   */
  public async gatherSymbolAndEmitPortfolioChangedEvents({
    dataSource,
    force = true,
    symbol,
    symbolProfileId,
    withImmediateInvalidation = false
  }: {
    force?: boolean;
    symbolProfileId: string;
    withImmediateInvalidation?: boolean;
  } & AssetProfileIdentifier) {
    if (withImmediateInvalidation) {
      await this.emitPortfolioChangedEvents(symbolProfileId);
    }

    const jobs = await this.dataGatheringService.gatherSymbol({
      dataSource,
      force,
      symbol
    });

    void Promise.allSettled(
      jobs.map((job) => {
        return job.finished();
      })
    )
      .then(() => {
        return this.emitPortfolioChangedEvents(symbolProfileId);
      })
      .catch((error) => {
        this.logger.error(
          `Could not emit the portfolio changed events of the asset profile ${getAssetProfileIdentifier({ dataSource, symbol })}`,
          error.stack
        );
      });
  }

  public async getAssetProfile({
    dataSource,
    symbol
  }: AssetProfileIdentifier): Promise<AdminMarketDataDetails> {
    let activitiesCount: EnhancedAssetProfile['activitiesCount'] = 0;
    let currency: EnhancedAssetProfile['currency'] = '-';
    let dateOfFirstActivity: EnhancedAssetProfile['dateOfFirstActivity'];

    const isCurrencyAssetProfile = isCurrency(getCurrencyFromSymbol(symbol));

    if (isCurrencyAssetProfile) {
      currency = getCurrencyFromSymbol(symbol);
      ({ activitiesCount, dateOfFirstActivity } =
        await this.activitiesService.getStatisticsByCurrency(currency));
    }

    const [[assetProfile], marketData, splits] = await Promise.all([
      this.symbolProfileService.getSymbolProfiles([
        {
          dataSource,
          symbol
        }
      ]),
      this.marketDataService.marketDataItems({
        orderBy: {
          date: 'asc'
        },
        where: {
          dataSource,
          symbol
        }
      }),
      this.assetProfileSplitService.getSplits({ dataSource, symbol })
    ]);

    if (assetProfile) {
      assetProfile.dataProviderInfo = this.dataProviderService
        .getDataProvider(assetProfile.dataSource)
        .getDataProviderInfo();
    }

    return {
      marketData,
      splits,
      assetProfile: assetProfile ?? {
        activitiesCount,
        currency,
        dataSource,
        dateOfFirstActivity,
        symbol,
        assetClass: isCurrencyAssetProfile ? AssetClass.LIQUIDITY : undefined,
        assetSubClass: isCurrencyAssetProfile ? AssetSubClass.CASH : undefined,
        isActive: true
      }
    };
  }

  public async getAssetProfiles({
    filters = [],
    presetId,
    sortColumn,
    sortDirection = 'asc',
    skip,
    take = Number.MAX_SAFE_INTEGER
  }: {
    filters?: Filter[];
    presetId?: MarketDataPreset;
    skip?: number;
    sortColumn?: string;
    sortDirection?: Prisma.SortOrder;
    take?: number;
  }): Promise<AssetProfilesResponse> {
    let orderBy: Prisma.Enumerable<Prisma.SymbolProfileOrderByWithRelationInput> =
      [{ symbol: 'asc' }];
    const where: Prisma.SymbolProfileWhereInput = {};

    if (presetId === 'BENCHMARKS') {
      const benchmarkAssetProfiles =
        await this.benchmarkService.getBenchmarkAssetProfiles();

      where.id = {
        in: benchmarkAssetProfiles.map(({ id }) => {
          return id;
        })
      };
    } else if (presetId === 'CURRENCIES') {
      return this.getAssetProfilesForCurrencies();
    } else if (
      presetId === 'ETF_WITHOUT_COUNTRIES' ||
      presetId === 'ETF_WITHOUT_SECTORS'
    ) {
      filters = [{ id: 'ETF', type: 'ASSET_SUB_CLASS' }];
    } else if (presetId === 'NO_ACTIVITIES') {
      where.activities = {
        none: {}
      };
    }

    const {
      ASSET_SUB_CLASS: [filterByAssetSubClass] = [],
      DATA_SOURCE: [filterByDataSource] = [],
      SEARCH_QUERY: [filterBySearchQuery] = []
    } = groupBy(filters, ({ type }) => {
      return type;
    });

    if (filterByAssetSubClass) {
      where.assetSubClass = AssetSubClass[filterByAssetSubClass.id];
    }

    if (filterByDataSource) {
      where.dataSource = DataSource[filterByDataSource.id];
    }

    if (filterBySearchQuery) {
      where.OR = [
        { id: { mode: 'insensitive', startsWith: filterBySearchQuery.id } },
        { isin: { mode: 'insensitive', startsWith: filterBySearchQuery.id } },
        { name: { mode: 'insensitive', startsWith: filterBySearchQuery.id } },
        { symbol: { mode: 'insensitive', startsWith: filterBySearchQuery.id } }
      ];
    }

    if (sortColumn) {
      orderBy = [{ [sortColumn]: sortDirection }];

      if (sortColumn === 'activitiesCount') {
        orderBy = [
          {
            activities: {
              _count: sortDirection
            }
          }
        ];
      }
    }

    const symbolProfileResult = await Promise.all([
      this.prismaService.symbolProfile.findMany({
        skip,
        take,
        where,
        orderBy: [...orderBy, { id: sortDirection }],
        select: {
          _count: {
            select: {
              activities: true,
              watchedBy: true
            }
          },
          activities: {
            orderBy: [{ date: 'asc' }],
            select: { date: true },
            take: 1
          },
          assetClass: true,
          assetProfileOverrides: true,
          assetSubClass: true,
          comment: true,
          countries: true,
          currency: true,
          dataSource: true,
          id: true,
          isin: true,
          isActive: true,
          name: true,
          scraperConfiguration: true,
          sectors: true,
          symbol: true
        }
      }),
      this.prismaService.symbolProfile.count({ where })
    ]);
    const symbolProfiles = symbolProfileResult[0];
    let count = symbolProfileResult[1];

    const symbolProfileIdsUsedByUsersWithSubscription =
      await this.getSymbolProfileIdsUsedByUsersWithSubscription(
        symbolProfiles
          .filter(({ _count }) => {
            return _count.activities > 0;
          })
          .map(({ id }) => {
            return id;
          })
      );

    const dataProviderInfoMap = new Map<DataSource, DataProviderInfo>(
      [
        ...new Set(
          symbolProfiles.map(({ dataSource }) => {
            return dataSource;
          })
        )
      ].map((dataSource) => {
        return [
          dataSource,
          this.dataProviderService
            .getDataProvider(dataSource)
            .getDataProviderInfo()
        ];
      })
    );

    let assetProfiles: AssetProfileItem[] = await Promise.all(
      symbolProfiles.map(async (assetProfile) => {
        const {
          _count,
          activities,
          comment,
          currency,
          dataSource,
          id,
          isin,
          isActive,
          symbol
        } = assetProfile;

        const { assetClass, assetSubClass, countries, name, sectors } =
          applyAssetProfileOverrides(
            assetProfile,
            assetProfile.assetProfileOverrides
          );

        const countriesCount = countries ? Object.keys(countries).length : 0;

        const lastMarketPrice = (
          await this.marketDataService.getLatest({ dataSource, symbol })
        )?.marketPrice;

        const marketDataItemCount = await this.prismaService.marketData.count({
          where: {
            dataSource,
            symbol
          }
        });

        const sectorsCount = sectors ? Object.keys(sectors).length : 0;

        return {
          assetClass,
          assetSubClass,
          comment,
          countriesCount,
          currency,
          dataSource,
          id,
          isActive,
          isin,
          lastMarketPrice,
          marketDataItemCount,
          name,
          sectorsCount,
          symbol,
          activitiesCount: _count.activities,
          dataProviderInfo: dataProviderInfoMap.get(dataSource),
          date: activities?.[0]?.date,
          isUsedByUsersWithSubscription:
            symbolProfileIdsUsedByUsersWithSubscription.has(id),
          watchedByCount: _count.watchedBy
        };
      })
    );

    if (presetId) {
      if (presetId === 'ETF_WITHOUT_COUNTRIES') {
        assetProfiles = assetProfiles.filter(({ countriesCount }) => {
          return countriesCount === 0;
        });
      } else if (presetId === 'ETF_WITHOUT_SECTORS') {
        assetProfiles = assetProfiles.filter(({ sectorsCount }) => {
          return sectorsCount === 0;
        });
      }

      count = assetProfiles.length;
    }

    return {
      assetProfiles,
      count
    };
  }

  /**
   * Adds the quote as the market data item of today, if no market data item
   * of today is stored. The data gathering stores the market price of today
   * only for an asset profile with the hourly data gathering frequency.
   */
  public async getMarketDataWithQuote({
    dataSource,
    marketData,
    symbol
  }: AssetProfileIdentifier &
    Pick<AdminMarketDataDetails, 'marketData'>): Promise<
    AssetResponse['marketData']
  > {
    const lastMarketDataItem = marketData.at(-1);
    const today = getStartOfUtcDate(new Date());

    // Keep the empty state if no market data is stored, and keep the stored
    // market data item of today (e.g. from the hourly data gathering)
    if (!lastMarketDataItem || !isBefore(lastMarketDataItem.date, today)) {
      return marketData;
    }

    const quotes = await this.dataProviderService.getQuotes({
      items: [{ dataSource, symbol }]
    });

    const marketPrice =
      quotes[getAssetProfileIdentifier({ dataSource, symbol })]?.marketPrice;

    if (!marketPrice) {
      return marketData;
    }

    return [
      ...marketData,
      {
        dataSource,
        marketPrice,
        symbol,
        date: today,
        isCarriedForward: false,
        state: 'INTRADAY'
      }
    ];
  }

  /**
   * Merges the source asset profile into the target asset profile. The
   * activities, the watchlist entries and the market data which is missing
   * there are moved to the target asset profile. The metadata of the source
   * asset profile is discarded, because the target asset profile is the
   * authoritative one. Then the source asset profile is deleted and the market
   * data of the target asset profile is gathered again.
   */
  public async mergeAssetProfile(
    sourceAssetProfileIdentifier: AssetProfileIdentifier,
    targetAssetProfileIdentifier: AssetProfileIdentifier
  ): Promise<EnhancedAssetProfile> {
    if (
      getAssetProfileIdentifier(sourceAssetProfileIdentifier) ===
      getAssetProfileIdentifier(targetAssetProfileIdentifier)
    ) {
      throw new BadRequestException(
        'The source and the target asset profile must be different'
      );
    }

    // The rules of the symbol apply to both asset profiles and are examined
    // first. The remaining rules apply to the source asset profile only,
    // because the merge deletes it
    for (const assetProfileIdentifier of [
      sourceAssetProfileIdentifier,
      targetAssetProfileIdentifier
    ]) {
      if (!canMergeAssetProfile(assetProfileIdentifier)) {
        throw new BadRequestException(
          `The asset profile ${getAssetProfileIdentifier(assetProfileIdentifier)} cannot be merged`
        );
      }
    }

    const [sourceAssetProfile, targetAssetProfile] = await Promise.all([
      this.prismaService.symbolProfile.findUnique({
        include: { watchedBy: { select: { id: true } } },
        where: {
          dataSource_symbol: {
            dataSource: sourceAssetProfileIdentifier.dataSource,
            symbol: sourceAssetProfileIdentifier.symbol
          }
        }
      }),
      this.prismaService.symbolProfile.findUnique({
        where: {
          dataSource_symbol: {
            dataSource: targetAssetProfileIdentifier.dataSource,
            symbol: targetAssetProfileIdentifier.symbol
          }
        }
      })
    ]);

    if (!sourceAssetProfile || !targetAssetProfile) {
      throw new NotFoundException(
        'The source or the target asset profile does not exist'
      );
    }

    // An activity without a currency inherits the currency of its asset
    // profile, hence a merge into an asset profile with another currency
    // would change the value of the moved activities
    if (sourceAssetProfile.currency !== targetAssetProfile.currency) {
      throw new BadRequestException(
        `The currency of the source asset profile (${sourceAssetProfile.currency}) does not match the currency of the target asset profile (${targetAssetProfile.currency})`
      );
    }

    // A user asset profile must not become accessible to another user and a
    // user must not become unable to be deleted, because the activities of the
    // source asset profile would keep a reference to it
    if (sourceAssetProfile.userId !== targetAssetProfile.userId) {
      throw new BadRequestException(
        'The source and the target asset profile must belong to the same user'
      );
    }

    const [isBenchmark, splitsCount] = await Promise.all([
      this.benchmarkService.isBenchmark(sourceAssetProfile.id),
      this.prismaService.assetProfileSplit.count({
        where: {
          symbolProfileId: {
            in: [sourceAssetProfile.id, targetAssetProfile.id]
          }
        }
      })
    ]);

    if (
      !canMergeAssetProfile({
        isBenchmark,
        splitsCount,
        symbol: sourceAssetProfileIdentifier.symbol
      })
    ) {
      throw new BadRequestException(
        `The asset profile ${getAssetProfileIdentifier(sourceAssetProfileIdentifier)} cannot be merged. Remove the benchmark and the splits before the merge.`
      );
    }

    const marketDataItems = await this.prismaService.marketData.findMany({
      select: {
        date: true,
        isCarriedForward: true,
        marketPrice: true,
        state: true
      },
      where: {
        dataSource: sourceAssetProfileIdentifier.dataSource,
        symbol: sourceAssetProfileIdentifier.symbol
      }
    });

    const operations: Prisma.PrismaPromise<unknown>[] = [
      this.prismaService.order.updateMany({
        data: { symbolProfileId: targetAssetProfile.id },
        where: { symbolProfileId: sourceAssetProfile.id }
      }),
      this.prismaService.symbolProfile.update({
        data: {
          watchedBy: {
            connect: sourceAssetProfile.watchedBy.map(({ id }) => {
              return { id };
            })
          }
        },
        where: { id: targetAssetProfile.id }
      }),
      this.prismaService.marketData.createMany({
        data: marketDataItems.map(
          ({ date, isCarriedForward, marketPrice, state }) => {
            return {
              date,
              isCarriedForward,
              marketPrice,
              state,
              dataSource: targetAssetProfileIdentifier.dataSource,
              symbol: targetAssetProfileIdentifier.symbol
            };
          }
        ),
        skipDuplicates: true
      }),
      // The market data has no relation to the asset profile and is therefore
      // not deleted in cascade
      this.prismaService.marketData.deleteMany({
        where: {
          dataSource: sourceAssetProfileIdentifier.dataSource,
          symbol: sourceAssetProfileIdentifier.symbol
        }
      }),
      this.prismaService.symbolProfile.delete({
        where: { id: sourceAssetProfile.id }
      })
    ];

    const mergeDescription = `${getAssetProfileIdentifier(
      sourceAssetProfileIdentifier
    )} into ${getAssetProfileIdentifier(targetAssetProfileIdentifier)}`;

    try {
      await this.prismaService.$transaction(operations);
    } catch (error) {
      this.logger.error(
        `Could not merge the asset profile ${mergeDescription}`,
        error.stack
      );

      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        throw new ConflictException(
          `The asset profile ${mergeDescription} could not be merged, because it has been changed in the meantime`
        );
      }

      throw new InternalServerErrorException(
        `The asset profile ${mergeDescription} could not be merged`
      );
    }

    // The merge is committed at this point. The gathering of the market data
    // only updates derived data, thus an error must not fail the request.
    // Otherwise the admin would retry a merge which has already been done.
    try {
      // The activities now refer to the market data of the target asset
      // profile, hence the portfolio snapshots are already wrong and are
      // invalidated immediately. The market data is not gathered with force,
      // because a forced gathering deletes the market data of the days which
      // the data provider does not return, including the days which have been
      // copied from the source asset profile.
      await this.gatherSymbolAndEmitPortfolioChangedEvents({
        ...targetAssetProfileIdentifier,
        force: false,
        symbolProfileId: targetAssetProfile.id,
        withImmediateInvalidation: true
      });
    } catch (error) {
      this.logger.error(
        `The asset profile ${mergeDescription} has been merged, but the market data could not be gathered`,
        error.stack
      );
    }

    const [mergedAssetProfile] =
      await this.symbolProfileService.getSymbolProfiles([
        targetAssetProfileIdentifier
      ]);

    if (!mergedAssetProfile) {
      this.logger.error(
        `The asset profile ${mergeDescription} has been merged, but the merged asset profile could not be read`
      );

      throw new InternalServerErrorException(
        `The asset profile ${mergeDescription} has been merged, but the merged asset profile could not be read. Reload the page.`
      );
    }

    return mergedAssetProfile;
  }

  public async patchAssetProfileData(
    { dataSource, symbol }: AssetProfileIdentifier,
    {
      assetClass,
      assetSubClass,
      comment,
      countries,
      currency,
      dataGatheringFrequency,
      dataSource: newDataSource,
      holdings,
      isActive,
      name,
      scraperConfiguration,
      sectors,
      symbol: newSymbol,
      symbolMapping,
      url
    }: Prisma.SymbolProfileUpdateInput
  ) {
    const isConversionToManualDataSource =
      newDataSource === DataSource.MANUAL && dataSource !== DataSource.MANUAL;

    if (isConversionToManualDataSource && !newSymbol) {
      newSymbol = randomUUID();
    }

    if (
      newDataSource &&
      newSymbol &&
      (newDataSource !== dataSource || newSymbol !== symbol)
    ) {
      const newAssetProfileIdentifier: AssetProfileIdentifier = {
        dataSource: newDataSource as DataSource,
        symbol: newSymbol as string
      };

      const [assetProfile] = await this.symbolProfileService.getSymbolProfiles([
        newAssetProfileIdentifier
      ]);

      if (assetProfile) {
        throw new ConflictException(
          `An asset profile for ${newAssetProfileIdentifier.symbol} (${newAssetProfileIdentifier.dataSource}) exists already`
        );
      }

      const operations: Prisma.PrismaPromise<unknown>[] = [
        this.symbolProfileService.updateAssetProfileIdentifier(
          {
            dataSource,
            symbol
          },
          newAssetProfileIdentifier
        ),
        this.marketDataService.updateAssetProfileIdentifier(
          {
            dataSource,
            symbol
          },
          newAssetProfileIdentifier
        )
      ];

      if (isConversionToManualDataSource) {
        const currentAssetProfile =
          await this.prismaService.symbolProfile.findUnique({
            include: { assetProfileOverrides: true },
            where: { dataSource_symbol: { dataSource, symbol } }
          });

        if (!currentAssetProfile) {
          throw new HttpException(
            getReasonPhrase(StatusCodes.NOT_FOUND),
            StatusCodes.NOT_FOUND
          );
        }

        const currentAssetProfileWithOverrides = applyAssetProfileOverrides(
          currentAssetProfile,
          currentAssetProfile.assetProfileOverrides
        );

        operations.push(
          // The overrides are applied on every read, so delete them and
          // persist the merged values in the asset profile instead
          this.symbolProfileService.deleteAssetProfileOverrides(
            newAssetProfileIdentifier
          ),
          this.symbolProfileService.updateSymbolProfile(
            newAssetProfileIdentifier,
            {
              assetClass: currentAssetProfileWithOverrides.assetClass,
              assetSubClass: currentAssetProfileWithOverrides.assetSubClass,
              countries:
                currentAssetProfileWithOverrides.countries ?? undefined,
              holdings: currentAssetProfileWithOverrides.holdings ?? undefined,
              name: currentAssetProfileWithOverrides.name,
              sectors: currentAssetProfileWithOverrides.sectors ?? undefined,
              url: currentAssetProfileWithOverrides.url
            }
          )
        );
      }

      try {
        await this.prismaService.$transaction(operations);
      } catch {
        throw new HttpException(
          getReasonPhrase(StatusCodes.BAD_REQUEST),
          StatusCodes.BAD_REQUEST
        );
      }

      const [updatedAssetProfile] =
        await this.symbolProfileService.getSymbolProfiles([
          newAssetProfileIdentifier
        ]);

      return updatedAssetProfile;
    } else {
      const assetProfileOverrides = {
        assetClass: assetClass as AssetClass,
        assetSubClass: assetSubClass as AssetSubClass,
        countries: countries as Prisma.JsonArray,
        holdings: holdings as Prisma.JsonArray,
        name: name as string,
        sectors: sectors as Prisma.JsonArray,
        url: url as string
      };

      const updatedSymbolProfile: Prisma.SymbolProfileUpdateInput = {
        comment,
        currency,
        dataGatheringFrequency,
        dataSource,
        isActive,
        scraperConfiguration,
        symbol,
        symbolMapping,
        ...this.symbolProfileService.getAssetProfileUpdateInput(
          { dataSource, symbol },
          assetProfileOverrides
        )
      };

      await this.symbolProfileService.updateSymbolProfile(
        {
          dataSource,
          symbol
        },
        updatedSymbolProfile
      );

      const [updatedAssetProfile] =
        await this.symbolProfileService.getSymbolProfiles([
          {
            dataSource: dataSource as DataSource,
            symbol: symbol as string
          }
        ]);

      return updatedAssetProfile;
    }
  }

  public async updateAssetProfile(
    { dataSource, symbol }: AssetProfileIdentifier,
    assetProfileData: UpdateAssetProfileDto
  ): Promise<EnhancedAssetProfile> {
    const notFoundMessage = `Could not find the asset profile for ${symbol} (${dataSource})`;

    this.validateAssetProfileIdentifierUpdate(assetProfileData);

    const hasChanges = Object.values(assetProfileData).some((value) => {
      return value !== undefined;
    });

    if (hasChanges) {
      try {
        const updatedAssetProfile = await this.patchAssetProfileData(
          { dataSource, symbol },
          assetProfileData
        );

        if (!updatedAssetProfile) {
          throw new NotFoundException(notFoundMessage);
        }

        return updatedAssetProfile;
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2025'
        ) {
          throw new NotFoundException(notFoundMessage);
        }

        throw error;
      }
    }

    const [assetProfile] = await this.symbolProfileService.getSymbolProfiles([
      {
        dataSource,
        symbol
      }
    ]);

    if (!assetProfile) {
      throw new NotFoundException(notFoundMessage);
    }

    return assetProfile;
  }

  private async emitPortfolioChangedEvents(symbolProfileId: string) {
    const userIds =
      await this.activitiesService.getUserIdsBySymbolProfileId(symbolProfileId);

    for (const userId of userIds) {
      this.eventEmitter.emit(
        PortfolioChangedEvent.getName(),
        new PortfolioChangedEvent({ userId })
      );
    }
  }

  private async getAssetProfilesForCurrencies(): Promise<AssetProfilesResponse> {
    const currencyPairs = this.exchangeRateDataService.getCurrencyPairs();

    const assetProfilePromises: Promise<AssetProfileItem>[] = currencyPairs.map(
      async ({ dataSource, symbol }) => {
        let activitiesCount: EnhancedAssetProfile['activitiesCount'] = 0;
        let currency: EnhancedAssetProfile['currency'] = '-';
        let dateOfFirstActivity: EnhancedAssetProfile['dateOfFirstActivity'];

        if (isCurrency(getCurrencyFromSymbol(symbol))) {
          currency = getCurrencyFromSymbol(symbol);
          ({ activitiesCount, dateOfFirstActivity } =
            await this.activitiesService.getStatisticsByCurrency(currency));
        }

        const lastMarketPrice = (
          await this.marketDataService.getLatest({ dataSource, symbol })
        )?.marketPrice;

        const marketDataItemCount = await this.prismaService.marketData.count({
          where: {
            dataSource,
            symbol
          }
        });

        return {
          activitiesCount,
          currency,
          dataSource,
          lastMarketPrice,
          marketDataItemCount,
          symbol,
          assetClass: AssetClass.LIQUIDITY,
          assetSubClass: AssetSubClass.CASH,
          countriesCount: 0,
          date: dateOfFirstActivity,
          id: undefined,
          isActive: true,
          name: symbol,
          sectorsCount: 0,
          watchedByCount: 0
        };
      }
    );

    const assetProfiles = await Promise.all(assetProfilePromises);
    return { assetProfiles, count: assetProfiles.length };
  }

  private async getSymbolProfileIdsUsedByUsersWithSubscription(
    symbolProfileIds: string[]
  ): Promise<Set<string>> {
    if (symbolProfileIds.length === 0) {
      return new Set();
    }

    const symbolProfiles = await this.prismaService.symbolProfile.findMany({
      select: {
        id: true
      },
      where: {
        activities: {
          some: {
            user: {
              subscriptions: {
                some: {
                  expiresAt: {
                    gt: new Date()
                  }
                }
              }
            }
          }
        },
        id: {
          in: symbolProfileIds
        }
      }
    });

    return new Set(
      symbolProfiles.map(({ id }) => {
        return id;
      })
    );
  }

  private validateAssetProfileIdentifierUpdate({
    dataSource,
    symbol,
    ...otherFields
  }: UpdateAssetProfileDto) {
    if (dataSource === undefined && symbol === undefined) {
      return;
    }

    if (dataSource === null || symbol === null || symbol === '') {
      throw new BadRequestException('dataSource and symbol must not be empty');
    }

    const hasOtherFields = Object.values(otherFields).some((value) => {
      return value !== undefined;
    });

    if (hasOtherFields) {
      throw new BadRequestException(
        'dataSource and symbol must not be combined with other fields'
      );
    }

    if (dataSource === undefined) {
      throw new BadRequestException('symbol must be combined with dataSource');
    }

    if (symbol === undefined && dataSource !== DataSource.MANUAL) {
      throw new BadRequestException(
        `dataSource must be combined with symbol, except for ${DataSource.MANUAL}`
      );
    }
  }
}
