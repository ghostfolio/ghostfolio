import { WatchlistModule } from '@ghostfolio/api/app/endpoints/watchlist/watchlist.module';
import { ActivitiesModule } from '@ghostfolio/api/services/activities/activities.module';
import { ConfigurationModule } from '@ghostfolio/api/services/configuration/configuration.module';
import { I18nModule } from '@ghostfolio/api/services/i18n/i18n.module';
import { PortfolioModule } from '@ghostfolio/api/services/portfolio/portfolio.module';

import { Module } from '@nestjs/common';

import { PortfolioTableService } from './portfolio-table.service';

@Module({
  exports: [PortfolioTableService],
  imports: [
    ActivitiesModule,
    ConfigurationModule,
    I18nModule,
    PortfolioModule,
    WatchlistModule
  ],
  providers: [PortfolioTableService]
})
export class PortfolioTableModule {}
