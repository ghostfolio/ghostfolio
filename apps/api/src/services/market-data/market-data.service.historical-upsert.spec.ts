import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';

import { Prisma } from '@prisma/client';

import { HistoricalMarketData, MarketDataService } from './market-data.service';

describe('MarketDataService historical bulk upsert', () => {
  let marketDataService: MarketDataService;
  let statements: Prisma.Sql[];

  const executeRaw = jest.fn(
    (strings: TemplateStringsArray, ...values: Prisma.Sql[]) => {
      statements.push(Prisma.sql(strings, ...values));

      return Promise.resolve(1);
    }
  );

  const transaction = jest.fn(
    async (
      callback: (client: { $executeRaw: typeof executeRaw }) => Promise<void>
    ) => {
      await callback({ $executeRaw: executeRaw });
    }
  );

  function createData(count: number): HistoricalMarketData[] {
    return Array.from({ length: count }, (_, index) => ({
      dataSource: 'YAHOO',
      date: new Date(Date.UTC(2010, 0, index + 1)),
      isCarriedForward: index % 2 === 0,
      marketPrice: 1.123456789 + index,
      state: 'CLOSE',
      symbol: 'GF_TEST'
    }));
  }

  beforeEach(() => {
    jest.clearAllMocks();

    statements = [];

    marketDataService = new MarketDataService({
      $transaction: transaction
    } as unknown as PrismaService);
  });

  it('does not open a transaction for an empty input', async () => {
    await marketDataService.upsertHistoricalData({ data: [] });

    expect(transaction).not.toHaveBeenCalled();
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it.each([
    [1, 1],
    [199, 1],
    [200, 1],
    [201, 2],
    [400, 2],
    [401, 3],
    [3652, 19]
  ])(
    'persists %i observations in %i statements',
    async (count, expectedStatements) => {
      const data = createData(count);

      await marketDataService.upsertHistoricalData({ data });

      expect(transaction).toHaveBeenCalledTimes(1);

      expect(executeRaw).toHaveBeenCalledTimes(expectedStatements);

      expect(statements).toHaveLength(expectedStatements);

      const values = statements.flatMap((statement) => statement.values);

      expect(values).toHaveLength(count * 7);

      for (const statement of statements) {
        expect(statement.values.length).toBeLessThanOrEqual(200 * 7);

        expect(statement.values.length % 7).toBe(0);
      }

      for (let index = 0; index < count; index++) {
        const observation = data[index];
        const offset = index * 7;

        expect(values[offset + 1]).toBe(observation.dataSource);

        expect(values[offset + 2]).toBe(observation.symbol);
        expect(values[offset + 3]).toEqual(observation.date);
        expect(values[offset + 4]).toBe(observation.marketPrice);
        expect(values[offset + 5]).toBe(observation.isCarriedForward);
        expect(values[offset + 6]).toBe(observation.state);
      }

      const identifiers = values.filter((_, index) => index % 7 === 0);

      expect(new Set(identifiers).size).toBe(count);

      for (const identifier of identifiers) {
        expect(typeof identifier).toBe('string');

        expect(String(identifier)).toMatch(
          /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
        );
      }
    }
  );

  it('rejects duplicate keys within a batch', async () => {
    const data = createData(2);

    data[1] = {
      ...data[0],
      marketPrice: 999
    };

    await expect(
      marketDataService.upsertHistoricalData({ data })
    ).rejects.toThrow('Duplicate historical market data observation');

    expect(transaction).not.toHaveBeenCalled();
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it('rejects duplicate keys across batches', async () => {
    const data = createData(201);

    data[200] = {
      ...data[0],
      marketPrice: 999
    };

    await expect(
      marketDataService.upsertHistoricalData({ data })
    ).rejects.toThrow('Duplicate historical market data observation');

    expect(transaction).not.toHaveBeenCalled();
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it('accepts distinct symbols and data sources on the same date', async () => {
    const [observation] = createData(1);

    await marketDataService.upsertHistoricalData({
      data: [
        observation,
        { ...observation, symbol: 'GF_OTHER' },
        { ...observation, dataSource: 'MANUAL' }
      ]
    });

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(executeRaw).toHaveBeenCalledTimes(1);
    expect(statements[0].values).toHaveLength(21);
  });

  it('binds symbols as parameters and updates only mutable fields', async () => {
    const [observation] = createData(1);

    const symbol = "GF_'quoted';--";

    await marketDataService.upsertHistoricalData({
      data: [{ ...observation, symbol }]
    });

    const statement = statements[0];

    expect(statement.values).toContain(symbol);
    expect(statement.text).not.toContain(symbol);

    expect(statement.text).toContain(
      'ON CONFLICT ("dataSource", "symbol", "date")'
    );

    const updateClause = statement.text.split('DO UPDATE SET')[1];

    expect(updateClause).toBeDefined();

    expect(updateClause.replace(/\s+/g, ' ').trim()).toBe(
      '"marketPrice" = EXCLUDED."marketPrice", ' +
        '"isCarriedForward" = EXCLUDED."isCarriedForward", ' +
        '"state" = EXCLUDED."state"'
    );
  });

  it('propagates a failed batch and does not execute subsequent batches', async () => {
    const error = new Error('Second batch failed');

    executeRaw.mockImplementationOnce(() => Promise.resolve(1));
    executeRaw.mockRejectedValueOnce(error);

    await expect(
      marketDataService.upsertHistoricalData({
        data: createData(401)
      })
    ).rejects.toBe(error);

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(executeRaw).toHaveBeenCalledTimes(2);
  });
});
