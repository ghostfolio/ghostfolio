import { ConfigurationModule } from '@ghostfolio/api/services/configuration/configuration.module';
import { SubscriptionModule as SubscriptionServiceModule } from '@ghostfolio/api/services/subscription/subscription.module';

import { Module } from '@nestjs/common';

import { SubscriptionController } from './subscription.controller';

@Module({
  controllers: [SubscriptionController],
  imports: [ConfigurationModule, SubscriptionServiceModule]
})
export class SubscriptionModule {}
