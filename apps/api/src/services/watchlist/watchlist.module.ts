import { BenchmarkModule } from '@ghostfolio/api/services/benchmark/benchmark.module';
import { DataProviderModule } from '@ghostfolio/api/services/data-provider/data-provider.module';
import { MarketDataModule } from '@ghostfolio/api/services/market-data/market-data.module';
import { PrismaModule } from '@ghostfolio/api/services/prisma/prisma.module';
import { DataGatheringQueueModule } from '@ghostfolio/api/services/queues/data-gathering/data-gathering.module';
import { SymbolProfileModule } from '@ghostfolio/api/services/symbol-profile/symbol-profile.module';

import { Module } from '@nestjs/common';

import { WatchlistService } from './watchlist.service';

@Module({
  exports: [WatchlistService],
  imports: [
    BenchmarkModule,
    DataGatheringQueueModule,
    DataProviderModule,
    MarketDataModule,
    PrismaModule,
    SymbolProfileModule
  ],
  providers: [WatchlistService]
})
export class WatchlistModule {}
