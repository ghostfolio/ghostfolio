import { TransformDataSourceInRequestModule } from '@ghostfolio/api/interceptors/transform-data-source-in-request/transform-data-source-in-request.module';
import { TransformDataSourceInResponseModule } from '@ghostfolio/api/interceptors/transform-data-source-in-response/transform-data-source-in-response.module';
import { ImportModule as ImportServiceModule } from '@ghostfolio/api/services/import/import.module';

import { Module } from '@nestjs/common';

import { BrokerImportController } from './broker-import.controller';
import { ImportController } from './import.controller';

@Module({
  controllers: [ImportController, BrokerImportController],
  imports: [
    ImportServiceModule,
    TransformDataSourceInRequestModule,
    TransformDataSourceInResponseModule
  ]
})
export class ImportModule {}
