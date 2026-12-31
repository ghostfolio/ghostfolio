import { ConfigurationModule } from '@ghostfolio/api/services/configuration/configuration.module';
import { PortfolioSnapshotService } from '@ghostfolio/api/services/queues/portfolio-snapshot/portfolio-snapshot.service';
import {
  DEFAULT_PROCESSOR_PORTFOLIO_SNAPSHOT_COMPUTATION_TIMEOUT,
  PORTFOLIO_SNAPSHOT_COMPUTATION_QUEUE
} from '@ghostfolio/common/config';

import { BullAdapter } from '@bull-board/api/bullAdapter';
import { BullBoardModule } from '@bull-board/nestjs';
import { BullModule } from '@nestjs/bull';
import { Module } from '@nestjs/common';

@Module({
  exports: [BullModule, PortfolioSnapshotService],
  imports: [
    BullBoardModule.forFeature({
      adapter: BullAdapter,
      name: PORTFOLIO_SNAPSHOT_COMPUTATION_QUEUE,
      options: {
        displayName: 'Portfolio Snapshot Computation'
      }
    }),
    BullModule.registerQueue({
      name: PORTFOLIO_SNAPSHOT_COMPUTATION_QUEUE,
      settings: {
        lockDuration: parseInt(
          process.env.PROCESSOR_PORTFOLIO_SNAPSHOT_COMPUTATION_TIMEOUT ??
            DEFAULT_PROCESSOR_PORTFOLIO_SNAPSHOT_COMPUTATION_TIMEOUT.toString(),
          10
        )
      }
    }),
    ConfigurationModule
  ],
  providers: [PortfolioSnapshotService]
})
export class PortfolioSnapshotQueueModule {}
