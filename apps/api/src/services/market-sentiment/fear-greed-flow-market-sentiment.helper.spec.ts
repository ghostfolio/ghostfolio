import { parseFearGreedFlowMarketSentiment } from './fear-greed-flow-market-sentiment.helper';

describe('parseFearGreedFlowMarketSentiment', () => {
  const now = Date.parse('2026-12-25T03:00:00Z');
  const payload = () => ({
    asOf: '2026-12-24T23:59:55+00:00',
    dates: ['2023-12-26', '2025-12-25', '2025-12-26', '2026-12-24'],
    values: [20, 33, 0, 54.3]
  });

  it('keeps the last 365 calendar days without adding synthetic points', () => {
    expect(parseFearGreedFlowMarketSentiment(payload(), now)).toEqual({
      historicalData: [
        { date: '2025-12-26T00:00:00.000Z', value: 0 },
        { date: '2026-12-24T00:00:00.000Z', value: 54.3 }
      ],
      score: 54.3,
      updatedAt: '2026-12-24T23:59:55.000Z'
    });
  });

  it.each([0, 100, 54.123])('preserves a valid score of %s', (value) => {
    const input = payload();
    input.values[3] = value;
    expect(parseFearGreedFlowMarketSentiment(input, now).score).toBe(value);
  });

  it.each([-1, 101, NaN, Infinity, '54.3', null])(
    'rejects invalid scores even outside the retained history: %s',
    (value) => {
      const input = payload();
      const values = [value, ...input.values.slice(1)];
      expect(() =>
        parseFearGreedFlowMarketSentiment({ ...input, values }, now)
      ).toThrow();
    }
  );

  it.each([null, [], {}, 'invalid'])('rejects invalid payload %s', (input) => {
    expect(() => parseFearGreedFlowMarketSentiment(input, now)).toThrow();
  });

  it.each([
    '2026-02-30',
    '2026-13-01',
    '2026-12-2',
    '2026-12-24T00:00:00Z',
    '2026-12-26',
    '2025-12-25',
    '2025-12-24'
  ])('rejects invalid, future or nonascending date %s', (date) => {
    const input = payload();
    input.dates[2] = date;
    expect(() => parseFearGreedFlowMarketSentiment(input, now)).toThrow();
  });

  it.each([
    '2026-12-24',
    '2026-12-24T23:59:55',
    '2026-02-30T00:00:00Z',
    '2026-12-24T24:00:00Z',
    '2026-12-25T03:06:00Z',
    '2026-12-17T00:00:00Z',
    '2026-12-23T23:59:55Z'
  ])('rejects invalid or inconsistent timestamp %s', (asOf) => {
    expect(() =>
      parseFearGreedFlowMarketSentiment({ ...payload(), asOf }, now)
    ).toThrow();
  });

  it('normalizes an explicitly offset timestamp to UTC', () => {
    expect(
      parseFearGreedFlowMarketSentiment(
        { ...payload(), asOf: '2026-12-25T00:59:55+01:00' },
        now
      ).updatedAt
    ).toBe('2026-12-24T23:59:55.000Z');
  });

  it('rejects missing, mismatched, empty or oversized arrays', () => {
    for (const input of [
      { ...payload(), dates: null },
      { ...payload(), values: null },
      { ...payload(), values: [12] },
      { ...payload(), dates: [], values: [] },
      {
        ...payload(),
        dates: Array(10_001).fill('2026-12-24'),
        values: Array(10_001).fill(54)
      }
    ]) {
      expect(() => parseFearGreedFlowMarketSentiment(input, now)).toThrow();
    }
  });
});
