import { AllowDuringImpersonation } from '@ghostfolio/api/decorators/allow-during-impersonation.decorator';
import { HasPermission } from '@ghostfolio/api/decorators/has-permission.decorator';
import { HasPermissionGuard } from '@ghostfolio/api/guards/has-permission.guard';
import { TagService } from '@ghostfolio/api/services/tag/tag.service';
import { CreateTagDto, UpdateTagDto } from '@ghostfolio/common/dtos';
import { isSystemTag } from '@ghostfolio/common/helper';
import { TagResponse } from '@ghostfolio/common/interfaces';
import { hasPermission, permissions } from '@ghostfolio/common/permissions';
import type { RequestWithUser } from '@ghostfolio/common/types';

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpException,
  Inject,
  Param,
  Post,
  Put,
  UseGuards
} from '@nestjs/common';
import { REQUEST } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { StatusCodes, getReasonPhrase } from 'http-status-codes';
import { pick } from 'lodash-es';

@AllowDuringImpersonation()
@Controller('tags')
export class TagsController {
  public constructor(
    @Inject(REQUEST) private readonly request: RequestWithUser,
    private readonly tagService: TagService
  ) {}

  @Post()
  @UseGuards(AuthGuard('jwt'))
  public async createTag(@Body() data: CreateTagDto): Promise<TagResponse> {
    const canCreateOwnTag = hasPermission(
      this.request.user.permissions,
      permissions.createOwnTag
    );

    const canCreateTag = hasPermission(
      this.request.user.permissions,
      permissions.createTag
    );

    if (!canCreateOwnTag && !canCreateTag) {
      throw new HttpException(
        getReasonPhrase(StatusCodes.FORBIDDEN),
        StatusCodes.FORBIDDEN
      );
    }

    if (canCreateOwnTag && !canCreateTag) {
      if (data.userId !== this.request.user.id) {
        throw new HttpException(
          getReasonPhrase(StatusCodes.BAD_REQUEST),
          StatusCodes.BAD_REQUEST
        );
      }
    }

    const tag = await this.tagService.createTag(data);

    return pick(tag, ['id', 'name', 'userId']);
  }

  @Delete(':id')
  @HasPermission(permissions.deleteTag)
  @UseGuards(AuthGuard('jwt'), HasPermissionGuard)
  public async deleteTag(@Param('id') id: string): Promise<TagResponse> {
    const originalTag = await this.tagService.getTag({
      id
    });

    if (!originalTag || isSystemTag(originalTag)) {
      throw new HttpException(
        getReasonPhrase(StatusCodes.FORBIDDEN),
        StatusCodes.FORBIDDEN
      );
    }

    const tag = await this.tagService.deleteTag({ id });

    return pick(tag, ['id', 'name', 'userId']);
  }

  @Get()
  @HasPermission(permissions.readTags)
  @UseGuards(AuthGuard('jwt'), HasPermissionGuard)
  public async getTags() {
    return this.tagService.getTagsWithAccountAndActivityCount();
  }

  @HasPermission(permissions.updateTag)
  @Put(':id')
  @UseGuards(AuthGuard('jwt'), HasPermissionGuard)
  public async updateTag(
    @Param('id') id: string,
    @Body() data: UpdateTagDto
  ): Promise<TagResponse> {
    const originalTag = await this.tagService.getTag({
      id
    });

    if (!originalTag || isSystemTag(originalTag)) {
      throw new HttpException(
        getReasonPhrase(StatusCodes.FORBIDDEN),
        StatusCodes.FORBIDDEN
      );
    }

    const tag = await this.tagService.updateTag({
      data: {
        ...data
      },
      where: {
        id
      }
    });

    return pick(tag, ['id', 'name', 'userId']);
  }
}
