import { AllowDuringImpersonation } from '@ghostfolio/api/decorators/allow-during-impersonation.decorator';
import { HasPermission } from '@ghostfolio/api/decorators/has-permission.decorator';
import { HasPermissionGuard } from '@ghostfolio/api/guards/has-permission.guard';
import { AdminJobsResponse } from '@ghostfolio/common/interfaces';
import { permissions } from '@ghostfolio/common/permissions';

import {
  Controller,
  Delete,
  Get,
  Param,
  Query,
  UseGuards
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { JobStatus } from 'bull';

import { QueueService } from './queue.service';

@AllowDuringImpersonation()
@Controller('admin/queue')
export class QueueController {
  public constructor(private readonly queueService: QueueService) {}

  @Delete('job')
  @HasPermission(permissions.accessAdminControl)
  @UseGuards(AuthGuard('jwt'), HasPermissionGuard)
  public async deleteJobs(
    @Query('status') filterByStatus?: string
  ): Promise<void> {
    const status = (filterByStatus?.split(',') as JobStatus[]) ?? undefined;
    return this.queueService.deleteJobs({ status });
  }

  @Get('job')
  @HasPermission(permissions.accessAdminControl)
  @UseGuards(AuthGuard('jwt'), HasPermissionGuard)
  public async getJobs(
    @Query('status') filterByStatus?: string
  ): Promise<AdminJobsResponse> {
    const status = (filterByStatus?.split(',') as JobStatus[]) ?? undefined;
    return this.queueService.getJobs({ status });
  }

  @Delete('job/:id')
  @HasPermission(permissions.accessAdminControl)
  @UseGuards(AuthGuard('jwt'), HasPermissionGuard)
  public async deleteJob(@Param('id') id: string): Promise<void> {
    return this.queueService.deleteJob(id);
  }

  @Get('job/:id/execute')
  @HasPermission(permissions.accessAdminControl)
  @UseGuards(AuthGuard('jwt'), HasPermissionGuard)
  public async executeJob(@Param('id') id: string): Promise<void> {
    return this.queueService.executeJob(id);
  }
}
