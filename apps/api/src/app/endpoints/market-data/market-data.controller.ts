import { AllowDuringImpersonation } from '@ghostfolio/api/decorators/allow-during-impersonation.decorator';
import { HasPermission } from '@ghostfolio/api/decorators/has-permission.decorator';
import { HasPermissionGuard } from '@ghostfolio/api/guards/has-permission.guard';
import { MarketDataService } from '@ghostfolio/api/services/market-data/market-data.service';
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
  MarketDataResponse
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
import { pick } from 'lodash-es';

@AllowDuringImpersonation()
@Controller('market-data')
export class MarketDataController {
  public constructor(
    private readonly marketDataService: MarketDataService,
    @Inject(REQUEST) private readonly request: RequestWithUser,
    private readonly symbolProfileService: SymbolProfileService,
    private readonly symbolService: SymbolService
  ) {}

  @Get('markets')
  @HasPermission(permissions.readMarketDataOfMarkets)
  @UseGuards(AuthGuard('jwt'), HasPermissionGuard)
  public async getMarketDataOfMarkets(
    @Query('includeHistoricalData', new ParseIntPipe({ optional: true }))
    includeHistoricalData = 0
  ): Promise<MarketDataOfMarketsResponse> {
    return this.symbolService.getMarketDataOfMarkets({
      includeHistoricalData
    });
  }

  @Post(':dataSource/:symbol')
  @UseGuards(AuthGuard('jwt'))
  public async updateMarketData(
    @Body() data: UpdateBulkMarketDataDto,
    @Param('dataSource', new ParseEnumPipe(DataSource))
    dataSource: DataSource,
    @Param('symbol') symbol: string
  ): Promise<MarketDataResponse[]> {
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

    const marketData = await this.marketDataService.updateMany({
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

    return marketData.map((marketDataItem) => {
      return pick(marketDataItem, [
        'createdAt',
        'dataSource',
        'date',
        'id',
        'isCarriedForward',
        'marketPrice',
        'state',
        'symbol'
      ]);
    });
  }
}
