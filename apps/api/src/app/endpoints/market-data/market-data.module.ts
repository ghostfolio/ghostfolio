import { ConfigurationModule } from '@ghostfolio/api/services/configuration/configuration.module';
import { MarketDataModule as MarketDataServiceModule } from '@ghostfolio/api/services/market-data/market-data.module';
import { MarketSentimentModule } from '@ghostfolio/api/services/market-sentiment/market-sentiment.module';
import { SymbolProfileModule } from '@ghostfolio/api/services/symbol-profile/symbol-profile.module';
import { SymbolModule } from '@ghostfolio/api/services/symbol/symbol.module';

import { Module } from '@nestjs/common';

import { MarketDataController } from './market-data.controller';

@Module({
  controllers: [MarketDataController],
  imports: [
    ConfigurationModule,
    MarketDataServiceModule,
    MarketSentimentModule,
    SymbolModule,
    SymbolProfileModule
  ]
})
export class MarketDataModule {}
