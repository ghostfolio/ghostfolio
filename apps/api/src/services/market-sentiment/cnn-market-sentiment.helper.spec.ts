import { parseCnnMarketSentiment } from './cnn-market-sentiment.helper';

describe('parseCnnMarketSentiment', () => {
  const now = Date.parse('2026-12-24T18:00:00Z');
  const day = 86_400_000;
  const payload = () => ({
    fear_and_greed: { score: 0, timestamp: '2026-12-24T17:00:00Z' },
    fear_and_greed_historical: {
      data: [
        { x: now - day, y: 45.25 },
        { x: now - 400 * day, y: 10 },
        { x: now - 2 * day, y: 100 },
        { x: now - day - 3600_000, y: 41 }
      ]
    }
  });

  it('preserves zero, fractional values, UTC dates and chronological order', () => {
    expect(parseCnnMarketSentiment(payload(), now)).toEqual({
      score: 0,
      updatedAt: '2026-12-24T17:00:00.000Z',
      historicalData: [
        { date: '2026-12-22T00:00:00.000Z', value: 100 },
        { date: '2026-12-23T00:00:00.000Z', value: 45.25 },
        { date: '2026-12-24T00:00:00.000Z', value: 0 }
      ]
    });
  });

  it.each([-1, 101, NaN, Infinity, '50', null])(
    'rejects invalid score %s',
    (value) => {
      const input = payload();
      expect(() =>
        parseCnnMarketSentiment(
          {
            ...input,
            fear_and_greed: { ...input.fear_and_greed, score: value }
          },
          now
        )
      ).toThrow();
    }
  );

  it('rejects empty or invalid historical observations', () => {
    const input = payload();
    expect(() =>
      parseCnnMarketSentiment(
        {
          ...input,
          fear_and_greed_historical: { data: [] }
        },
        now
      )
    ).toThrow();
    input.fear_and_greed_historical.data[0].y = -1;
    expect(() => parseCnnMarketSentiment(input, now)).toThrow();
  });

  it('rejects future and expired observations', () => {
    for (const timestamp of ['2026-12-25T18:00:00Z', '2026-12-01T00:00:00Z']) {
      const input = payload();
      input.fear_and_greed.timestamp = timestamp;
      expect(() => parseCnnMarketSentiment(input, now)).toThrow();
    }
  });

  it('rejects conflicting duplicate timestamps', () => {
    const input = payload();
    input.fear_and_greed_historical.data.push({ x: now - day, y: 12 });
    expect(() => parseCnnMarketSentiment(input, now)).toThrow();
  });
});
