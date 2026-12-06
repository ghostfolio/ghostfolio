import { evaluateAllocationDrift } from './evaluate-allocation-drift';

describe('Allocation drift', () => {
  it.each([
    [0.52, undefined, true],
    [0.6, 0.05, false],
    [0.4, 0.05, false],
    [0.55, 0.05, true],
    [0.45, 0.05, true],
    [0.56, 0.05, false],
    [0.56, 0.1, true],
    [0.5, 0, true],
    [0.5000000000000001, 0, false]
  ])(
    'evaluates actual weight %s at threshold %s as %s',
    (actualWeight, thresholdMax, expected) => {
      expect(
        evaluateAllocationDrift(
          [{ actualWeight, targetWeight: 0.5 }],
          thresholdMax
        )
      ).toBe(expected);
    }
  );

  it('fails if any comparable holding exceeds the threshold', () => {
    expect(
      evaluateAllocationDrift([
        { actualWeight: 0.42, targetWeight: 0.4 },
        { actualWeight: 0.5, targetWeight: 0.6 },
        { actualWeight: 0.08 }
      ])
    ).toBe(false);
  });

  it('evaluates a target weight of zero', () => {
    expect(
      evaluateAllocationDrift([{ actualWeight: 0.1, targetWeight: 0 }])
    ).toBe(false);
  });

  it('ignores unconfigured holdings and unavailable weights', () => {
    expect(
      evaluateAllocationDrift([
        { actualWeight: 0.48, targetWeight: 0.5 },
        { actualWeight: 0.52 },
        { targetWeight: 0.5 },
        { actualWeight: NaN, targetWeight: 0.5 }
      ])
    ).toBe(true);
  });

  it('returns no result without any comparable holdings', () => {
    expect(evaluateAllocationDrift([])).toBeUndefined();
    expect(evaluateAllocationDrift([{ actualWeight: 1 }])).toBeUndefined();
    expect(evaluateAllocationDrift([{ targetWeight: 1 }])).toBeUndefined();
  });
});
