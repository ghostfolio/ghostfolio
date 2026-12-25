import { parseRequiredDate } from '@ghostfolio/api/helper/date.test-utils';
import { ActivitiesService } from '@ghostfolio/api/services/activities/activities.service';
import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { DataProviderService } from '@ghostfolio/api/services/data-provider/data-provider.service';
import { ExchangeRateDataService } from '@ghostfolio/api/services/exchange-rate-data/exchange-rate-data.service';
import { MarketDataService } from '@ghostfolio/api/services/market-data/market-data.service';
import { PortfolioCalculator } from '@ghostfolio/api/services/portfolio/calculator/portfolio-calculator';
import { PortfolioCalculatorFactory } from '@ghostfolio/api/services/portfolio/calculator/portfolio-calculator.factory';
import { CurrentRateService } from '@ghostfolio/api/services/portfolio/current-rate.service';
import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import { PropertyService } from '@ghostfolio/api/services/property/property.service';
import { PortfolioSnapshotService } from '@ghostfolio/api/services/queues/portfolio-snapshot/portfolio-snapshot.service';
import { RedisCacheService } from '@ghostfolio/api/services/redis-cache/redis-cache.service';
import { getIntervalFromDateRange } from '@ghostfolio/common/calculation-helper';
import {
  Activity,
  ExportResponse,
  HistoricalDataItem
} from '@ghostfolio/common/interfaces';
import { DateRange } from '@ghostfolio/common/types';

import { Cache } from '@nestjs/cache-manager';
import { AssetClass, AssetSubClass } from '@prisma/client';
import { Queue } from 'bull';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const activityDummyData = {
  accountId: null,
  accountUserId: null,
  comment: null,
  createdAt: new Date(),
  currency: null,
  fee: undefined as unknown as number,
  id: '',
  symbolProfileId: '',
  unitPrice: undefined as unknown as number,
  updatedAt: new Date(),
  userId: '',
  value: undefined as unknown as number,
  valueInBaseCurrency: undefined as unknown as number
};

export const assetProfileDummyData = {
  activitiesCount: 0,
  assetClass: undefined as unknown as AssetClass,
  assetSubClass: undefined as unknown as AssetSubClass,
  countries: [],
  createdAt: new Date(),
  holdings: [],
  id: '',
  isActive: true,
  sectors: [],
  updatedAt: new Date()
};

export const userDummyData = {
  id: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx'
};

export function createPortfolioCalculatorFactory({
  configurationService = new ConfigurationService(),
  currentRateService = new CurrentRateService(
    {} as ActivitiesService,
    {} as DataProviderService,
    {} as MarketDataService
  ),
  exchangeRateDataService = new ExchangeRateDataService(
    {} as DataProviderService,
    {} as MarketDataService,
    {} as PrismaService,
    {} as PropertyService
  ),
  portfolioSnapshotService = new PortfolioSnapshotService(
    {} as ConfigurationService,
    {} as Queue
  ),
  redisCacheService = new RedisCacheService(
    {} as Cache,
    {} as ConfigurationService
  )
}: {
  configurationService?: ConfigurationService;
  currentRateService?: CurrentRateService;
  exchangeRateDataService?: ExchangeRateDataService;
  portfolioSnapshotService?: PortfolioSnapshotService;
  redisCacheService?: RedisCacheService;
} = {}): PortfolioCalculatorFactory {
  return new PortfolioCalculatorFactory(
    configurationService,
    currentRateService,
    exchangeRateDataService,
    portfolioSnapshotService,
    redisCacheService
  );
}

/**
 * Returns the last chart item of getPerformance() for each date range
 */
export async function getPerformanceByDateRange({
  dateRanges,
  portfolioCalculator
}: {
  dateRanges: DateRange[];
  portfolioCalculator: PortfolioCalculator;
}): Promise<{ [dateRange: string]: HistoricalDataItem }> {
  const performanceByDateRange: { [dateRange: string]: HistoricalDataItem } =
    {};

  for (const dateRange of dateRanges) {
    const { endDate, startDate } = getIntervalFromDateRange({ dateRange });

    const { chart } = await portfolioCalculator.getPerformance({
      end: endDate,
      start: startDate
    });

    const lastChartItem = chart.at(-1);

    if (lastChartItem) {
      performanceByDateRange[dateRange] = lastChartItem;
    }
  }

  return performanceByDateRange;
}

/**
 * Loads the activities of an export file in test/import/ok for the portfolio
 * calculator. The user currency of the file is the base currency of the test.
 *
 * The activity currency must be the asset profile currency. The helper does
 * not convert the fee to the base currency and does not load the tags.
 */
export function loadActivitiesFromExportFile(fileName: string): {
  activities: Activity[];
  userCurrency: string;
} {
  const exportResponse = loadExportFile(
    join(__dirname, '../../../../../../test/import/ok', fileName)
  );

  const activities: Activity[] = exportResponse.activities.map((activity) => {
    return {
      ...activityDummyData,
      ...activity,
      assetProfile: {
        ...assetProfileDummyData,
        currency: activity.currency ?? undefined,
        dataSource: activity.dataSource,
        name: activity.symbol,
        symbol: activity.symbol
      },
      date: parseRequiredDate(activity.date),
      feeInAssetProfileCurrency: activity.fee,
      feeInBaseCurrency: activity.fee,
      tags: [],
      unitPriceInAssetProfileCurrency: activity.unitPrice
    };
  });

  return {
    activities,
    userCurrency: exportResponse.user.settings.currency ?? ''
  };
}

export function loadExportFile(filePath: string): ExportResponse {
  return JSON.parse(readFileSync(filePath, 'utf8'));
}
