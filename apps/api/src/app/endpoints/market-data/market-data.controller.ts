import { AllowDuringImpersonation } from '@ghostfolio/api/decorators/allow-during-impersonation.decorator';
import { HasPermission } from '@ghostfolio/api/decorators/has-permission.decorator';
import { HasPermissionGuard } from '@ghostfolio/api/guards/has-permission.guard';
import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { MarketDataService } from '@ghostfolio/api/services/market-data/market-data.service';
import { CnnMarketSentimentService } from '@ghostfolio/api/services/market-sentiment/cnn-market-sentiment.service';
import { SymbolProfileService } from '@ghostfolio/api/services/symbol-profile/symbol-profile.service';
import { SymbolService } from '@ghostfolio/api/services/symbol/symbol.service';
import { UpdateBulkMarketDataDto } from '@ghostfolio/common/dtos';
import {
  getCurrencyFromSymbol,
  getStartOfUtcDate,
  isCurrency
} from '@ghostfolio/common/helper';
import {
  MarketDataOfMarketsResponse,
  SymbolItem
} from '@ghostfolio/common/interfaces';
import { hasPermission, permissions } from '@ghostfolio/common/permissions';
import type { RequestWithUser } from '@ghostfolio/common/types';

import { utc } from '@date-fns/utc';
import {
  Body,
  Controller,
  Get,
  HttpException,
  Inject,
  Param,
  ParseEnumPipe,
  ParseIntPipe,
  Post,
  Query,
  UseGuards
} from '@nestjs/common';
import { REQUEST } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { DataSource, Prisma } from '@prisma/client';
import { isEqual, parseISO } from 'date-fns';
import { getReasonPhrase, StatusCodes } from 'http-status-codes';

@AllowDuringImpersonation()
@Controller('market-data')
export class MarketDataController {
  public constructor(
    private readonly marketDataService: MarketDataService,
    @Inject(REQUEST) private readonly request: RequestWithUser,
    private readonly symbolProfileService: SymbolProfileService,
    private readonly symbolService: SymbolService,
    private readonly configurationService: ConfigurationService,
    private readonly cnnMarketSentimentService: CnnMarketSentimentService
  ) {}

  @Get('markets')
  @HasPermission(permissions.readMarketDataOfMarkets)
  @UseGuards(AuthGuard('jwt'), HasPermissionGuard)
  public async getMarketDataOfMarkets(
    @Query('includeHistoricalData', new ParseIntPipe({ optional: true }))
    includeHistoricalData = 0,
    @Query('includeMarketSentiment') includeMarketSentiment?: string
  ): Promise<MarketDataOfMarketsResponse> {
    if (includeMarketSentiment !== 'true') {
      return this.symbolService.getMarketDataOfMarkets({
        includeHistoricalData
      });
    }

    const result: MarketDataOfMarketsResponse = {
      fearAndGreedIndex: {
        CRYPTOCURRENCIES: {} as SymbolItem,
        STOCKS: {} as SymbolItem
      },
      sentiment: null
    };

    if (
      this.configurationService.getFearAndGreedMode() !== 'CNN' ||
      this.request.user.settings?.settings?.viewMode === 'ZEN'
    ) {
      return result;
    }

    const sentiment = await this.cnnMarketSentimentService.get();

    if (sentiment) {
      const days = Math.min(365, Math.max(0, includeHistoricalData));
      const day = 86_400_000;
      const end = Math.floor(Date.now() / day) * day;
      const start = end - (days - 1) * day;

      result.sentiment = {
        ...sentiment,
        historicalData:
          days > 0
            ? sentiment.historicalData.filter(({ date }) => {
                const timestamp = Date.parse(date);
                return timestamp >= start && timestamp <= end;
              })
            : []
      };
    }

    return result;
  }

  @Post(':dataSource/:symbol')
  @UseGuards(AuthGuard('jwt'))
  public async updateMarketData(
    @Body() data: UpdateBulkMarketDataDto,
    @Param('dataSource', new ParseEnumPipe(DataSource))
    dataSource: DataSource,
    @Param('symbol') symbol: string
  ) {
    const [assetProfile] = await this.symbolProfileService.getSymbolProfiles([
      { dataSource, symbol }
    ]);

    if (!assetProfile && !isCurrency(getCurrencyFromSymbol(symbol))) {
      throw new HttpException(
        getReasonPhrase(StatusCodes.NOT_FOUND),
        StatusCodes.NOT_FOUND
      );
    }

    const canUpsertAllAssetProfiles =
      hasPermission(
        this.request.user.permissions,
        permissions.createMarketData
      ) &&
      hasPermission(
        this.request.user.permissions,
        permissions.updateMarketData
      );

    const canUpsertOwnAssetProfile =
      assetProfile?.userId === this.request.user.id &&
      hasPermission(
        this.request.user.permissions,
        permissions.createMarketDataOfOwnAssetProfile
      ) &&
      hasPermission(
        this.request.user.permissions,
        permissions.updateMarketDataOfOwnAssetProfile
      );

    if (!canUpsertAllAssetProfiles && !canUpsertOwnAssetProfile) {
      throw new HttpException(
        getReasonPhrase(StatusCodes.FORBIDDEN),
        StatusCodes.FORBIDDEN
      );
    }

    const dataBulkUpdate: Prisma.MarketDataUpdateInput[] = data.marketData.map(
      ({ date, marketPrice }) => ({
        dataSource,
        marketPrice,
        symbol,
        date: getStartOfUtcDate(parseISO(date, { in: utc })),
        state: 'CLOSE'
      })
    );

    // Market data used to be stored at the given date in the time zone of the
    // instance. Delete the items at exactly these times, unless they are at
    // midnight (UTC), so that they do not take precedence over the items at
    // midnight (UTC). Any other items are kept.
    const datesToDelete = data.marketData
      .map(({ date }) => {
        return parseISO(date);
      })
      .filter((date) => {
        return !isEqual(date, getStartOfUtcDate(date));
      });

    return this.marketDataService.updateMany({
      data: dataBulkUpdate,
      ...(datesToDelete.length > 0
        ? {
            whereToDelete: {
              dataSource,
              symbol,
              date: { in: datesToDelete }
            }
          }
        : {})
    });
  }
}
