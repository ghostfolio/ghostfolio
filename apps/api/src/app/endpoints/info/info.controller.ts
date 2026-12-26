import { TransformDataSourceInResponseInterceptor } from '@ghostfolio/api/interceptors/transform-data-source-in-response/transform-data-source-in-response.interceptor';
import { InfoResponse } from '@ghostfolio/common/interfaces';

import { Controller, Get, Query, UseInterceptors } from '@nestjs/common';

import { InfoService } from './info.service';

@Controller('info')
export class InfoController {
  public constructor(private readonly infoService: InfoService) {}

  @Get()
  @UseInterceptors(TransformDataSourceInResponseInterceptor)
  public async getInfo(
    @Query('includeMarketSentiment') includeMarketSentiment?: string
  ): Promise<InfoResponse> {
    return this.infoService.get({
      includeMarketSentiment: includeMarketSentiment === 'true'
    });
  }
}
