import { TransformDataSourceInRequestModule } from '@ghostfolio/api/interceptors/transform-data-source-in-request/transform-data-source-in-request.module';
import { TransformDataSourceInResponseModule } from '@ghostfolio/api/interceptors/transform-data-source-in-response/transform-data-source-in-response.module';
import { ImpersonationModule } from '@ghostfolio/api/services/impersonation/impersonation.module';
import { WatchlistModule as WatchlistServiceModule } from '@ghostfolio/api/services/watchlist/watchlist.module';

import { Module } from '@nestjs/common';

import { WatchlistController } from './watchlist.controller';

@Module({
  controllers: [WatchlistController],
  imports: [
    ImpersonationModule,
    TransformDataSourceInRequestModule,
    TransformDataSourceInResponseModule,
    WatchlistServiceModule
  ]
})
export class WatchlistModule {}
