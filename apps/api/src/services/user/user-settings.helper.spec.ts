import { encodeDataSource } from '@ghostfolio/api/helper/data-source.helper';
import {
  DEFAULT_CURRENCY,
  DEFAULT_DATE_RANGE,
  DEFAULT_LANGUAGE_CODE
} from '@ghostfolio/common/config';
import { SubscriptionType } from '@ghostfolio/common/enums';
import { PerformanceCalculationType } from '@ghostfolio/common/types/performance-calculation-type.type';

import { mergeUserSettings } from './user-settings.helper';

describe('mergeUserSettings', () => {
  it('uses the legacy defaults for unset and falsy persisted values', () => {
    const settings = mergeUserSettings({
      current: { annualInterestRate: 0, baseCurrency: '', language: '' },
      data: { locale: 'de-DE', isExperimentalFeatures: true }
    });

    expect(settings).toMatchObject({
      annualInterestRate: 5,
      baseCurrency: DEFAULT_CURRENCY,
      dateRange: DEFAULT_DATE_RANGE,
      language: DEFAULT_LANGUAGE_CODE,
      locale: 'de-DE',
      performanceCalculationType: PerformanceCalculationType.ROAI,
      projectedTotalAmount: 0,
      safeWithdrawalRate: 0.04,
      savingsRate: 0,
      viewMode: 'DEFAULT'
    });
  });

  it('keeps explicit zero and empty values where the patch allows them', () => {
    expect(
      mergeUserSettings({
        current: { annualInterestRate: 5, locale: 'it-IT', viewMode: 'ZEN' },
        data: { annualInterestRate: 0, locale: '' }
      })
    ).toMatchObject({ annualInterestRate: 0, dateRange: 'max', locale: '' });
  });

  it('merges nested settings and decodes data sources', () => {
    const current = {
      xRayRules: {
        AssetClassClusterRiskEquity: { isActive: true, thresholdMax: 0.9 }
      }
    };
    const settings = mergeUserSettings({
      current,
      data: {
        'filters.dataSource': encodeDataSource('YAHOO'),
        xRayRules: {
          AssetClassClusterRiskEquity: { isActive: false }
        }
      }
    });

    expect(settings).toMatchObject({
      'filters.dataSource': 'YAHOO',
      xRayRules: {
        AssetClassClusterRiskEquity: { isActive: false, thresholdMax: 0.9 }
      }
    });
    expect(current).toEqual({
      xRayRules: {
        AssetClassClusterRiskEquity: { isActive: true, thresholdMax: 0.9 }
      }
    });
  });

  it('clears explicit resets and settings that require experimental features', () => {
    const settings = mergeUserSettings({
      current: {
        isExperimentalFeatures: true,
        isGhostfolioAiEnabled: true,
        performanceCalculationType: PerformanceCalculationType.ROI,
        retirementDate: '2035-01-01'
      },
      data: { isExperimentalFeatures: false, retirementDate: null }
    });

    expect(settings).not.toHaveProperty('isExperimentalFeatures');
    expect(settings).not.toHaveProperty('isGhostfolioAiEnabled');
    expect(settings).not.toHaveProperty('performanceCalculationType');
    expect(settings).not.toHaveProperty('retirementDate');
  });

  it('preserves the ordering of the Basic projection and request patch', () => {
    expect(
      mergeUserSettings({
        current: {
          benchmark: 'old',
          holdingsViewMode: 'CHART',
          isExperimentalFeatures: true,
          isGhostfolioAiEnabled: true
        },
        data: { benchmark: 'new' },
        subscriptionType: SubscriptionType.Basic
      })
    ).toMatchObject({
      benchmark: 'new',
      holdingsViewMode: undefined,
      isGhostfolioAiEnabled: undefined
    });
  });
});
