import { HasPermission } from '@ghostfolio/api/decorators/has-permission.decorator';
import { HasPermissionGuard } from '@ghostfolio/api/guards/has-permission.guard';
import { BrokerImportDto } from '@ghostfolio/api/services/import/broker/broker-import.dto';
import { BrokerImportService } from '@ghostfolio/api/services/import/broker/broker-import.service';
import { ImportService } from '@ghostfolio/api/services/import/import.service';
import { permissions } from '@ghostfolio/common/permissions';
import type { RequestWithUser } from '@ghostfolio/common/types';

import {
  Body,
  Controller,
  ForbiddenException,
  Inject,
  Post,
  UseGuards
} from '@nestjs/common';
import { REQUEST } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';

@Controller('import/broker')
@UseGuards(AuthGuard('jwt'), HasPermissionGuard)
export class BrokerImportController {
  constructor(
    private readonly broker: BrokerImportService,
    private readonly imports: ImportService,
    @Inject(REQUEST) private readonly request: RequestWithUser
  ) {}
  @Post('preview')
  @HasPermission(permissions.createActivity)
  preview(@Body() input: BrokerImportDto) {
    return this.run(input, true);
  }
  @Post()
  @HasPermission(permissions.createActivity)
  import(@Body() input: BrokerImportDto) {
    return this.run(input, false);
  }
  private run(input: BrokerImportDto, preview: boolean) {
    if (
      this.request.impersonation?.isActive ||
      this.request.user.settings?.settings?.isRestrictedView
    )
      throw new ForbiddenException();
    return this.broker.run(
      input,
      this.request.user,
      preview,
      this.imports.getMaxActivitiesToImport({ user: this.request.user })
    );
  }
}
