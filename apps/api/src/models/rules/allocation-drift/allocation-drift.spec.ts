import { RulesService } from '@ghostfolio/api/app/portfolio/rules.service';

import { AllocationDriftRule } from './allocation-drift';
import { AllocationWeights } from './evaluate-allocation-drift';

describe('AllocationDriftRule in the X-Ray engine', () => {
  const service = new RulesService();

  function createRule(allocations: AllocationWeights[]) {
    return new AllocationDriftRule({
      allocations,
      exchangeRateDataService: undefined,
      i18nService: { getTranslation: ({ id }) => id },
      languageCode: 'en'
    });
  }

  const rule = createRule([
    { actualWeight: 0.7, targetWeight: 0.6 },
    { actualWeight: 0.3, targetWeight: 0.4 }
  ]);

  it('fails at the default five-point threshold and exposes the slider', async () => {
    expect(await service.evaluate([rule], {})).toEqual([
      {
        configuration: {
          threshold: { max: 0.2, min: 0, step: 0.01, unit: '%' },
          thresholdMax: true
        },
        evaluation: 'rule.allocationDrift.false',
        isActive: true,
        key: 'AllocationDriftRule',
        name: 'rule.allocationDrift',
        value: false
      }
    ]);
  });

  it('passes at a configured ten-point threshold', async () => {
    const [result] = await service.evaluate([rule], {
      xRayRules: { AllocationDriftRule: { isActive: true, thresholdMax: 0.1 } }
    });
    expect(result.value).toBe(true);
    expect(result.evaluation).toBe('rule.allocationDrift.true');
  });

  it('omits an active rule without a comparable target', async () => {
    expect(
      await service.evaluate([createRule([{ actualWeight: 1 }])], {})
    ).toEqual([]);
  });
});
