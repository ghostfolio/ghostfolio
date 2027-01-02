import { AllowDuringImpersonation } from '@ghostfolio/api/decorators/allow-during-impersonation.decorator';
import { HasPermission } from '@ghostfolio/api/decorators/has-permission.decorator';
import { HasPermissionGuard } from '@ghostfolio/api/guards/has-permission.guard';
import { TransformDataSourceInRequestInterceptor } from '@ghostfolio/api/interceptors/transform-data-source-in-request/transform-data-source-in-request.interceptor';
import { TransformDataSourceInResponseInterceptor } from '@ghostfolio/api/interceptors/transform-data-source-in-response/transform-data-source-in-response.interceptor';
import { ApiService } from '@ghostfolio/api/services/api/api.service';
import { SymbolProfileService } from '@ghostfolio/api/services/symbol-profile/symbol-profile.service';
import { DEFAULT_CURRENCY } from '@ghostfolio/common/config';
import {
  CreateAssetProfileSplitDto,
  MergeAssetProfileDto,
  UpdateAssetProfileDto
} from '@ghostfolio/common/dtos';
import { getCurrencyFromSymbol, isCurrency } from '@ghostfolio/common/helper';
import { AssetProfileResponse } from '@ghostfolio/common/interfaces';
import {
  AssetProfileSplitResponse,
  AssetProfilesResponse,
  EnhancedAssetProfile
} from '@ghostfolio/common/interfaces';
import { hasPermission } from '@ghostfolio/common/permissions';
import { permissions } from '@ghostfolio/common/permissions';
import type { RequestWithUser } from '@ghostfolio/common/types';

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpException,
  Inject,
  Param,
  ParseEnumPipe,
  Patch,
  Post,
  Query,
  UseGuards,
  UseInterceptors
} from '@nestjs/common';
import { REQUEST } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { DataSource } from '@prisma/client';
import { parseISO } from 'date-fns';
import { StatusCodes, getReasonPhrase } from 'http-status-codes';
import { pick } from 'lodash-es';

import { AssetProfilesService } from './asset-profiles.service';
import { GetAssetProfilesDto } from './get-asset-profiles.dto';

@AllowDuringImpersonation()
@Controller('asset-profiles')
export class AssetProfilesController {
  public constructor(
    private readonly apiService: ApiService,
    private readonly assetProfilesService: AssetProfilesService,
    @Inject(REQUEST) private readonly request: RequestWithUser,
    private readonly symbolProfileService: SymbolProfileService
  ) {}

  @Get()
  @HasPermission(permissions.accessAdminControl)
  @UseGuards(AuthGuard('jwt'), HasPermissionGuard)
  public async getAssetProfiles(
    @Query()
    {
      assetSubClasses: filterByAssetSubClasses,
      dataSource: filterByDataSource,
      presetId,
      query: filterBySearchQuery,
      skip,
      sortColumn,
      sortDirection,
      take
    }: GetAssetProfilesDto
  ): Promise<AssetProfilesResponse> {
    const filters = this.apiService.buildFiltersFromQueryParams({
      filterByAssetSubClasses,
      filterByDataSource,
      filterBySearchQuery
    });

    return this.assetProfilesService.getAssetProfiles({
      filters,
      presetId,
      skip,
      sortColumn,
      sortDirection,
      take
    });
  }

  @Get(':dataSource/:symbol')
  @UseGuards(AuthGuard('jwt'))
  @UseInterceptors(TransformDataSourceInRequestInterceptor)
  @UseInterceptors(TransformDataSourceInResponseInterceptor)
  public async getAssetProfile(
    @Param('dataSource', new ParseEnumPipe(DataSource))
    dataSource: DataSource,
    @Param('symbol') symbol: string
  ): Promise<AssetProfileResponse> {
    const [assetProfile] = await this.symbolProfileService.getSymbolProfiles([
      { dataSource, symbol }
    ]);

    if (!assetProfile && !isCurrency(getCurrencyFromSymbol(symbol))) {
      throw new HttpException(
        getReasonPhrase(StatusCodes.NOT_FOUND),
        StatusCodes.NOT_FOUND
      );
    }

    const canReadAllAssetProfiles = hasPermission(
      this.request.user.permissions,
      permissions.readMarketData
    );

    const canReadOwnAssetProfile =
      assetProfile?.userId === this.request.user.id &&
      hasPermission(
        this.request.user.permissions,
        permissions.readMarketDataOfOwnAssetProfile
      );

    if (!canReadAllAssetProfiles && !canReadOwnAssetProfile) {
      throw new HttpException(
        assetProfile?.userId
          ? getReasonPhrase(StatusCodes.NOT_FOUND)
          : getReasonPhrase(StatusCodes.FORBIDDEN),
        assetProfile?.userId ? StatusCodes.NOT_FOUND : StatusCodes.FORBIDDEN
      );
    }

    return this.assetProfilesService.getAssetProfile({
      dataSource,
      symbol
    });
  }

  @HasPermission(permissions.accessAdminControl)
  @Post(':dataSource/:symbol')
  @UseGuards(AuthGuard('jwt'), HasPermissionGuard)
  @UseInterceptors(TransformDataSourceInRequestInterceptor)
  public async createAssetProfile(
    @Param('dataSource', new ParseEnumPipe(DataSource))
    dataSource: DataSource,
    @Param('symbol') symbol: string
  ): Promise<EnhancedAssetProfile> {
    const createdAssetProfile = await this.assetProfilesService.addAssetProfile(
      {
        dataSource,
        symbol,
        currency:
          this.request.user.settings.settings.baseCurrency ?? DEFAULT_CURRENCY
      }
    );

    const [assetProfile] = await this.symbolProfileService.getSymbolProfiles([
      {
        dataSource: createdAssetProfile.dataSource,
        symbol: createdAssetProfile.symbol
      }
    ]);

    return assetProfile;
  }

  @Post(':dataSource/:symbol/splits')
  @UseGuards(AuthGuard('jwt'))
  @UseInterceptors(TransformDataSourceInRequestInterceptor)
  public async createSplit(
    @Body() data: CreateAssetProfileSplitDto,
    @Param('dataSource', new ParseEnumPipe(DataSource))
    dataSource: DataSource,
    @Param('symbol') symbol: string
  ): Promise<AssetProfileSplitResponse> {
    const { id: symbolProfileId } = await this.validateAccessToSplits({
      dataSource,
      symbol,
      permission: permissions.createAssetProfileSplit,
      permissionOfOwnAssetProfile:
        permissions.createAssetProfileSplitOfOwnAssetProfile
    });

    const assetProfileSplit = await this.assetProfilesService.createSplit({
      dataSource,
      symbol,
      symbolProfileId,
      date: parseISO(data.date),
      denominator: data.denominator,
      numerator: data.numerator
    });

    return pick(assetProfileSplit, [
      'createdAt',
      'date',
      'denominator',
      'id',
      'numerator',
      'symbolProfileId',
      'updatedAt'
    ]);
  }

  @Delete(':dataSource/:symbol')
  @HasPermission(permissions.accessAdminControl)
  @UseGuards(AuthGuard('jwt'), HasPermissionGuard)
  public async deleteAssetProfile(
    @Param('dataSource', new ParseEnumPipe(DataSource))
    dataSource: DataSource,
    @Param('symbol') symbol: string
  ): Promise<void> {
    return this.assetProfilesService.deleteProfileData({ dataSource, symbol });
  }

  @Delete(':dataSource/:symbol/splits/:id')
  @UseGuards(AuthGuard('jwt'))
  @UseInterceptors(TransformDataSourceInRequestInterceptor)
  public async deleteSplit(
    @Param('dataSource', new ParseEnumPipe(DataSource))
    dataSource: DataSource,
    @Param('id') id: string,
    @Param('symbol') symbol: string
  ): Promise<void> {
    const { id: symbolProfileId } = await this.validateAccessToSplits({
      dataSource,
      symbol,
      permission: permissions.deleteAssetProfileSplit,
      permissionOfOwnAssetProfile:
        permissions.deleteAssetProfileSplitOfOwnAssetProfile
    });

    return this.assetProfilesService.deleteSplit({
      dataSource,
      id,
      symbol,
      symbolProfileId
    });
  }

  @HasPermission(permissions.accessAdminControl)
  @Post(':dataSource/:symbol/merge')
  @UseGuards(AuthGuard('jwt'), HasPermissionGuard)
  @UseInterceptors(TransformDataSourceInRequestInterceptor)
  public async mergeAssetProfile(
    @Body() targetAssetProfile: MergeAssetProfileDto,
    @Param('dataSource', new ParseEnumPipe(DataSource))
    dataSource: DataSource,
    @Param('symbol') symbol: string
  ): Promise<EnhancedAssetProfile> {
    return this.assetProfilesService.mergeAssetProfile(
      { dataSource, symbol },
      targetAssetProfile
    );
  }

  @HasPermission(permissions.accessAdminControl)
  @Patch(':dataSource/:symbol')
  @UseGuards(AuthGuard('jwt'), HasPermissionGuard)
  public async updateAssetProfile(
    @Body() assetProfileData: UpdateAssetProfileDto,
    @Param('dataSource', new ParseEnumPipe(DataSource))
    dataSource: DataSource,
    @Param('symbol') symbol: string
  ): Promise<EnhancedAssetProfile> {
    return this.assetProfilesService.updateAssetProfile(
      { dataSource, symbol },
      assetProfileData
    );
  }

  private async validateAccessToSplits({
    dataSource,
    permission,
    permissionOfOwnAssetProfile,
    symbol
  }: {
    dataSource: DataSource;
    permission: string;
    permissionOfOwnAssetProfile: string;
    symbol: string;
  }) {
    const [assetProfile] = await this.symbolProfileService.getSymbolProfiles([
      { dataSource, symbol }
    ]);

    if (!assetProfile) {
      throw new HttpException(
        getReasonPhrase(StatusCodes.NOT_FOUND),
        StatusCodes.NOT_FOUND
      );
    }

    const canAccessAllAssetProfiles = hasPermission(
      this.request.user.permissions,
      permission
    );

    const canAccessOwnAssetProfile =
      assetProfile.userId === this.request.user.id &&
      hasPermission(this.request.user.permissions, permissionOfOwnAssetProfile);

    if (!canAccessAllAssetProfiles && !canAccessOwnAssetProfile) {
      throw new HttpException(
        assetProfile.userId
          ? getReasonPhrase(StatusCodes.NOT_FOUND)
          : getReasonPhrase(StatusCodes.FORBIDDEN),
        assetProfile.userId ? StatusCodes.NOT_FOUND : StatusCodes.FORBIDDEN
      );
    }

    return assetProfile;
  }
}
