import { PortfolioCalculator } from '@ghostfolio/api/app/portfolio/calculator/portfolio-calculator';
import { getIntervalFromDateRange } from '@ghostfolio/common/calculation-helper';
import { parseDate } from '@ghostfolio/common/helper';
import {
  Activity,
  ExportResponse,
  HistoricalDataItem
} from '@ghostfolio/common/interfaces';
import { DateRange } from '@ghostfolio/common/types';

import { AssetClass, AssetSubClass } from '@prisma/client';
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
    const date = parseDate(activity.date);

    if (!date) {
      throw new Error(`Invalid date "${activity.date}" in ${fileName}`);
    }

    return {
      ...activityDummyData,
      ...activity,
      date,
      assetProfile: {
        ...assetProfileDummyData,
        currency: activity.currency ?? undefined,
        dataSource: activity.dataSource,
        name: activity.symbol,
        symbol: activity.symbol
      },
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
