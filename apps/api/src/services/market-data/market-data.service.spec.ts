import { parseDate } from '@ghostfolio/common/helper';

import { Prisma } from '@prisma/client';

import { MarketDataService } from './market-data.service';

describe('MarketDataService', () => {
  let marketDataService: MarketDataService;
  let prismaService: {
    $transaction: jest.Mock;
    marketData: {
      deleteMany: jest.Mock;
      upsert: jest.Mock;
    };
  };

  beforeEach(() => {
    prismaService = {
      $transaction: jest.fn().mockImplementation((callback) => {
        return callback(prismaService);
      }),
      marketData: {
        deleteMany: jest.fn(),
        upsert: jest.fn().mockResolvedValue({})
      }
    };

    marketDataService = new MarketDataService(prismaService as any);
  });

  describe('updateMany', () => {
    it('does not drop isCarriedForward', async () => {
      await marketDataService.updateMany({
        data: [
          {
            dataSource: 'YAHOO',
            date: parseDate('2026-08-22'),
            isCarriedForward: true,
            marketPrice: 100,
            state: 'CLOSE',
            symbol: 'AAPL'
          }
        ]
      });

      expect(prismaService.marketData.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({ isCarriedForward: true }),
          update: expect.objectContaining({ isCarriedForward: true })
        })
      );
    });

    it('resets isCarriedForward if it is omitted by the caller', async () => {
      await marketDataService.updateMany({
        data: [
          {
            dataSource: 'YAHOO',
            date: parseDate('2026-08-22'),
            marketPrice: 100,
            state: 'CLOSE',
            symbol: 'AAPL'
          }
        ]
      });

      expect(prismaService.marketData.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          update: expect.objectContaining({ isCarriedForward: false })
        })
      );
    });

    it('does not start a transaction without any items', async () => {
      await expect(marketDataService.updateMany({ data: [] })).resolves.toEqual(
        []
      );

      expect(prismaService.$transaction).not.toHaveBeenCalled();
    });
  });

  describe('updateMany with market data to delete', () => {
    const data: Prisma.MarketDataUpdateInput[] = [
      {
        dataSource: 'MANUAL',
        date: new Date('2026-11-08T00:00:00.000Z'),
        marketPrice: 100,
        state: 'CLOSE',
        symbol: 'GF_TEST'
      }
    ];

    beforeEach(() => {
      prismaService.marketData.deleteMany.mockResolvedValue({ count: 1 });
      prismaService.marketData.upsert.mockResolvedValue({ marketPrice: 100 });
    });

    it('deletes and updates in one transaction and returns the updated items', async () => {
      const whereToDelete: Prisma.MarketDataWhereInput = {
        dataSource: 'MANUAL',
        date: { in: [new Date('2026-11-07T23:00:00.000Z')] },
        symbol: 'GF_TEST'
      };

      await expect(
        marketDataService.updateMany({ data, whereToDelete })
      ).resolves.toEqual([{ marketPrice: 100 }]);

      expect(prismaService.$transaction).toHaveBeenCalledTimes(1);
      expect(prismaService.marketData.deleteMany).toHaveBeenCalledWith({
        where: whereToDelete
      });
      expect(
        prismaService.marketData.deleteMany.mock.invocationCallOrder[0]
      ).toBeLessThan(
        prismaService.marketData.upsert.mock.invocationCallOrder[0]
      );
    });

    it('does not delete anything by default', async () => {
      await expect(marketDataService.updateMany({ data })).resolves.toEqual([
        { marketPrice: 100 }
      ]);

      expect(prismaService.marketData.deleteMany).not.toHaveBeenCalled();
    });
  });

  describe('replaceForSymbol', () => {
    it('deletes the date range and does not drop isCarriedForward', async () => {
      await marketDataService.replaceForSymbol({
        data: [
          {
            dataSource: 'YAHOO',
            date: parseDate('2026-08-21'),
            isCarriedForward: false,
            marketPrice: 100,
            state: 'CLOSE',
            symbol: 'AAPL'
          },
          {
            dataSource: 'YAHOO',
            date: parseDate('2026-08-22'),
            isCarriedForward: true,
            marketPrice: 100,
            state: 'CLOSE',
            symbol: 'AAPL'
          }
        ],
        dataSource: 'YAHOO',
        symbol: 'AAPL'
      });

      expect(prismaService.marketData.deleteMany).toHaveBeenCalledWith({
        where: {
          dataSource: 'YAHOO',
          date: { gte: parseDate('2026-08-21'), lte: parseDate('2026-08-22') },
          symbol: 'AAPL'
        }
      });
      expect(
        prismaService.marketData.upsert.mock.calls.map(([{ create }]) => {
          return create.isCarriedForward;
        })
      ).toEqual([false, true]);
    });
  });
});
