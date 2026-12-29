import { ConfigurationModule } from '@ghostfolio/api/services/configuration/configuration.module';
import { PrismaModule } from '@ghostfolio/api/services/prisma/prisma.module';

import { Module } from '@nestjs/common';

import { ScratchpadController } from './scratchpad.controller';
import { ScratchpadService } from './scratchpad.service';

@Module({
  controllers: [ScratchpadController],
  exports: [ScratchpadService],
  imports: [ConfigurationModule, PrismaModule],
  providers: [ScratchpadService]
})
export class ScratchpadModule {}
