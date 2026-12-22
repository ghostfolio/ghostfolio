import { DataProviderModule } from '@ghostfolio/api/services/data-provider/data-provider.module';
import { MarketDataModule } from '@ghostfolio/api/services/market-data/market-data.module';
import { PrismaModule } from '@ghostfolio/api/services/prisma/prisma.module';
import { SymbolProfileModule } from '@ghostfolio/api/services/symbol-profile/symbol-profile.module';

import { Module } from '@nestjs/common';

import { SymbolService } from './symbol.service';

@Module({
  exports: [SymbolService],
  imports: [
    DataProviderModule,
    MarketDataModule,
    PrismaModule,
    SymbolProfileModule
  ],
  providers: [SymbolService]
})
export class SymbolModule {}
