import { DataProviderService } from '@ghostfolio/api/services/data-provider/data-provider.service';
import { DataGatheringItem } from '@ghostfolio/api/services/interfaces/interfaces';
import { MarketDataService } from '@ghostfolio/api/services/market-data/market-data.service';
import { SymbolProfileService } from '@ghostfolio/api/services/symbol-profile/symbol-profile.service';
import {
  ghostfolioFearAndGreedIndexDataSourceCryptocurrencies,
  ghostfolioFearAndGreedIndexSymbolCryptocurrencies,
  ghostfolioFearAndGreedIndexSymbolStocks
} from '@ghostfolio/common/config';
import {
  DATE_FORMAT,
  getAssetProfileIdentifier,
  getStartOfUtcDate
} from '@ghostfolio/common/helper';
import {
  DataProviderHistoricalResponse,
  HistoricalDataItem,
  LookupResponse,
  MarketDataOfMarketsResponse,
  SymbolItem
} from '@ghostfolio/common/interfaces';
import { UserWithSettings } from '@ghostfolio/common/types';

import { utc } from '@date-fns/utc';
import { Injectable, Logger } from '@nestjs/common';
import { format, subDays } from 'date-fns';

@Injectable()
export class SymbolService {
  private readonly logger = new Logger(SymbolService.name);

  public constructor(
    private readonly dataProviderService: DataProviderService,
    private readonly marketDataService: MarketDataService,
    private readonly symbolProfileService: SymbolProfileService
  ) {}

  public async get({
    dataGatheringItem,
    includeHistoricalData,
    subscription,
    useIntradayData = false
  }: {
    dataGatheringItem: DataGatheringItem;
    includeHistoricalData?: number;
    subscription?: UserWithSettings['subscription'];
    useIntradayData?: boolean;
  }): Promise<SymbolItem | undefined> {
    let currency: string | undefined;
    let marketPrice: number | undefined;

    const isPremiumRequired = this.dataProviderService.isPremiumRequired({
      subscription,
      dataSource: dataGatheringItem.dataSource
    });

    if (isPremiumRequired || useIntradayData) {
      const latestMarketData = await this.marketDataService.getLatest({
        dataSource: dataGatheringItem.dataSource,
        symbol: dataGatheringItem.symbol
      });

      marketPrice = latestMarketData?.marketPrice;

      if (isPremiumRequired) {
        // The market data has no currency, thus take it from the asset profile
        const [assetProfile] =
          await this.symbolProfileService.getSymbolProfiles([
            {
              dataSource: dataGatheringItem.dataSource,
              symbol: dataGatheringItem.symbol
            }
          ]);

        currency = assetProfile?.currency;
      }
    } else {
      const quotes = await this.dataProviderService.getQuotes({
        items: [dataGatheringItem]
      });

      ({ currency, marketPrice } =
        quotes[getAssetProfileIdentifier(dataGatheringItem)] ?? {});
    }

    if (
      dataGatheringItem.dataSource &&
      marketPrice !== undefined &&
      marketPrice >= 0
    ) {
      let historicalData: HistoricalDataItem[] = [];

      if (includeHistoricalData && includeHistoricalData > 0) {
        const days = includeHistoricalData;

        const marketData = await this.marketDataService.getRange({
          assetProfileIdentifiers: [
            {
              dataSource: dataGatheringItem.dataSource,
              symbol: dataGatheringItem.symbol
            }
          ],
          dateQuery: { gte: subDays(new Date(), days) }
        });

        historicalData = marketData.map(({ date, marketPrice: value }) => {
          return {
            value,
            date: date.toISOString()
          };
        });
      }

      return {
        currency,
        historicalData,
        marketPrice,
        dataSource: dataGatheringItem.dataSource,
        symbol: dataGatheringItem.symbol
      };
    }

    return undefined;
  }

  public async getForDate({
    dataSource,
    date = new Date(),
    subscription,
    symbol
  }: DataGatheringItem & {
    subscription?: UserWithSettings['subscription'];
  }): Promise<DataProviderHistoricalResponse> {
    if (
      this.dataProviderService.isPremiumRequired({ dataSource, subscription })
    ) {
      const [marketDataItem] = await this.marketDataService.getRange({
        assetProfileIdentifiers: [{ dataSource, symbol }],
        dateQuery: { in: [getStartOfUtcDate(date)] }
      });

      return { marketPrice: marketDataItem?.marketPrice };
    }

    const assetProfileIdentifier = getAssetProfileIdentifier({
      dataSource,
      symbol
    });

    let historicalData: {
      [assetProfileIdentifier: string]: {
        [date: string]: DataProviderHistoricalResponse;
      };
    } = {
      [assetProfileIdentifier]: {}
    };

    try {
      historicalData = await this.dataProviderService.getHistoricalRaw({
        assetProfileIdentifiers: [{ dataSource, symbol }],
        from: date,
        to: date
      });
    } catch {}

    return {
      marketPrice:
        historicalData?.[assetProfileIdentifier]?.[
          format(date, DATE_FORMAT, { in: utc })
        ]?.marketPrice
    };
  }

  public async getMarketDataOfMarkets({
    includeHistoricalData
  }: {
    includeHistoricalData: number;
  }): Promise<MarketDataOfMarketsResponse> {
    if (await this.dataProviderService.isDataProviderGhostfolioConfigured()) {
      return this.dataProviderService.getMarketDataOfMarkets({
        includeHistoricalData
      });
    }

    const [
      marketDataFearAndGreedIndexCryptocurrencies,
      marketDataFearAndGreedIndexStocks
    ] = await Promise.all([
      this.get({
        includeHistoricalData,
        dataGatheringItem: {
          dataSource: ghostfolioFearAndGreedIndexDataSourceCryptocurrencies,
          symbol: ghostfolioFearAndGreedIndexSymbolCryptocurrencies
        },
        useIntradayData: true
      }),
      this.get({
        includeHistoricalData,
        dataGatheringItem: {
          dataSource:
            this.dataProviderService.getDataSourceForFearAndGreedIndexStocks(),
          symbol: ghostfolioFearAndGreedIndexSymbolStocks
        },
        useIntradayData: true
      })
    ]);

    return {
      fearAndGreedIndex: {
        CRYPTOCURRENCIES: {
          ...marketDataFearAndGreedIndexCryptocurrencies
        } as SymbolItem,
        STOCKS: {
          ...marketDataFearAndGreedIndexStocks
        } as SymbolItem
      }
    };
  }

  public async lookup({
    includeIndices = false,
    query,
    user
  }: {
    includeIndices?: boolean;
    query: string;
    user: UserWithSettings;
  }): Promise<LookupResponse> {
    const results: LookupResponse = { items: [] };

    if (!query) {
      return results;
    }

    try {
      const { items } = await this.dataProviderService.search({
        includeIndices,
        query,
        user
      });
      results.items = items;
      return results;
    } catch (error) {
      this.logger.error(error.message);

      throw error;
    }
  }
}
