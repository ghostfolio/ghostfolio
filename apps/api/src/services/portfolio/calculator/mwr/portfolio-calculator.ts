import { PortfolioCalculator } from '@ghostfolio/api/services/portfolio/calculator/portfolio-calculator';
import { HoldingPerformance } from '@ghostfolio/api/services/portfolio/interfaces/holding-performance.interface';
import { PerformancePercentages } from '@ghostfolio/api/services/portfolio/types/performance-percentages.type';
import { AssetProfileIdentifier } from '@ghostfolio/common/interfaces';
import { PortfolioSnapshot } from '@ghostfolio/common/models';
import { PerformanceCalculationType } from '@ghostfolio/common/types/performance-calculation-type.type';

export class MwrPortfolioCalculator extends PortfolioCalculator {
  protected calculateOverallPerformance(): PortfolioSnapshot {
    throw new Error('Method not implemented.');
  }

  protected calculatePerformancePercentages(): {
    [date: string]: PerformancePercentages;
  } {
    throw new Error('Method not implemented.');
  }

  protected calculatePerformancePercentagesForDateRange(): {
    [date: string]: PerformancePercentages;
  } {
    throw new Error('Method not implemented.');
  }

  protected getHoldingPerformance({}: {
    chartDates: string[];
    end: Date;
    exchangeRates: { [dateString: string]: number };
    marketSymbolMap: {
      [date: string]: { [assetProfileIdentifier: string]: Big };
    };
    start: Date;
  } & AssetProfileIdentifier): HoldingPerformance {
    throw new Error('Method not implemented.');
  }

  protected getPerformanceCalculationType() {
    return PerformanceCalculationType.MWR;
  }
}
