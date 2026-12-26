export interface CnnMarketSentiment {
  score: number;
  updatedAt: string;
  historicalData: { date: string; value: number }[];
}

const DAY = 86_400_000;

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid CNN sentiment object');
  }

  return value as Record<string, unknown>;
}

function score(value: unknown): number {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > 100
  ) {
    throw new Error('Invalid CNN sentiment score');
  }

  return value;
}

function utcDay(timestamp: number): number {
  return Math.floor(timestamp / DAY) * DAY;
}

export function parseCnnMarketSentiment(
  payload: unknown,
  now = Date.now()
): CnnMarketSentiment {
  const root = record(payload);
  const current = record(root.fear_and_greed);
  const historical = record(root.fear_and_greed_historical);
  const updatedAt =
    typeof current.timestamp === 'string' ? Date.parse(current.timestamp) : NaN;

  if (
    !Number.isFinite(updatedAt) ||
    updatedAt > now + 300_000 ||
    updatedAt < now - 7 * DAY
  ) {
    throw new Error('Invalid or outdated CNN sentiment timestamp');
  }

  const currentScore = score(current.score);
  const end = utcDay(now);
  const start = end - 364 * DAY;

  if (!Array.isArray(historical.data) || historical.data.length > 10_000) {
    throw new Error('Invalid CNN sentiment history');
  }

  const points = new Map<number, { timestamp: number; value: number }>();

  for (const raw of historical.data) {
    const point = record(raw);

    if (
      typeof point.x !== 'number' ||
      !Number.isSafeInteger(point.x) ||
      point.x < 0 ||
      point.x > now + 300_000
    ) {
      throw new Error('Invalid CNN historical timestamp');
    }

    const value = score(point.y);
    const day = utcDay(point.x);

    if (day < start || day > end) {
      continue;
    }

    const previous = points.get(day);

    if (!previous || point.x > previous.timestamp) {
      points.set(day, { timestamp: point.x, value });
    } else if (point.x === previous.timestamp && value !== previous.value) {
      throw new Error('Conflicting CNN historical observations');
    }
  }

  if (points.size === 0) {
    throw new Error('Empty CNN sentiment history');
  }

  const currentDay = utcDay(updatedAt);
  const currentDayObservation = points.get(currentDay);

  if (!currentDayObservation || updatedAt >= currentDayObservation.timestamp) {
    points.set(currentDay, { timestamp: updatedAt, value: currentScore });
  }

  return {
    score: currentScore,
    updatedAt: new Date(updatedAt).toISOString(),
    historicalData: [...points.entries()]
      .sort(([left], [right]) => left - right)
      .map(([day, { value }]) => ({ date: new Date(day).toISOString(), value }))
  };
}
