import { convertInvestmentsToPercentages } from './portfolio.helper';

describe('convertInvestmentsToPercentages', () => {
  it('should convert the investments based on the largest investment', () => {
    expect(
      convertInvestmentsToPercentages([
        { date: '2026-01-01', investment: 5000 },
        { date: '2026-02-01', investment: 0 },
        { date: '2026-03-01', investment: -1000 }
      ])
    ).toStrictEqual([
      { date: '2026-01-01', investment: 1 },
      { date: '2026-02-01', investment: 0 },
      { date: '2026-03-01', investment: -0.2 }
    ]);
  });

  it('should not expose the investments if there are only sales', () => {
    expect(
      convertInvestmentsToPercentages([
        { date: '2026-01-01', investment: -5000 },
        { date: '2026-02-01', investment: -1000 }
      ])
    ).toStrictEqual([
      { date: '2026-01-01', investment: -1 },
      { date: '2026-02-01', investment: -0.2 }
    ]);
  });

  it('should not expose the investments if they are smaller than 1', () => {
    expect(
      convertInvestmentsToPercentages([
        { date: '2026-01-01', investment: 0.5 },
        { date: '2026-02-01', investment: 0.25 }
      ])
    ).toStrictEqual([
      { date: '2026-01-01', investment: 1 },
      { date: '2026-02-01', investment: 0.5 }
    ]);
  });

  it('should handle investments of 0', () => {
    expect(
      convertInvestmentsToPercentages([{ date: '2026-01-01', investment: 0 }])
    ).toStrictEqual([{ date: '2026-01-01', investment: 0 }]);
  });

  it('should handle no investments', () => {
    expect(convertInvestmentsToPercentages([])).toStrictEqual([]);
  });
});
