import type { CnnMarketSentiment } from './cnn-market-sentiment.helper';

const DAY = 86_400_000;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIMESTAMP_PATTERN =
  /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

function parseDate(value: unknown): number {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) {
    throw new Error('Invalid FearGreedFlow date');
  }

  const timestamp = Date.parse(value + 'T00:00:00.000Z');

  if (
    !Number.isFinite(timestamp) ||
    new Date(timestamp).toISOString().slice(0, 10) !== value
  ) {
    throw new Error('Invalid FearGreedFlow calendar date');
  }

  return timestamp;
}

export function parseFearGreedFlowMarketSentiment(
  payload: unknown,
  now = Date.now()
): CnnMarketSentiment {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Invalid FearGreedFlow sentiment object');
  }

  const { asOf, dates, values } = payload as Record<string, unknown>;

  if (typeof asOf !== 'string' || !TIMESTAMP_PATTERN.test(asOf)) {
    throw new Error('Invalid FearGreedFlow sentiment timestamp');
  }

  // Date.parse alone can normalize impossible calendar dates.
  parseDate(asOf.slice(0, 10));

  const updatedAt = Date.parse(asOf);

  if (
    !Number.isFinite(updatedAt) ||
    updatedAt > now + 300_000 ||
    updatedAt < now - 7 * DAY
  ) {
    throw new Error('Invalid or outdated FearGreedFlow timestamp');
  }

  if (
    !Array.isArray(dates) ||
    !Array.isArray(values) ||
    dates.length === 0 ||
    dates.length !== values.length ||
    dates.length > 10_000
  ) {
    throw new Error('Invalid FearGreedFlow sentiment history');
  }

  const end = Math.floor(now / DAY) * DAY;
  const start = end - 364 * DAY;
  const historicalData: CnnMarketSentiment['historicalData'] = [];
  let previous = -Infinity;

  for (let index = 0; index < dates.length; index++) {
    const timestamp = parseDate(dates[index]);
    const value: unknown = values[index];

    if (timestamp <= previous || timestamp > end) {
      throw new Error('Unordered, duplicate or future FearGreedFlow date');
    }

    if (
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      value < 0 ||
      value > 100
    ) {
      throw new Error('Invalid FearGreedFlow sentiment score');
    }

    previous = timestamp;

    if (timestamp >= start) {
      historicalData.push({
        date: new Date(timestamp).toISOString(),
        value
      });
    }
  }

  const latest = historicalData.at(-1);

  // The documented daily feed must identify the latest observation, not
  // merely a recent response-generation time. Do not invent a current point.
  if (!latest || previous !== Math.floor(updatedAt / DAY) * DAY) {
    throw new Error('Inconsistent FearGreedFlow latest observation');
  }

  return {
    historicalData,
    score: latest.value,
    updatedAt: new Date(updatedAt).toISOString()
  };
}
