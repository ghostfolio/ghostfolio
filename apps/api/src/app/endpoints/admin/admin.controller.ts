import { AllowDuringImpersonation } from '@ghostfolio/api/decorators/allow-during-impersonation.decorator';
import { HasPermission } from '@ghostfolio/api/decorators/has-permission.decorator';
import { HasPermissionGuard } from '@ghostfolio/api/guards/has-permission.guard';
import { ManualService } from '@ghostfolio/api/services/data-provider/manual/manual.service';
import { DemoService } from '@ghostfolio/api/services/demo/demo.service';
import { DataGatheringService } from '@ghostfolio/api/services/queues/data-gathering/data-gathering.service';
import { getIntervalFromDateRange } from '@ghostfolio/common/calculation-helper';
import {
  DATA_GATHERING_QUEUE_PRIORITY_HIGH,
  DATA_GATHERING_QUEUE_PRIORITY_MEDIUM,
  GATHER_ASSET_PROFILE_PROCESS_JOB_NAME,
  GATHER_ASSET_PROFILE_PROCESS_JOB_OPTIONS
} from '@ghostfolio/common/config';
import { TestMarketDataDto, UpdatePropertyDto } from '@ghostfolio/common/dtos';
import { getAssetProfileIdentifier } from '@ghostfolio/common/helper';
import {
  AdminResponse,
  GatherSymbolForDateResponse,
  SyncDemoUserAccountResponse,
  TestMarketDataResponse,
  UpdatePropertyResponse
} from '@ghostfolio/common/interfaces';
import { permissions } from '@ghostfolio/common/permissions';
import type { PropertyKey } from '@ghostfolio/common/types';

import { utc } from '@date-fns/utc';
import {
  Body,
  Controller,
  Get,
  HttpException,
  Logger,
  Param,
  ParseEnumPipe,
  Post,
  Put,
  Query,
  UseGuards
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { DataSource } from '@prisma/client';
import { isDate, parseISO } from 'date-fns';
import { StatusCodes, getReasonPhrase } from 'http-status-codes';
import { pick } from 'lodash-es';

import { AdminService } from './admin.service';
import { GatherSymbolDto } from './gather-symbol.dto';
import { PropertyKeyPipe } from './pipes/property-key.pipe';

@AllowDuringImpersonation()
@Controller('admin')
export class AdminController {
  private readonly logger = new Logger(AdminController.name);

  public constructor(
    private readonly adminService: AdminService,
    private readonly dataGatheringService: DataGatheringService,
    private readonly demoService: DemoService,
    private readonly manualService: ManualService
  ) {}

  @Get()
  @HasPermission(permissions.accessAdminControl)
  @UseGuards(AuthGuard('jwt'), HasPermissionGuard)
  public async getAdminData(): Promise<AdminResponse> {
    return this.adminService.get();
  }

  @Get('demo-user/sync')
  @HasPermission(permissions.syncDemoUserAccount)
  @UseGuards(AuthGuard('jwt'), HasPermissionGuard)
  public async syncDemoUserAccount(): Promise<SyncDemoUserAccountResponse> {
    const { count } = await this.demoService.syncDemoUserAccount();

    return { count };
  }

  @HasPermission(permissions.accessAdminControl)
  @Post('gather')
  @UseGuards(AuthGuard('jwt'), HasPermissionGuard)
  public async gatherRecentMarketData(): Promise<void> {
    this.dataGatheringService.gatherRecentMarketData();
  }

  @HasPermission(permissions.accessAdminControl)
  @Post('gather/max')
  @UseGuards(AuthGuard('jwt'), HasPermissionGuard)
  public async gatherMax(): Promise<void> {
    const assetProfileIdentifiers =
      await this.dataGatheringService.getActiveAssetProfileIdentifiers();

    await this.dataGatheringService.addJobsToQueue(
      assetProfileIdentifiers.map(({ dataSource, symbol }) => {
        return {
          data: {
            dataSource,
            symbol
          },
          name: GATHER_ASSET_PROFILE_PROCESS_JOB_NAME,
          opts: {
            ...GATHER_ASSET_PROFILE_PROCESS_JOB_OPTIONS,
            jobId: getAssetProfileIdentifier({ dataSource, symbol }),
            priority: DATA_GATHERING_QUEUE_PRIORITY_MEDIUM
          }
        };
      })
    );

    this.dataGatheringService.gatherMax();
  }

  @HasPermission(permissions.accessAdminControl)
  @Post('gather/profile-data')
  @UseGuards(AuthGuard('jwt'), HasPermissionGuard)
  public async gatherProfileData(): Promise<void> {
    const assetProfileIdentifiers =
      await this.dataGatheringService.getActiveAssetProfileIdentifiers();

    await this.dataGatheringService.addJobsToQueue(
      assetProfileIdentifiers.map(({ dataSource, symbol }) => {
        return {
          data: {
            dataSource,
            symbol
          },
          name: GATHER_ASSET_PROFILE_PROCESS_JOB_NAME,
          opts: {
            ...GATHER_ASSET_PROFILE_PROCESS_JOB_OPTIONS,
            jobId: getAssetProfileIdentifier({ dataSource, symbol }),
            priority: DATA_GATHERING_QUEUE_PRIORITY_MEDIUM
          }
        };
      })
    );
  }

  @HasPermission(permissions.accessAdminControl)
  @Post('gather/profile-data/:dataSource/:symbol')
  @UseGuards(AuthGuard('jwt'), HasPermissionGuard)
  public async gatherProfileDataForSymbol(
    @Param('dataSource', new ParseEnumPipe(DataSource))
    dataSource: DataSource,
    @Param('symbol') symbol: string
  ): Promise<void> {
    await this.dataGatheringService.removeAssetProfileJobFromQueue({
      dataSource,
      symbol
    });

    await this.dataGatheringService.addJobToQueue({
      data: {
        dataSource,
        symbol
      },
      name: GATHER_ASSET_PROFILE_PROCESS_JOB_NAME,
      opts: {
        ...GATHER_ASSET_PROFILE_PROCESS_JOB_OPTIONS,
        jobId: getAssetProfileIdentifier({ dataSource, symbol }),
        priority: DATA_GATHERING_QUEUE_PRIORITY_HIGH
      }
    });
  }

  @Post('gather/:dataSource/:symbol')
  @UseGuards(AuthGuard('jwt'), HasPermissionGuard)
  @HasPermission(permissions.accessAdminControl)
  public async gatherSymbol(
    @Param('dataSource', new ParseEnumPipe(DataSource))
    dataSource: DataSource,
    @Param('symbol') symbol: string,
    @Query() { range }: GatherSymbolDto
  ): Promise<void> {
    let date: Date | undefined;

    if (range) {
      const { startDate } = getIntervalFromDateRange({ dateRange: range });
      date = startDate;
    }

    this.dataGatheringService.gatherSymbol({
      dataSource,
      date,
      symbol
    });

    return;
  }

  @HasPermission(permissions.accessAdminControl)
  @Post('gather/:dataSource/:symbol/:dateString')
  @UseGuards(AuthGuard('jwt'), HasPermissionGuard)
  public async gatherSymbolForDate(
    @Param('dataSource', new ParseEnumPipe(DataSource))
    dataSource: DataSource,
    @Param('dateString') dateString: string,
    @Param('symbol') symbol: string
  ): Promise<GatherSymbolForDateResponse> {
    const date = parseISO(dateString, { in: utc });

    if (!isDate(date)) {
      throw new HttpException(
        getReasonPhrase(StatusCodes.BAD_REQUEST),
        StatusCodes.BAD_REQUEST
      );
    }

    const marketData = await this.dataGatheringService.gatherSymbolForDate({
      dataSource,
      date,
      symbol
    });

    if (!marketData) {
      throw new HttpException(
        getReasonPhrase(StatusCodes.NOT_FOUND),
        StatusCodes.NOT_FOUND
      );
    }

    return pick(marketData, [
      'createdAt',
      'dataSource',
      'date',
      'id',
      'isCarriedForward',
      'marketPrice',
      'state',
      'symbol'
    ]);
  }

  @HasPermission(permissions.accessAdminControl)
  @Post('market-data/:dataSource/:symbol/test')
  @UseGuards(AuthGuard('jwt'), HasPermissionGuard)
  public async testMarketData(
    @Body() data: TestMarketDataDto,
    @Param('dataSource', new ParseEnumPipe(DataSource))
    dataSource: DataSource,
    @Param('symbol') symbol: string
  ): Promise<TestMarketDataResponse> {
    try {
      const price = await this.manualService.test({
        symbol,
        scraperConfiguration: data.scraperConfiguration
      });

      if (price) {
        return { price };
      }

      throw new Error(
        `Could not parse the market price for ${symbol} (${dataSource})`
      );
    } catch (error) {
      this.logger.error(error);

      throw new HttpException(error.message, StatusCodes.BAD_REQUEST);
    }
  }

  @HasPermission(permissions.accessAdminControl)
  @Put('settings/:key')
  @UseGuards(AuthGuard('jwt'), HasPermissionGuard)
  public async updateProperty(
    @Param('key', PropertyKeyPipe) key: PropertyKey,
    @Body() data: UpdatePropertyDto
  ): Promise<UpdatePropertyResponse> {
    const property = await this.adminService.putSetting(key, data.value);

    return pick(property, ['key', 'value']);
  }
}
