import { AccountBalanceModule } from '@ghostfolio/api/services/account-balance/account-balance.module';
import { ActivitiesModule } from '@ghostfolio/api/services/activities/activities.module';
import { ConfigurationModule } from '@ghostfolio/api/services/configuration/configuration.module';
import { PortfolioModule } from '@ghostfolio/api/services/portfolio/portfolio.module';
import { RedisCacheModule } from '@ghostfolio/api/services/redis-cache/redis-cache.module';

import { Module } from '@nestjs/common';

import { PortfolioSnapshotProcessor } from './portfolio-snapshot.processor';

/**
 * Separate from PortfolioSnapshotQueueModule, because PortfolioModule imports
 * that module and the processor needs PortfolioModule
 */
@Module({
  imports: [
    AccountBalanceModule,
    ActivitiesModule,
    ConfigurationModule,
    PortfolioModule,
    RedisCacheModule
  ],
  providers: [PortfolioSnapshotProcessor]
})
export class PortfolioSnapshotProcessorModule {}
