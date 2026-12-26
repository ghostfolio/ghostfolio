import { decodeDataSource } from '@ghostfolio/api/helper/data-source.helper';
import { getXRayRulesSettings } from '@ghostfolio/api/models/rules/rule-settings';
import {
  DEFAULT_CURRENCY,
  DEFAULT_DATE_RANGE,
  DEFAULT_LANGUAGE_CODE
} from '@ghostfolio/common/config';
import { UpdateUserSettingDto } from '@ghostfolio/common/dtos';
import { SubscriptionType } from '@ghostfolio/common/enums';
import { UserSettings } from '@ghostfolio/common/interfaces';
import { PerformanceCalculationType } from '@ghostfolio/common/types/performance-calculation-type.type';

import { merge } from 'lodash-es';

// Existing persisted zero and empty values use the same fallback as reads.
function defaultIfFalsy<T>(value: T | undefined, fallback: T): T {
  if (value) {
    return value;
  }
  return fallback;
}

export function applyUserSettingsDefaults(settings: UserSettings): void {
  settings.annualInterestRate = defaultIfFalsy(settings.annualInterestRate, 5);
  settings.baseCurrency = defaultIfFalsy(
    settings.baseCurrency,
    DEFAULT_CURRENCY
  );
  settings.dateRange =
    settings.viewMode === 'ZEN'
      ? 'max'
      : (settings.dateRange ?? DEFAULT_DATE_RANGE);
  settings.performanceCalculationType = defaultIfFalsy(
    settings.performanceCalculationType,
    PerformanceCalculationType.ROAI
  );
  settings.projectedTotalAmount = defaultIfFalsy(
    settings.projectedTotalAmount,
    0
  );
  settings.safeWithdrawalRate = defaultIfFalsy(
    settings.safeWithdrawalRate,
    0.04
  );
  settings.savingsRate = defaultIfFalsy(settings.savingsRate, 0);
  settings.viewMode = defaultIfFalsy(settings.viewMode, 'DEFAULT');
  settings.xRayRules = getXRayRulesSettings(settings);
}

export function applyBasicUserSettingsRestrictions(
  settings: UserSettings
): void {
  settings.benchmark = undefined;
  settings.holdingsViewMode = undefined;
  settings.isGhostfolioAiEnabled = undefined;
}

export function mergeUserSettings({
  current,
  data,
  subscriptionType
}: {
  current: UserSettings;
  data: UpdateUserSettingDto;
  subscriptionType?: SubscriptionType;
}): UserSettings {
  const settings = merge({}, current);
  applyUserSettingsDefaults(settings);
  // Mirror the language default applied after UserService.user() by JwtStrategy.
  if (!settings.language?.length) {
    settings.language = DEFAULT_LANGUAGE_CODE;
  }
  if (subscriptionType === SubscriptionType.Basic) {
    applyBasicUserSettingsRestrictions(settings);
  }

  merge(settings, data);
  if (settings['filters.dataSource']) {
    settings['filters.dataSource'] = decodeDataSource(
      settings['filters.dataSource']
    );
  }

  for (const key in settings) {
    if (settings[key] === false || settings[key] === null) {
      delete settings[key];
    }
  }

  if (!settings.isExperimentalFeatures) {
    delete settings.isGhostfolioAiEnabled;
    delete settings.performanceCalculationType;
  }

  return settings;
}
