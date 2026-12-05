import { Rule } from '@ghostfolio/api/models/rule';
import type { ExchangeRateDataService } from '@ghostfolio/api/services/exchange-rate-data/exchange-rate-data.service';
import type { I18nService } from '@ghostfolio/api/services/i18n/i18n.service';
import type { RuleSettings } from '@ghostfolio/common/interfaces';

import {
  AllocationWeights,
  evaluateAllocationDrift
} from './evaluate-allocation-drift';

interface Settings extends RuleSettings {
  thresholdMax: number;
}

export class AllocationDriftRule extends Rule<Settings> {
  public constructor(
    private readonly options: {
      allocations: readonly AllocationWeights[];
      exchangeRateDataService: ExchangeRateDataService;
      i18nService: Pick<I18nService, 'getTranslation'>;
      languageCode: string;
    }
  ) {
    super({ ...options, key: 'AllocationDriftRule' });
  }

  public evaluate({ thresholdMax }: Settings) {
    const value = evaluateAllocationDrift(
      this.options.allocations,
      thresholdMax
    );

    if (value === undefined) {
      return undefined;
    }

    return {
      evaluation: this.options.i18nService.getTranslation({
        id: value ? 'rule.allocationDrift.true' : 'rule.allocationDrift.false',
        languageCode: this.getLanguageCode()
      }),
      value
    };
  }

  public getConfiguration() {
    return {
      threshold: { max: 0.2, min: 0, step: 0.01, unit: '%' },
      thresholdMax: true
    };
  }

  public getName() {
    return this.options.i18nService.getTranslation({
      id: 'rule.allocationDrift',
      languageCode: this.getLanguageCode()
    });
  }
}
