import { ConfigurationModule } from '@ghostfolio/api/services/configuration/configuration.module';
import { RedisCacheModule } from '@ghostfolio/api/services/redis-cache/redis-cache.module';

import { Module } from '@nestjs/common';

import { MarketSentimentService } from './market-sentiment.service';

@Module({
  exports: [MarketSentimentService],
  imports: [ConfigurationModule, RedisCacheModule],
  providers: [MarketSentimentService]
})
export class MarketSentimentModule {}
