import { ExchangeRateDataService } from '@ghostfolio/api/services/exchange-rate-data/exchange-rate-data.service';

import { Controller, OnApplicationBootstrap } from '@nestjs/common';

@Controller()
export class AppController implements OnApplicationBootstrap {
  public constructor(
    private readonly exchangeRateDataService: ExchangeRateDataService
  ) {}

  public onApplicationBootstrap() {
    // Load the exchange rates after the initialization of the data providers,
    // but do not wait for them to not delay the start of the application
    this.initialize();
  }

  private async initialize() {
    try {
      await this.exchangeRateDataService.initialize();
    } catch {}
  }
}
