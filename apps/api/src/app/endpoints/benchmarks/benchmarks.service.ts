import { BenchmarkService } from '@ghostfolio/api/services/benchmark/benchmark.service';
import { ExchangeRateDataService } from '@ghostfolio/api/services/exchange-rate-data/exchange-rate-data.service';
import { MarketDataService } from '@ghostfolio/api/services/market-data/market-data.service';
import { PortfolioService } from '@ghostfolio/api/services/portfolio/portfolio.service';
import { SymbolService } from '@ghostfolio/api/services/symbol/symbol.service';
import { DEFAULT_CURRENCY } from '@ghostfolio/common/config';
import { DATE_FORMAT, parseDate, resetHours } from '@ghostfolio/common/helper';
import {
  AssetProfileIdentifier,
  BenchmarkMarketDataDetailsResponse,
  Filter,
  UserSettings
} from '@ghostfolio/common/interfaces';
import { DateRange, UserWithSettings } from '@ghostfolio/common/types';

import { utc } from '@date-fns/utc';
import { Injectable, Logger } from '@nestjs/common';
import { format, isSameDay, min } from 'date-fns';
import { isNumber } from 'lodash-es';

@Injectable()
export class BenchmarksService {
  private readonly logger = new Logger(BenchmarksService.name);

  public constructor(
    private readonly benchmarkService: BenchmarkService,
    private readonly exchangeRateDataService: ExchangeRateDataService,
    private readonly marketDataService: MarketDataService,
    private readonly portfolioService: PortfolioService,
    private readonly symbolService: SymbolService
  ) {}

  public async getMarketDataForUser({
    dataSource,
    dateRange,
    endDate = new Date(),
    filters,
    startDate,
    subscription,
    symbol,
    userId,
    userSettings,
    withExcludedAccounts
  }: {
    dateRange: DateRange;
    endDate?: Date;
    filters?: Filter[];
    startDate: Date;
    subscription: UserWithSettings['subscription'];
    userId: string;
    userSettings: UserSettings;
    withExcludedAccounts?: boolean;
  } & AssetProfileIdentifier): Promise<BenchmarkMarketDataDetailsResponse> {
    const marketData: { date: string; value: number }[] = [];
    const userCurrency = userSettings.baseCurrency ?? DEFAULT_CURRENCY;

    const { chart = [] } = await this.portfolioService.getPerformance({
      dateRange,
      filters,
      userId,
      withExcludedAccounts
    });

    const chartDates = chart.flatMap(({ date }) => {
      const parsedDate = parseDate(date);

      return parsedDate ? [resetHours(parsedDate)] : [];
    });

    const [currentSymbolItem, marketDataItems] = await Promise.all([
      this.symbolService.get({
        subscription,
        dataGatheringItem: {
          dataSource,
          symbol
        }
      }),
      this.marketDataService.marketDataItems({
        orderBy: {
          date: 'asc'
        },
        where: {
          dataSource,
          symbol,
          date: {
            in: chartDates
          }
        }
      })
    ]);

    if (!currentSymbolItem) {
      this.logger.error(
        `No current market price is available for ${symbol} (${dataSource})`
      );

      return { marketData };
    }

    const [baselineDate] = chartDates;

    if (!baselineDate) {
      return { marketData };
    }

    // The market data of the benchmark can start after the baseline date.
    // In this case, the first market data item is the start and there is no
    // value before it.
    const [firstMarketDataItem] = marketDataItems;
    const marketPriceAtStartDate = firstMarketDataItem?.marketPrice;

    if (!marketPriceAtStartDate) {
      this.logger.error(
        `No historical market data has been found for ${symbol} (${dataSource}) since ${format(
          baselineDate,
          DATE_FORMAT,
          { in: utc }
        )}`
      );

      return { marketData };
    }

    if (!isSameDay(firstMarketDataItem.date, baselineDate)) {
      // If market data exists before the baseline date, the market data at
      // the baseline date is missing and the benchmark does not start later
      const [marketDataItemBeforeBaselineDate] =
        await this.marketDataService.getRange({
          assetProfileIdentifiers: [{ dataSource, symbol }],
          dateQuery: { lt: baselineDate },
          take: 1
        });

      if (marketDataItemBeforeBaselineDate) {
        this.logger.error(
          `No historical market data has been found for ${symbol} (${dataSource}) at ${format(
            baselineDate,
            DATE_FORMAT,
            { in: utc }
          )}`
        );

        return { marketData };
      }

      this.logger.warn(
        `The market data of ${symbol} (${dataSource}) starts at ${format(
          firstMarketDataItem.date,
          DATE_FORMAT,
          { in: utc }
        )}, after the baseline date ${format(baselineDate, DATE_FORMAT, { in: utc })}`
      );
    }

    const exchangeRates =
      await this.exchangeRateDataService.getExchangeRatesByCurrency({
        currencies: currentSymbolItem.currency
          ? [currentSymbolItem.currency]
          : [],
        startDate: min([baselineDate, startDate]),
        targetCurrency: userCurrency
      });

    // TODO: Format the keys of the exchange rates in UTC, together with the
    // market data in the portfolio calculator
    const exchangeRateAtStartDate =
      exchangeRates[`${currentSymbolItem.currency}${userCurrency}`]?.[
        format(firstMarketDataItem.date, DATE_FORMAT)
      ];

    for (const marketDataItem of marketDataItems) {
      const exchangeRate =
        exchangeRates[`${currentSymbolItem.currency}${userCurrency}`]?.[
          format(marketDataItem.date, DATE_FORMAT)
        ];

      const exchangeRateFactor =
        isNumber(exchangeRateAtStartDate) && isNumber(exchangeRate)
          ? exchangeRate / exchangeRateAtStartDate
          : 1;

      marketData.push({
        date: format(marketDataItem.date, DATE_FORMAT, { in: utc }),
        value:
          marketPriceAtStartDate === 0
            ? 0
            : this.benchmarkService.calculateChangeInPercentage(
                marketPriceAtStartDate,
                marketDataItem.marketPrice * exchangeRateFactor
              ) * 100
      });
    }

    const lastMarketDataItem = marketData.at(-1);
    const lastMarketDataDate = lastMarketDataItem
      ? parseDate(lastMarketDataItem.date)
      : undefined;
    const includesEndDate = lastMarketDataDate
      ? isSameDay(lastMarketDataDate, endDate)
      : false;

    if (currentSymbolItem?.marketPrice && !includesEndDate) {
      const exchangeRate =
        exchangeRates[`${currentSymbolItem.currency}${userCurrency}`]?.[
          format(endDate, DATE_FORMAT)
        ];

      const exchangeRateFactor =
        isNumber(exchangeRateAtStartDate) && isNumber(exchangeRate)
          ? exchangeRate / exchangeRateAtStartDate
          : 1;

      marketData.push({
        date: format(endDate, DATE_FORMAT),
        value:
          this.benchmarkService.calculateChangeInPercentage(
            marketPriceAtStartDate,
            currentSymbolItem.marketPrice * exchangeRateFactor
          ) * 100
      });
    }

    return {
      marketData
    };
  }
}
