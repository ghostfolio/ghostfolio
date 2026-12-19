import { AllowDuringImpersonation } from '@ghostfolio/api/decorators/allow-during-impersonation.decorator';
import { HasPermission } from '@ghostfolio/api/decorators/has-permission.decorator';
import { HasPermissionGuard } from '@ghostfolio/api/guards/has-permission.guard';
import { UpdateScratchpadDto } from '@ghostfolio/common/dtos';
import { ScratchpadResponse } from '@ghostfolio/common/interfaces';
import { permissions } from '@ghostfolio/common/permissions';
import type { RequestWithUser } from '@ghostfolio/common/types';

import { Body, Controller, Get, Inject, Put, UseGuards } from '@nestjs/common';
import { REQUEST } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';

import { ScratchpadService } from './scratchpad.service';

@AllowDuringImpersonation()
@Controller('scratchpad')
export class ScratchpadController {
  public constructor(
    @Inject(REQUEST) private readonly request: RequestWithUser,
    private readonly scratchpadService: ScratchpadService
  ) {}

  @Get()
  @HasPermission(permissions.readScratchpad)
  @UseGuards(AuthGuard('jwt'), HasPermissionGuard)
  public async getScratchpad(): Promise<ScratchpadResponse> {
    return this.scratchpadService.getScratchpad({
      userId: this.request.user.id
    });
  }

  @HasPermission(permissions.updateScratchpad)
  @Put()
  @UseGuards(AuthGuard('jwt'), HasPermissionGuard)
  public async updateScratchpad(
    @Body() { content }: UpdateScratchpadDto
  ): Promise<void> {
    return this.scratchpadService.updateScratchpad({
      content,
      userId: this.request.user.id
    });
  }
}
