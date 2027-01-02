import {
  CreateAccessDto,
  CreateAccountBalanceDto,
  CreateAccountDto,
  CreateOrderDto,
  CreatePlatformDto,
  CreateTagDto,
  CreateUserDto,
  CreateWatchlistItemDto,
  DeleteOwnUserDto,
  OAuthAuthorizeConsentDto,
  OAuthAuthorizePreviewDto,
  TransferBalanceDto,
  UpdateAccessDto,
  UpdateAccountDto,
  UpdateBulkMarketDataDto,
  UpdateOrderDto,
  UpdateOwnAccessTokenDto,
  UpdatePlatformDto,
  UpdatePropertyDto,
  UpdateScratchpadDto,
  UpdateTagDto,
  UpdateUserSettingDto
} from '@ghostfolio/common/dtos';
import {
  DATE_FORMAT,
  getLocalDateFromUtcDate
} from '@ghostfolio/common/helper';
import {
  AccessResponse,
  AccessTokenResponse,
  AccessesResponse,
  AccountBalanceResponse,
  AccountBalancesResponse,
  AccountResponse,
  AccountsResponse,
  ActivitiesResponse,
  ActivityResponse,
  AiActivitiesResponse,
  AiPromptResponse,
  ApiKeyResponse,
  AssetProfileIdentifier,
  AssetProfileResponse,
  AssetProfilesResponse,
  AssetResponse,
  BenchmarkMarketDataDetailsResponse,
  BenchmarkResponse,
  CreateActivityResponse,
  CreateStripeCheckoutSessionResponse,
  DataProviderHealthResponse,
  DeleteOrUpdateActivityResponse,
  ExportResponse,
  Filter,
  ImportResponse,
  InfoItem,
  LookupResponse,
  MarketDataOfMarketsResponse,
  MarketSentimentResponse,
  OAuthAuthorizeConsentResponse,
  OAuthAuthorizePreviewResponse,
  OAuthResponse,
  PlatformResponse,
  PlatformsResponse,
  PortfolioDetailsResponse,
  PortfolioDividendsResponse,
  PortfolioHoldingResponse,
  PortfolioHoldingsResponse,
  PortfolioInvestmentsResponse,
  PortfolioPerformanceResponse,
  PortfolioReportResponse,
  PublicPortfolioResponse,
  RedeemCouponResponse,
  ScratchpadResponse,
  SymbolResponse,
  UpdatePropertyResponse,
  User,
  UserItem,
  WatchlistResponse
} from '@ghostfolio/common/interfaces';
import { filterGlobalPermissions } from '@ghostfolio/common/permissions';
import type {
  AiPromptMode,
  DateRange,
  GroupBy,
  TagWithAccountAndActivityCount
} from '@ghostfolio/common/types';
import type {
  Account,
  MarketData,
  SymbolProfile,
  Tag,
  User as UserModel
} from '@ghostfolio/prisma/browser';
import { DataSource } from '@ghostfolio/prisma/enums';
import { translate } from '@ghostfolio/ui/i18n';

import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { SortDirection } from '@angular/material/sort';
import { utc } from '@date-fns/utc';
import { format, parseISO } from 'date-fns';
import { cloneDeep, groupBy, isNumber } from 'lodash-es';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

@Service()
export class DataService {
  private readonly http = inject(HttpClient);

  public buildFiltersAsQueryParams({ filters }: { filters?: Filter[] }) {
    let params = new HttpParams();

    if (filters && filters.length > 0) {
      const {
        ACCOUNT: filtersByAccount = [],
        ASSET_CLASS: filtersByAssetClass = [],
        ASSET_SUB_CLASS: filtersByAssetSubClass = [],
        DATA_SOURCE: [filterByDataSource] = [],
        HOLDING_TYPE: [filterByHoldingType] = [],
        PRESET_ID: [filterByPresetId] = [],
        SEARCH_QUERY: [filterBySearchQuery] = [],
        SYMBOL: [filterBySymbol] = [],
        TAG: filtersByTag = []
      } = groupBy(filters, ({ type }) => {
        return type;
      });

      if (filterByDataSource) {
        params = params.append('dataSource', filterByDataSource.id);
      }

      if (filterBySymbol) {
        params = params.append('symbol', filterBySymbol.id);
      }

      if (filtersByAccount.length > 0) {
        params = params.append(
          'accounts',
          filtersByAccount
            .map(({ id }) => {
              return id;
            })
            .join(',')
        );
      }

      if (filtersByAssetClass.length > 0) {
        params = params.append(
          'assetClasses',
          filtersByAssetClass
            .map(({ id }) => {
              return id;
            })
            .join(',')
        );
      }

      if (filtersByAssetSubClass.length > 0) {
        params = params.append(
          'assetSubClasses',
          filtersByAssetSubClass
            .map(({ id }) => {
              return id;
            })
            .join(',')
        );
      }

      if (filterByHoldingType) {
        params = params.append('holdingType', filterByHoldingType.id);
      }

      if (filterByPresetId) {
        params = params.append('presetId', filterByPresetId.id);
      }

      if (filterBySearchQuery) {
        params = params.append('query', filterBySearchQuery.id);
      }

      if (filtersByTag.length > 0) {
        params = params.append(
          'tags',
          filtersByTag
            .map(({ id }) => {
              return id;
            })
            .join(',')
        );
      }
    }

    return params;
  }

  public createStripeCheckoutSession({
    couponId,
    priceId
  }: {
    couponId?: string;
    priceId: string;
  }) {
    return this.http.post<CreateStripeCheckoutSessionResponse>(
      '/api/v1/subscription/stripe/checkout-session',
      {
        couponId,
        priceId
      }
    );
  }

  public fetchAccount(aAccountId: string) {
    return this.http.get<AccountResponse>(`/api/v1/accounts/${aAccountId}`);
  }

  public fetchAccountBalances(aAccountId: string) {
    return this.http.get<AccountBalancesResponse>(
      `/api/v1/accounts/${aAccountId}/balances`
    );
  }

  public fetchAccounts({ filters }: { filters?: Filter[] } = {}) {
    const params = this.buildFiltersAsQueryParams({ filters });

    return this.http.get<AccountsResponse>('/api/v1/accounts', { params });
  }

  public fetchActivities({
    activityTypes,
    filters,
    range,
    skip,
    sortColumn,
    sortDirection,
    take
  }: {
    activityTypes?: string[];
    filters?: Filter[];
    range?: DateRange;
    skip?: number;
    sortColumn?: string;
    sortDirection?: SortDirection;
    take?: number;
  }): Observable<ActivitiesResponse> {
    let params = this.buildFiltersAsQueryParams({ filters });

    if (activityTypes?.length) {
      params = params.append('activityTypes', activityTypes.join(','));
    }

    if (range) {
      params = params.append('range', range);
    }

    if (skip) {
      params = params.append('skip', skip);
    }

    if (sortColumn) {
      params = params.append('sortColumn', sortColumn);
    }

    if (sortDirection) {
      params = params.append('sortDirection', sortDirection);
    }

    if (take) {
      params = params.append('take', take);
    }

    return this.http.get<any>('/api/v1/activities', { params }).pipe(
      map(({ activities, count }) => {
        for (const activity of activities) {
          activity.createdAt = parseISO(activity.createdAt);
          activity.date = parseISO(activity.date);
        }
        return { activities, count };
      })
    );
  }

  public fetchActivity(aActivityId: string) {
    return this.http
      .get<ActivityResponse>(`/api/v1/activities/${aActivityId}`)
      .pipe(
        map((activity) => {
          activity.createdAt = parseISO(
            activity.createdAt as unknown as string
          );
          activity.date = parseISO(activity.date as unknown as string);

          return activity;
        })
      );
  }

  public fetchDividends({
    filters,
    groupBy = 'month',
    range
  }: {
    filters?: Filter[];
    groupBy?: GroupBy;
    range: DateRange;
  }) {
    let params = this.buildFiltersAsQueryParams({ filters });
    params = params.append('groupBy', groupBy);
    params = params.append('range', range);

    return this.http.get<PortfolioDividendsResponse>(
      '/api/v1/portfolio/dividends',
      {
        params
      }
    );
  }

  public fetchDividendsImport({ dataSource, symbol }: AssetProfileIdentifier) {
    return this.http.get<ImportResponse>(
      `/api/v1/import/dividends/${dataSource}/${encodeURIComponent(symbol)}`
    );
  }

  public deleteAccess(aId: string) {
    return this.http.delete<void>(`/api/v1/accesses/${aId}`);
  }

  public deleteAccount(aId: string) {
    return this.http.delete<Account>(`/api/v1/accounts/${aId}`);
  }

  public deleteAccountBalance({
    accountId,
    id
  }: {
    accountId: string;
    id: string;
  }) {
    return this.http.delete<void>(
      `/api/v1/accounts/${accountId}/balances/${id}`
    );
  }

  public deleteActivities({
    activityTypes,
    filters,
    range
  }: {
    activityTypes?: string[];
    filters?: Filter[];
    range?: DateRange;
  }) {
    let params = this.buildFiltersAsQueryParams({ filters });

    if (activityTypes?.length) {
      params = params.append('activityTypes', activityTypes.join(','));
    }

    if (range) {
      params = params.append('range', range);
    }

    return this.http.delete<number>('/api/v1/activities', { params });
  }

  public deleteActivity(aId: string) {
    return this.http.delete<DeleteOrUpdateActivityResponse>(
      `/api/v1/activities/${aId}`
    );
  }

  public deleteBenchmark({ dataSource, symbol }: AssetProfileIdentifier) {
    return this.http.delete<Partial<SymbolProfile>>(
      `/api/v1/benchmarks/${dataSource}/${encodeURIComponent(symbol)}`
    );
  }

  public deleteOwnUser(aData: DeleteOwnUserDto) {
    return this.http.delete<UserModel>(`/api/v1/user`, { body: aData });
  }

  public deletePlatform(aId: string) {
    return this.http.delete<void>(`/api/v1/platforms/${aId}`);
  }

  public deleteTag(aId: string) {
    return this.http.delete<Tag>(`/api/v1/tags/${aId}`);
  }

  public deleteUser(aId: string) {
    return this.http.delete<void>(`/api/v1/users/${aId}`);
  }

  public deleteWatchlistItem({ dataSource, symbol }: AssetProfileIdentifier) {
    return this.http.delete<void>(
      `/api/v1/watchlist/${dataSource}/${encodeURIComponent(symbol)}`
    );
  }

  public exchangeOAuthLoginCode(code: string) {
    return this.http.post<OAuthResponse>('/api/v1/auth/oauth/exchange-code', {
      code
    });
  }

  public fetchAccesses() {
    return this.http.get<AccessesResponse>('/api/v1/accesses');
  }

  public fetchAsset({
    dataSource,
    symbol
  }: AssetProfileIdentifier): Observable<AssetResponse> {
    return this.http
      .get<any>(`/api/v1/asset/${dataSource}/${encodeURIComponent(symbol)}`)
      .pipe(
        map((data) => {
          for (const item of data.marketData) {
            item.date = parseISO(item.date);
          }
          return data;
        })
      );
  }

  public fetchAssetProfiles({
    filters,
    skip,
    sortColumn,
    sortDirection,
    take
  }: {
    filters?: Filter[];
    skip?: number;
    sortColumn?: string;
    sortDirection?: SortDirection;
    take: number;
  }) {
    let params = this.buildFiltersAsQueryParams({ filters });

    if (skip) {
      params = params.append('skip', skip);
    }

    if (sortColumn) {
      params = params.append('sortColumn', sortColumn);
    }

    if (sortDirection) {
      params = params.append('sortDirection', sortDirection);
    }

    if (take) {
      params = params.append('take', take);
    }

    return this.http.get<AssetProfilesResponse>('/api/v1/asset-profiles', {
      params
    });
  }

  public fetchBenchmarkForUser({
    dataSource,
    filters,
    range,
    startDate,
    symbol,
    withExcludedAccounts
  }: {
    filters?: Filter[];
    range: DateRange;
    startDate: Date;
    withExcludedAccounts?: boolean;
  } & AssetProfileIdentifier) {
    let params = this.buildFiltersAsQueryParams({ filters });

    params = params.append('range', range);

    if (withExcludedAccounts) {
      params = params.append('withExcludedAccounts', withExcludedAccounts);
    }

    return this.http.get<BenchmarkMarketDataDetailsResponse>(
      `/api/v1/benchmarks/${dataSource}/${encodeURIComponent(symbol)}/${format(startDate, DATE_FORMAT, { in: utc })}`,
      { params }
    );
  }

  public fetchBenchmarks() {
    return this.http.get<BenchmarkResponse>('/api/v1/benchmarks');
  }

  public fetchDataProviderHealth(dataSource: DataSource) {
    return this.http.get<DataProviderHealthResponse>(
      `/api/v1/health/data-provider/${dataSource}`
    );
  }

  public fetchExport({
    activityIds,
    activityTypes,
    filters,
    range,
    withActivityIds = false
  }: {
    activityIds?: string[];
    activityTypes?: string[];
    filters?: Filter[];
    range?: DateRange;
    withActivityIds?: boolean;
  } = {}) {
    let params = this.buildFiltersAsQueryParams({ filters });

    if (activityIds) {
      params = params.append('activityIds', activityIds.join(','));
    }

    if (activityTypes?.length) {
      params = params.append('activityTypes', activityTypes.join(','));
    }

    if (range) {
      params = params.append('range', range);
    }

    return this.http
      .get<ExportResponse>('/api/v1/export', {
        params
      })
      .pipe(
        map((exportResponse) => {
          if (!withActivityIds) {
            for (const activity of exportResponse.activities) {
              delete (activity as Omit<typeof activity, 'id'> & { id?: string })
                .id;
            }
          }

          return exportResponse;
        })
      );
  }

  public fetchHoldingDetail({
    dataSource,
    symbol
  }: AssetProfileIdentifier): Observable<
    Omit<PortfolioHoldingResponse, 'dateOfFirstActivity'> & {
      dateOfFirstActivity: Date | undefined;
    }
  > {
    return this.http
      .get<PortfolioHoldingResponse>(
        `/api/v1/portfolio/holdings/${dataSource}/${encodeURIComponent(symbol)}`
      )
      .pipe(
        map((response) => {
          const dateOfFirstActivity = response.dateOfFirstActivity
            ? parseISO(response.dateOfFirstActivity)
            : undefined;

          return {
            ...response,
            dateOfFirstActivity
          };
        })
      );
  }

  public fetchInfo(): InfoItem {
    const info = cloneDeep((window as any).info);
    const utmSource = window.localStorage.getItem('utm_source') as
      'ios' | 'trusted-web-activity';

    info.globalPermissions = filterGlobalPermissions(
      info.globalPermissions,
      utmSource
    );

    return info;
  }

  public fetchInvestments({
    filters,
    groupBy = 'month',
    range
  }: {
    filters?: Filter[];
    groupBy?: GroupBy;
    range: DateRange;
  }) {
    let params = this.buildFiltersAsQueryParams({ filters });
    params = params.append('groupBy', groupBy);
    params = params.append('range', range);

    return this.http.get<PortfolioInvestmentsResponse>(
      '/api/v1/portfolio/investments',
      { params }
    );
  }

  public fetchMarketDataBySymbol({
    dataSource,
    symbol
  }: AssetProfileIdentifier): Observable<AssetProfileResponse> {
    return this.http
      .get<any>(
        `/api/v1/asset-profiles/${dataSource}/${encodeURIComponent(symbol)}`
      )
      .pipe(
        map((data) => {
          for (const item of data.marketData) {
            item.date = getLocalDateFromUtcDate(parseISO(item.date));
          }

          for (const item of data.splits ?? []) {
            item.date = getLocalDateFromUtcDate(parseISO(item.date));
          }

          return data;
        })
      );
  }

  public fetchMarketSentiment({
    includeHistoricalData = 365
  }: {
    includeHistoricalData?: number;
  } = {}): Observable<MarketSentimentResponse> {
    const params = new HttpParams()
      .set('includeMarketSentiment', 'true')
      .set('includeHistoricalData', includeHistoricalData);

    return this.http
      .get<MarketDataOfMarketsResponse>('/api/v1/market-data/markets', {
        params
      })
      .pipe(map(({ sentiment }) => ({ sentiment: sentiment ?? null })));
  }

  public fetchMarketSentimentSummary(): Observable<MarketSentimentResponse> {
    const params = new HttpParams().set('includeMarketSentiment', 'true');

    return this.http.get<InfoItem>('/api/v1/info', { params }).pipe(
      map(({ sentiment }) => ({
        sentiment: sentiment ? { ...sentiment, historicalData: [] } : null
      }))
    );
  }

  public fetchMarketDataOfMarkets({
    includeHistoricalData
  }: {
    includeHistoricalData?: number;
  }): Observable<MarketDataOfMarketsResponse> {
    let params = new HttpParams();

    if (includeHistoricalData) {
      params = params.append('includeHistoricalData', includeHistoricalData);
    }

    return this.http.get<any>('/api/v1/market-data/markets', { params }).pipe(
      map((data) => {
        for (const item of data.fearAndGreedIndex.CRYPTOCURRENCIES
          ?.historicalData ?? []) {
          item.date = parseISO(item.date);
        }

        for (const item of data.fearAndGreedIndex.STOCKS?.historicalData ??
          []) {
          item.date = parseISO(item.date);
        }

        return data;
      })
    );
  }

  public fetchPlatforms() {
    return this.http.get<PlatformsResponse>('/api/v1/platforms');
  }

  public fetchPortfolioDetails({
    filters,
    withMarkets = false
  }: {
    filters?: Filter[];
    withMarkets?: boolean;
  } = {}): Observable<PortfolioDetailsResponse> {
    let params = this.buildFiltersAsQueryParams({ filters });

    if (withMarkets) {
      params = params.append('withMarkets', withMarkets);
    }

    return this.http
      .get<any>('/api/v1/portfolio/details', {
        params
      })
      .pipe(
        map((response) => {
          if (response.holdings) {
            for (const holding of response.holdings) {
              holding.assetProfile.assetClassLabel = translate(
                holding.assetProfile.assetClass
              );

              holding.assetProfile.assetSubClassLabel = translate(
                holding.assetProfile.assetSubClass
              );

              holding.dateOfFirstActivity = holding.dateOfFirstActivity
                ? parseISO(holding.dateOfFirstActivity)
                : undefined;

              holding.value = isNumber(holding.value)
                ? holding.value
                : holding.valueInPercentage;
            }
          }

          if (response.summary?.dateOfFirstActivity) {
            response.summary.dateOfFirstActivity = parseISO(
              response.summary.dateOfFirstActivity
            );
          }

          return response;
        })
      );
  }

  public fetchPortfolioHoldings({
    filters,
    range
  }: {
    filters?: Filter[];
    range?: DateRange;
  } = {}) {
    let params = this.buildFiltersAsQueryParams({ filters });

    if (range) {
      params = params.append('range', range);
    }

    return this.http
      .get<PortfolioHoldingsResponse>('/api/v1/portfolio/holdings', {
        params
      })
      .pipe(
        map((response) => {
          if (response.holdings) {
            for (const symbol of Object.keys(response.holdings)) {
              response.holdings[symbol].assetProfile.assetClassLabel =
                translate(response.holdings[symbol].assetProfile.assetClass);

              response.holdings[symbol].assetProfile.assetSubClassLabel =
                translate(response.holdings[symbol].assetProfile.assetSubClass);

              response.holdings[symbol].dateOfFirstActivity = response.holdings[
                symbol
              ].dateOfFirstActivity
                ? parseISO(response.holdings[symbol].dateOfFirstActivity)
                : undefined;

              response.holdings[symbol].value = isNumber(
                response.holdings[symbol].value
              )
                ? response.holdings[symbol].value
                : response.holdings[symbol].valueInPercentage;
            }
          }

          return response;
        })
      );
  }

  public fetchPortfolioPerformance({
    filters,
    groupBy,
    range,
    withExcludedAccounts = false
  }: {
    filters?: Filter[];
    groupBy?: Extract<GroupBy, 'year'>;
    range: DateRange;
    withExcludedAccounts?: boolean;
  }): Observable<PortfolioPerformanceResponse> {
    let params = this.buildFiltersAsQueryParams({ filters });

    if (groupBy) {
      params = params.append('groupBy', groupBy);
    }

    params = params.append('range', range);

    if (withExcludedAccounts) {
      params = params.append('withExcludedAccounts', withExcludedAccounts);
    }

    return this.http
      .get<any>(`/api/v2/portfolio/performance`, {
        params
      })
      .pipe(
        map((response) => {
          if (response.dateOfFirstActivity) {
            response.dateOfFirstActivity = parseISO(
              response.dateOfFirstActivity
            );
          }

          return response;
        })
      );
  }

  public fetchPortfolioReport() {
    return this.http.get<PortfolioReportResponse>('/api/v1/portfolio/report');
  }

  public fetchPrompt({
    filters,
    mode
  }: {
    filters?: Filter[];
    mode: AiPromptMode;
  }) {
    const params = this.buildFiltersAsQueryParams({ filters });

    return this.http.get<AiPromptResponse>(`/api/v1/ai/prompt/${mode}`, {
      params
    });
  }

  public fetchPublicPortfolio(aAccessId: string) {
    return this.http
      .get<PublicPortfolioResponse>(`/api/v1/public/${aAccessId}/portfolio`)
      .pipe(
        map((response) => {
          if (response.holdings) {
            for (const holding of response.holdings) {
              holding.assetProfile.assetClassLabel = holding.assetProfile
                .assetClass
                ? translate(holding.assetProfile.assetClass)
                : undefined;

              holding.assetProfile.assetSubClassLabel = holding.assetProfile
                .assetSubClass
                ? translate(holding.assetProfile.assetSubClass)
                : undefined;
            }
          }

          return response;
        })
      );
  }

  public fetchScratchpad() {
    return this.http.get<ScratchpadResponse>('/api/v1/scratchpad');
  }

  public fetchSymbolItem({
    dataSource,
    includeHistoricalData,
    symbol
  }: {
    dataSource: DataSource | string;
    includeHistoricalData?: number;
    symbol: string;
  }) {
    let params = new HttpParams();

    if (includeHistoricalData) {
      params = params.append('includeHistoricalData', includeHistoricalData);
    }

    return this.http.get<SymbolResponse>(
      `/api/v1/symbols/${dataSource}/${encodeURIComponent(symbol)}`,
      {
        params
      }
    );
  }

  public fetchSymbols({
    includeIndices = false,
    query
  }: {
    includeIndices?: boolean;
    query: string;
  }) {
    let params = new HttpParams().set('query', query);

    if (includeIndices) {
      params = params.append('includeIndices', includeIndices);
    }

    return this.http
      .get<LookupResponse>('/api/v1/symbols/lookup', { params })
      .pipe(
        map(({ items }) => {
          return items;
        })
      );
  }

  public fetchTags() {
    return this.http.get<TagWithAccountAndActivityCount[]>('/api/v1/tags');
  }

  public fetchWatchlist() {
    return this.http.get<WatchlistResponse>('/api/v1/watchlist');
  }

  public loginAnonymous(accessToken: string) {
    return this.http.post<OAuthResponse>('/api/v1/auth/anonymous', {
      accessToken
    });
  }

  public postAccess(aAccess: CreateAccessDto) {
    return this.http.post<AccessResponse>('/api/v1/accesses', aAccess);
  }

  public postAccount(aAccount: CreateAccountDto) {
    return this.http.post<Account>('/api/v1/accounts', aAccount);
  }

  public postAccountBalance({
    accountBalance,
    accountId
  }: {
    accountBalance: CreateAccountBalanceDto;
    accountId: string;
  }) {
    return this.http.post<AccountBalanceResponse>(
      `/api/v1/accounts/${accountId}/balances`,
      accountBalance
    );
  }

  public postActivity(aOrder: CreateOrderDto) {
    return this.http.post<CreateActivityResponse>('/api/v1/activities', aOrder);
  }

  public postAiActivities(file: File) {
    const formData = new FormData();

    formData.append('file', file);

    return this.http.post<AiActivitiesResponse>(
      '/api/v1/ai/activities',
      formData
    );
  }

  public postApiKey() {
    return this.http.post<ApiKeyResponse>('/api/v1/api-keys', {});
  }

  public postBenchmark(benchmark: AssetProfileIdentifier) {
    return this.http.post('/api/v1/benchmarks', benchmark);
  }

  public postMarketData({
    dataSource,
    marketData,
    symbol
  }: { marketData: UpdateBulkMarketDataDto } & AssetProfileIdentifier) {
    const url = `/api/v1/market-data/${dataSource}/${encodeURIComponent(symbol)}`;

    return this.http.post<MarketData>(url, marketData);
  }

  public postOAuthAuthorizeConsent(aDto: OAuthAuthorizeConsentDto) {
    return this.http.post<OAuthAuthorizeConsentResponse>(
      '/api/v1/oauth/authorize/consent',
      aDto
    );
  }

  public postOAuthAuthorizePreview(aDto: OAuthAuthorizePreviewDto) {
    return this.http.post<OAuthAuthorizePreviewResponse>(
      '/api/v1/oauth/authorize/preview',
      aDto
    );
  }

  public postPlatform(aPlatform: CreatePlatformDto) {
    return this.http.post<PlatformResponse>(`/api/v1/platforms`, aPlatform);
  }

  public postTag(aTag: CreateTagDto) {
    return this.http.post<Tag>(`/api/v1/tags`, aTag);
  }

  public postUser(aData: CreateUserDto) {
    return this.http.post<UserItem>('/api/v1/user', aData);
  }

  public postWatchlistItem(watchlistItem: CreateWatchlistItemDto) {
    return this.http.post('/api/v1/watchlist', watchlistItem);
  }

  public putAccess(aAccess: UpdateAccessDto) {
    return this.http.put<AccessResponse>(
      `/api/v1/accesses/${aAccess.id}`,
      aAccess
    );
  }

  public putAccount(aAccount: UpdateAccountDto) {
    return this.http.put<UserItem>(`/api/v1/accounts/${aAccount.id}`, aAccount);
  }

  public putActivity(aOrder: UpdateOrderDto) {
    return this.http.put<DeleteOrUpdateActivityResponse>(
      `/api/v1/activities/${aOrder.id}`,
      aOrder
    );
  }

  public putAdminSetting(key: string, aData: UpdatePropertyDto) {
    return this.http.put<UpdatePropertyResponse>(
      `/api/v1/admin/settings/${key}`,
      aData
    );
  }

  public putHoldingTags({
    dataSource,
    symbol,
    tags
  }: { tags: Tag[] } & AssetProfileIdentifier) {
    return this.http.put<void>(
      `/api/v1/portfolio/holdings/${dataSource}/${encodeURIComponent(symbol)}/tags`,
      { tags }
    );
  }

  public putPlatform(aPlatform: UpdatePlatformDto) {
    return this.http.put<PlatformResponse>(
      `/api/v1/platforms/${aPlatform.id}`,
      aPlatform
    );
  }

  public putScratchpad(
    aScratchpad: UpdateScratchpadDto,
    { keepalive = false }: { keepalive?: boolean } = {}
  ) {
    return this.http.put<void>('/api/v1/scratchpad', aScratchpad, {
      keepalive
    });
  }

  public putTag(aTag: UpdateTagDto) {
    return this.http.put<Tag>(`/api/v1/tags/${aTag.id}`, aTag);
  }

  public putUserSetting(aData: UpdateUserSettingDto) {
    return this.http.put<User>('/api/v1/user/setting', aData);
  }

  public redeemCoupon(couponCode: string) {
    return this.http.post<RedeemCouponResponse>(
      '/api/v1/subscription/redeem-coupon',
      {
        couponCode
      }
    );
  }

  public transferAccountBalance({
    accountIdFrom,
    accountIdTo,
    balance
  }: TransferBalanceDto) {
    return this.http.post('/api/v1/accounts/transfer-balance', {
      accountIdFrom,
      accountIdTo,
      balance
    });
  }

  public updateOwnAccessToken(aAccessToken: UpdateOwnAccessTokenDto) {
    return this.http.post<AccessTokenResponse>(
      '/api/v1/user/access-token',
      aAccessToken
    );
  }

  public updateUserAccessToken(aUserId: string) {
    return this.http.post<AccessTokenResponse>(
      `/api/v1/users/${aUserId}/access-token`,
      {}
    );
  }

  public updateInfo() {
    this.http.get<InfoItem>('/api/v1/info').subscribe((info) => {
      const utmSource = window.localStorage.getItem('utm_source') as
        'ios' | 'trusted-web-activity';

      info.globalPermissions = filterGlobalPermissions(
        info.globalPermissions,
        utmSource
      );

      (window as any).info = info;
    });
  }
}
