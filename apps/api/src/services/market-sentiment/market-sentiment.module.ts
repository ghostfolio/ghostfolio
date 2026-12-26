import { ConfigurationModule } from '@ghostfolio/api/services/configuration/configuration.module';
import { FetchModule } from '@ghostfolio/api/services/fetch/fetch.module';
import { RedisCacheModule } from '@ghostfolio/api/services/redis-cache/redis-cache.module';

import { Module } from '@nestjs/common';

import { CnnMarketSentimentService } from './cnn-market-sentiment.service';

@Module({
  exports: [CnnMarketSentimentService],
  imports: [ConfigurationModule, FetchModule, RedisCacheModule],
  providers: [CnnMarketSentimentService]
})
export class MarketSentimentModule {}
