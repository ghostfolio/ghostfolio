import { DataProviderService } from '@ghostfolio/api/services/data-provider/data-provider.service';
import { MarketDataService } from '@ghostfolio/api/services/market-data/market-data.service';
import { SymbolProfileService } from '@ghostfolio/api/services/symbol-profile/symbol-profile.service';
import { SubscriptionType } from '@ghostfolio/common/enums';
import { getAssetProfileIdentifier } from '@ghostfolio/common/helper';
import { UserWithSettings } from '@ghostfolio/common/types';

import { DataSource } from '@prisma/client';

import { SymbolService } from './symbol.service';

describe('SymbolService', () => {
  const assetProfileIdentifier = {
    dataSource: DataSource.FINANCIAL_MODELING_PREP,
    symbol: 'AAPL'
  };

  const subscription = {
    type: SubscriptionType.Basic
  } as UserWithSettings['subscription'];

  let getHistoricalRaw: jest.Mock;
  let getLatest: jest.Mock;
  let getQuotes: jest.Mock;
  let getRange: jest.Mock;
  let getSymbolProfiles: jest.Mock;
  let isPremiumRequired: jest.Mock;
  let symbolService: SymbolService;

  beforeEach(() => {
    getHistoricalRaw = jest.fn().mockResolvedValue({
      [getAssetProfileIdentifier(assetProfileIdentifier)]: {
        '2026-12-18': { marketPrice: 340 }
      }
    });
    getLatest = jest.fn().mockResolvedValue({ marketPrice: 342.01 });
    getQuotes = jest.fn().mockResolvedValue({
      [getAssetProfileIdentifier(assetProfileIdentifier)]: {
        currency: 'USD',
        marketPrice: 341.65
      }
    });
    getRange = jest.fn().mockResolvedValue([{ marketPrice: 339 }]);
    getSymbolProfiles = jest.fn().mockResolvedValue([{ currency: 'USD' }]);
    isPremiumRequired = jest.fn().mockReturnValue(false);

    symbolService = new SymbolService(
      {
        getHistoricalRaw,
        getQuotes,
        isPremiumRequired
      } as unknown as DataProviderService,
      { getLatest, getRange } as unknown as MarketDataService,
      { getSymbolProfiles } as unknown as SymbolProfileService
    );
  });

  describe('get', () => {
    it('gives the market price of the quote', async () => {
      await expect(
        symbolService.get({
          subscription,
          dataGatheringItem: assetProfileIdentifier
        })
      ).resolves.toEqual({
        ...assetProfileIdentifier,
        currency: 'USD',
        historicalData: [],
        marketPrice: 341.65
      });

      expect(getLatest).not.toHaveBeenCalled();
    });

    it('gives the latest stored market price without a request to the data provider if Premium is required', async () => {
      isPremiumRequired.mockReturnValue(true);

      await expect(
        symbolService.get({
          subscription,
          dataGatheringItem: assetProfileIdentifier
        })
      ).resolves.toEqual({
        ...assetProfileIdentifier,
        currency: 'USD',
        historicalData: [],
        marketPrice: 342.01
      });

      expect(getQuotes).not.toHaveBeenCalled();
      expect(isPremiumRequired).toHaveBeenCalledWith({
        subscription,
        dataSource: DataSource.FINANCIAL_MODELING_PREP
      });
    });

    it('gives no symbol item without a stored market price if Premium is required', async () => {
      getLatest.mockResolvedValue(null);
      getSymbolProfiles.mockResolvedValue([]);
      isPremiumRequired.mockReturnValue(true);

      await expect(
        symbolService.get({
          subscription,
          dataGatheringItem: assetProfileIdentifier
        })
      ).resolves.toBeUndefined();

      expect(getQuotes).not.toHaveBeenCalled();
    });
  });

  describe('getForDate', () => {
    const date = new Date('2026-12-18T00:00:00.000Z');

    it('gives the market price of the data provider', async () => {
      await expect(
        symbolService.getForDate({
          ...assetProfileIdentifier,
          date,
          subscription
        })
      ).resolves.toEqual({ marketPrice: 340 });

      expect(getRange).not.toHaveBeenCalled();
    });

    it('gives the stored market price without a request to the data provider if Premium is required', async () => {
      isPremiumRequired.mockReturnValue(true);

      await expect(
        symbolService.getForDate({
          ...assetProfileIdentifier,
          date,
          subscription
        })
      ).resolves.toEqual({ marketPrice: 339 });

      expect(getHistoricalRaw).not.toHaveBeenCalled();
      expect(getRange).toHaveBeenCalledWith({
        assetProfileIdentifiers: [assetProfileIdentifier],
        dateQuery: { in: [date] }
      });
    });
  });
});
