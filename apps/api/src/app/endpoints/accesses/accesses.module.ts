import { AccessModule } from '@ghostfolio/api/services/access/access.module';
import { ConfigurationModule } from '@ghostfolio/api/services/configuration/configuration.module';

import { Module } from '@nestjs/common';

import { AccessesController } from './accesses.controller';

@Module({
  controllers: [AccessesController],
  imports: [AccessModule, ConfigurationModule]
})
export class AccessesModule {}
