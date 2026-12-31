import { ActivitiesService } from '@ghostfolio/api/services/activities/activities.service';
import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { DataProviderService } from '@ghostfolio/api/services/data-provider/data-provider.service';
import { MarketDataService } from '@ghostfolio/api/services/market-data/market-data.service';
import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import { PropertyService } from '@ghostfolio/api/services/property/property.service';
import { RedisCacheService } from '@ghostfolio/api/services/redis-cache/redis-cache.service';
import { resetHours } from '@ghostfolio/common/helper';
import { AssetProfileIdentifier } from '@ghostfolio/common/interfaces';

import {
  DataSource,
  MarketData,
  Order,
  Type as ActivityType
} from '@prisma/client';
import { addDays, subDays } from 'date-fns';

import { CurrentRateService } from './current-rate.service';
import { DateQuery } from './interfaces/date-query.interface';
import { GetValuesObject } from './interfaces/get-values-object.interface';

jest.mock('@ghostfolio/api/services/market-data/market-data.service', () => {
  return {
    MarketDataService: jest.fn().mockImplementation(() => {
      return {
        get: (date: Date, symbol: string) => {
          return Promise.resolve<MarketData>({
            date,
            symbol,
            createdAt: date,
            dataSource: DataSource.YAHOO,
            id: 'aefcbe3a-ee10-4c4f-9f2d-8ffad7b05584',
            isCarriedForward: false,
            marketPrice: 1847.839966,
            state: 'CLOSE'
          });
        },
        getLatest: () => {
          return Promise.resolve<MarketData | null>(null);
        },
        getRange: ({
          assetProfileIdentifiers,
          dateQuery
        }: {
          assetProfileIdentifiers: AssetProfileIdentifier[];
          dateQuery: Required<Pick<DateQuery, 'gte' | 'lt'>>;
          take?: number;
        }) => {
          return Promise.resolve<MarketData[]>([
            {
              createdAt: dateQuery.gte,
              dataSource: assetProfileIdentifiers[0].dataSource,
              date: dateQuery.gte,
              id: '8fa48fde-f397-4b0d-adbc-fb940e830e6d',
              isCarriedForward: false,
              marketPrice: 1841.823902,
              state: 'CLOSE',
              symbol: assetProfileIdentifiers[0].symbol
            },
            {
              createdAt: dateQuery.lt,
              dataSource: assetProfileIdentifiers[0].dataSource,
              date: dateQuery.lt,
              id: '082d6893-df27-4c91-8a5d-092e84315b56',
              isCarriedForward: false,
              marketPrice: 1847.839966,
              state: 'CLOSE',
              symbol: assetProfileIdentifiers[0].symbol
            }
          ]);
        }
      };
    })
  };
});

jest.mock(
  '@ghostfolio/api/services/exchange-rate-data/exchange-rate-data.service',
  () => {
    return {
      ExchangeRateDataService: jest.fn().mockImplementation(() => {
        return {
          initialize: () => Promise.resolve(),
          toCurrency: (value: number) => {
            return 1 * value;
          },
          getExchangeRates: () => Promise.resolve()
        };
      })
    };
  }
);

jest.mock('@ghostfolio/api/services/property/property.service', () => {
  return {
    PropertyService: jest.fn().mockImplementation(() => {
      return {
        getByKey: () => Promise.resolve({})
      };
    })
  };
});

describe('CurrentRateService', () => {
  let activitiesService: ActivitiesService;
  let currentRateService: CurrentRateService;
  let dataProviderService: DataProviderService;
  let marketDataService: MarketDataService;
  let propertyService: PropertyService;

  beforeAll(async () => {
    activitiesService = {
      getLatestActivity: () => {
        return Promise.resolve<Order | null>(null);
      }
    } as unknown as ActivitiesService;

    propertyService = new PropertyService({} as PrismaService);

    dataProviderService = new DataProviderService(
      {} as ConfigurationService,
      [],
      {} as MarketDataService,
      {} as PrismaService,
      propertyService,
      {} as RedisCacheService
    );

    marketDataService = new MarketDataService({} as PrismaService);

    currentRateService = new CurrentRateService(
      activitiesService,
      dataProviderService,
      marketDataService
    );
  });

  it('getValues', async () => {
    expect(
      await currentRateService.getValues({
        assetProfileIdentifiersWithQuotes: [
          { dataSource: DataSource.YAHOO, symbol: 'AMZN' }
        ],
        dataGatheringItems: [{ dataSource: DataSource.YAHOO, symbol: 'AMZN' }],
        dateQuery: {
          lt: new Date(Date.UTC(2020, 0, 2, 0, 0, 0)),
          gte: new Date(Date.UTC(2020, 0, 1, 0, 0, 0))
        }
      })
    ).toMatchObject<GetValuesObject>({
      dataProviderInfos: [],
      errors: [],
      values: [
        {
          dataSource: 'YAHOO',
          date: new Date('2020-01-01T00:00:00.000Z'),
          marketPrice: 1841.823902,
          symbol: 'AMZN'
        },
        {
          dataSource: 'YAHOO',
          date: new Date('2020-01-02T00:00:00.000Z'),
          marketPrice: 1847.839966,
          symbol: 'AMZN'
        }
      ]
    });
  });

  it('should get the historical market data per asset profile', async () => {
    const dateQuery: DateQuery = {
      gte: new Date(Date.UTC(2020, 0, 1, 0, 0, 0)),
      lt: new Date(Date.UTC(2020, 0, 2, 0, 0, 0))
    };

    const getRange = jest.spyOn(marketDataService, 'getRange');

    const { values } = await currentRateService.getValues({
      dateQuery,
      assetProfileIdentifiersWithQuotes: [],
      dataGatheringItems: [
        { dataSource: DataSource.YAHOO, symbol: 'AMZN' },
        { dataSource: DataSource.YAHOO, symbol: 'MSFT' }
      ]
    });

    expect(getRange).toHaveBeenCalledTimes(2);
    expect(getRange).toHaveBeenNthCalledWith(1, {
      dateQuery,
      assetProfileIdentifiers: [
        { dataSource: DataSource.YAHOO, symbol: 'AMZN' }
      ]
    });
    expect(getRange).toHaveBeenNthCalledWith(2, {
      dateQuery,
      assetProfileIdentifiers: [
        { dataSource: DataSource.YAHOO, symbol: 'MSFT' }
      ]
    });
    expect(
      values.map(({ symbol }) => {
        return symbol;
      })
    ).toEqual(['AMZN', 'AMZN', 'MSFT', 'MSFT']);

    getRange.mockRestore();
  });

  describe('getValues without a quote', () => {
    const today = resetHours(new Date());
    const yesterday = subDays(today, 1);

    const dataGatheringItems: AssetProfileIdentifier[] = [
      { dataSource: DataSource.YAHOO, symbol: 'AMZN' }
    ];

    const dateQuery: DateQuery = {
      gte: yesterday,
      lt: addDays(today, 1)
    };

    beforeEach(() => {
      jest.spyOn(dataProviderService, 'getQuotes').mockResolvedValue({});
      jest.spyOn(marketDataService, 'getRange').mockResolvedValue([]);
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('should fall back to the latest market price', async () => {
      const getLatestActivity = jest
        .spyOn(activitiesService, 'getLatestActivity')
        .mockResolvedValue({ unitPrice: 1000 } as Order);

      jest.spyOn(marketDataService, 'getLatest').mockResolvedValue({
        createdAt: yesterday,
        dataSource: DataSource.YAHOO,
        date: yesterday,
        id: '4f2b8a1e-7c3d-4e5f-9a6b-1c2d3e4f5a6b',
        isCarriedForward: false,
        marketPrice: 1847.839966,
        state: 'CLOSE',
        symbol: 'AMZN'
      });

      const { errors, values } = await currentRateService.getValues({
        dataGatheringItems,
        dateQuery,
        assetProfileIdentifiersWithQuotes: dataGatheringItems
      });

      expect(getLatestActivity).not.toHaveBeenCalled();
      expect(errors).toEqual(dataGatheringItems);
      expect(values).toEqual([
        {
          dataSource: DataSource.YAHOO,
          date: today,
          marketPrice: 1847.839966,
          symbol: 'AMZN'
        }
      ]);
    });

    it('should fall back to the unit price of the latest buy or sell activity without market data', async () => {
      const getLatestActivity = jest
        .spyOn(activitiesService, 'getLatestActivity')
        .mockResolvedValue({ unitPrice: 1000 } as Order);

      jest.spyOn(marketDataService, 'getLatest').mockResolvedValue(null);

      const { errors, values } = await currentRateService.getValues({
        dataGatheringItems,
        dateQuery,
        assetProfileIdentifiersWithQuotes: dataGatheringItems
      });

      expect(getLatestActivity).toHaveBeenCalledWith({
        dataSource: DataSource.YAHOO,
        symbol: 'AMZN',
        types: [ActivityType.BUY, ActivityType.SELL]
      });
      expect(errors).toEqual(dataGatheringItems);
      expect(values).toEqual([
        {
          dataSource: DataSource.YAHOO,
          date: today,
          marketPrice: 1000,
          symbol: 'AMZN'
        }
      ]);
    });

    it('should carry the latest market price forward without a quote request', async () => {
      const getQuotes = jest.spyOn(dataProviderService, 'getQuotes');

      jest.spyOn(marketDataService, 'getRange').mockResolvedValue([
        {
          createdAt: yesterday,
          dataSource: DataSource.YAHOO,
          date: yesterday,
          id: 'd51d4e0b-9d1f-4d2e-8a0c-9a0f5c6b1d22',
          isCarriedForward: false,
          marketPrice: 1841.823902,
          state: 'CLOSE',
          symbol: 'AMZN'
        }
      ]);

      const { errors, values } = await currentRateService.getValues({
        dataGatheringItems,
        dateQuery,
        assetProfileIdentifiersWithQuotes: []
      });

      expect(getQuotes).toHaveBeenCalledWith(
        expect.objectContaining({ items: [] })
      );
      expect(errors).toEqual([]);
      expect(values).toEqual([
        {
          dataSource: DataSource.YAHOO,
          date: yesterday,
          marketPrice: 1841.823902,
          symbol: 'AMZN'
        },
        {
          dataSource: DataSource.YAHOO,
          date: today,
          marketPrice: 1841.823902,
          symbol: 'AMZN'
        }
      ]);
    });
  });
});
