import { DataGatheringItem } from '@ghostfolio/api/services/interfaces/interfaces';
import { DateQuery } from '@ghostfolio/api/services/portfolio/interfaces/date-query.interface';
import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import { DEFAULT_PROCESSOR_GATHER_HISTORICAL_MARKET_DATA_TIMEOUT } from '@ghostfolio/common/config';
import { resetHours } from '@ghostfolio/common/helper';
import { AssetProfileIdentifier } from '@ghostfolio/common/interfaces';

import { Injectable } from '@nestjs/common';
import {
  DataSource,
  MarketData,
  MarketDataState,
  Prisma
} from '@prisma/client';
import { randomUUID } from 'node:crypto';

const HISTORICAL_MARKET_DATA_BATCH_SIZE = 200;

export type HistoricalMarketData = Pick<
  MarketData,
  | 'dataSource'
  | 'date'
  | 'isCarriedForward'
  | 'marketPrice'
  | 'state'
  | 'symbol'
>;

@Injectable()
export class MarketDataService {
  public constructor(private readonly prismaService: PrismaService) {}

  public async deleteMany({ dataSource, symbol }: AssetProfileIdentifier) {
    return this.prismaService.marketData.deleteMany({
      where: {
        dataSource,
        symbol
      }
    });
  }

  public async get({
    dataSource,
    date = new Date(),
    symbol
  }: DataGatheringItem): Promise<MarketData | null> {
    return await this.prismaService.marketData.findFirst({
      where: {
        dataSource,
        symbol,
        date: resetHours(date)
      }
    });
  }

  public async getLatest({
    dataSource,
    symbol
  }: AssetProfileIdentifier): Promise<MarketData | null> {
    return this.prismaService.marketData.findFirst({
      orderBy: [{ date: 'desc' }],
      where: {
        dataSource,
        symbol
      }
    });
  }

  public async getMax({ dataSource, symbol }: AssetProfileIdentifier) {
    return this.prismaService.marketData.findFirst({
      select: {
        date: true,
        marketPrice: true
      },
      orderBy: [
        {
          marketPrice: 'desc'
        }
      ],
      where: {
        dataSource,
        symbol
      }
    });
  }

  public async getRange({
    assetProfileIdentifiers,
    dateQuery,
    take
  }: {
    assetProfileIdentifiers: AssetProfileIdentifier[];
    dateQuery: DateQuery;
    take?: number;
  }): Promise<MarketData[]> {
    return this.prismaService.marketData.findMany({
      take,
      orderBy: [
        {
          date: 'asc'
        },
        {
          symbol: 'asc'
        }
      ],
      where: {
        date: dateQuery,
        OR: assetProfileIdentifiers.map(({ dataSource, symbol }) => {
          return {
            dataSource,
            symbol
          };
        })
      }
    });
  }

  public async marketDataItems(params: {
    select?: Prisma.MarketDataSelectScalar;
    skip?: number;
    take?: number;
    cursor?: Prisma.MarketDataWhereUniqueInput;
    where?: Prisma.MarketDataWhereInput;
    orderBy?: Prisma.MarketDataOrderByWithRelationInput;
  }): Promise<MarketData[]> {
    const { select, skip, take, cursor, where, orderBy } = params;

    return this.prismaService.marketData.findMany({
      select,
      cursor,
      orderBy,
      skip,
      take,
      where
    });
  }

  /**
   * Atomically replace market data for a symbol within a date range.
   * Deletes existing data in the range and inserts new data within a single
   * transaction to prevent data loss if the operation fails.
   */
  public async replaceForSymbol({
    data,
    dataSource,
    symbol
  }: AssetProfileIdentifier & { data: Prisma.MarketDataUpdateInput[] }) {
    await this.prismaService.$transaction(
      async (prisma) => {
        if (data.length > 0) {
          let minTime = Infinity;
          let maxTime = -Infinity;

          for (const { date } of data) {
            const time = (date as Date).getTime();

            if (time < minTime) {
              minTime = time;
            }

            if (time > maxTime) {
              maxTime = time;
            }
          }

          const minDate = new Date(minTime);
          const maxDate = new Date(maxTime);

          await prisma.marketData.deleteMany({
            where: {
              dataSource,
              symbol,
              date: {
                gte: minDate,
                lte: maxDate
              }
            }
          });

          await prisma.marketData.createMany({
            data: data.map(
              ({ date, isCarriedForward, marketPrice, state }) => ({
                dataSource,
                symbol,
                date: date as Date,
                isCarriedForward: isCarriedForward as boolean,
                marketPrice: marketPrice as number,
                state: state as MarketDataState
              })
            ),
            skipDuplicates: true
          });
        }
      },
      { timeout: DEFAULT_PROCESSOR_GATHER_HISTORICAL_MARKET_DATA_TIMEOUT }
    );
  }

  public updateAssetProfileIdentifier(
    oldAssetProfileIdentifier: AssetProfileIdentifier,
    newAssetProfileIdentifier: AssetProfileIdentifier
  ) {
    return this.prismaService.marketData.updateMany({
      data: {
        dataSource: newAssetProfileIdentifier.dataSource,
        symbol: newAssetProfileIdentifier.symbol
      },
      where: {
        dataSource: oldAssetProfileIdentifier.dataSource,
        symbol: oldAssetProfileIdentifier.symbol
      }
    });
  }

  /**
   * Atomically upsert historical observations without returning the
   * persisted rows. Each observation must have a unique market data key.
   */
  public async upsertHistoricalData({
    data
  }: {
    data: HistoricalMarketData[];
  }): Promise<void> {
    if (data.length === 0) {
      return;
    }

    const keys = new Set<string>();

    for (const { dataSource, date, symbol } of data) {
      const key = JSON.stringify([dataSource, symbol, date.toISOString()]);

      if (keys.has(key)) {
        throw new Error('Duplicate historical market data observation');
      }

      keys.add(key);
    }

    await this.prismaService.$transaction(async (prisma) => {
      for (
        let offset = 0;
        offset < data.length;
        offset += HISTORICAL_MARKET_DATA_BATCH_SIZE
      ) {
        const batch = data.slice(
          offset,
          offset + HISTORICAL_MARKET_DATA_BATCH_SIZE
        );

        const values = batch.map(
          ({
            dataSource,
            date,
            isCarriedForward,
            marketPrice,
            state,
            symbol
          }) => {
            return Prisma.sql`(
              ${randomUUID()},
              ${dataSource}::"DataSource",
              ${symbol},
              ${date},
              ${marketPrice},
              ${isCarriedForward},
              ${state}::"MarketDataState"
            )`;
          }
        );

        await prisma.$executeRaw`
          INSERT INTO "MarketData" (
            "id",
            "dataSource",
            "symbol",
            "date",
            "marketPrice",
            "isCarriedForward",
            "state"
          )
          VALUES ${Prisma.join(values)}
          ON CONFLICT ("dataSource", "symbol", "date")
          DO UPDATE SET
            "marketPrice" = EXCLUDED."marketPrice",
            "isCarriedForward" = EXCLUDED."isCarriedForward",
            "state" = EXCLUDED."state"
        `;
      }
    });
  }

  /**
   * Upsert market data by imitating missing upsertMany functionality
   * with $transaction. Optionally delete market data in the same transaction.
   */
  public async updateMany({
    data,
    whereToDelete
  }: {
    data: Prisma.MarketDataUpdateInput[];
    whereToDelete?: Prisma.MarketDataWhereInput;
  }): Promise<MarketData[]> {
    const upsertPromises = data.map(
      ({ dataSource, date, isCarriedForward, marketPrice, symbol, state }) => {
        return this.prismaService.marketData.upsert({
          create: {
            dataSource: dataSource as DataSource,
            date: date as Date,
            isCarriedForward: isCarriedForward as boolean,
            marketPrice: marketPrice as number,
            state: state as MarketDataState,
            symbol: symbol as string
          },
          update: {
            isCarriedForward: (isCarriedForward ?? false) as boolean,
            marketPrice: marketPrice as number,
            state: state as MarketDataState
          },
          where: {
            dataSource_symbol_date: {
              dataSource: dataSource as DataSource,
              date: date as Date,
              symbol: symbol as string
            }
          }
        });
      }
    );

    if (!whereToDelete) {
      return this.prismaService.$transaction(upsertPromises);
    }

    const [, ...marketData] = await this.prismaService.$transaction([
      this.prismaService.marketData.deleteMany({ where: whereToDelete }),
      ...upsertPromises
    ]);

    return marketData;
  }
}
