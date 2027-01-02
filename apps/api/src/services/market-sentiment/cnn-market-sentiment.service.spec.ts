import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { FetchService } from '@ghostfolio/api/services/fetch/fetch.service';
import { RedisCacheService } from '@ghostfolio/api/services/redis-cache/redis-cache.service';
import type { MarketSentimentSource } from '@ghostfolio/common/types/fear-and-greed-index.type';

import { CnnMarketSentimentService } from './cnn-market-sentiment.service';

jest.mock('@ghostfolio/api/services/fetch/fetch.service', () => {
  return { FetchService: jest.fn() };
});

describe('CnnMarketSentimentService', () => {
  const now = Date.parse('2026-12-24T18:00:00Z');
  const minute = 60_000;
  let mode: 'OFF' | 'LEGACY' | 'CNN';
  let source: MarketSentimentSource;
  let fetch: jest.Mock<Promise<Response>, Parameters<FetchService['fetch']>>;
  let get: jest.Mock<Promise<string | undefined>, [string]>;
  let set: jest.Mock<Promise<void>, [string, string, ...unknown[]]>;
  let configuration: ConfigurationService;
  let provider: CnnMarketSentimentService;

  const response = (score = 54, timestamp = now) =>
    new Response(
      JSON.stringify({
        asOf: new Date(timestamp).toISOString(),
        dates: [
          new Date(timestamp - 86_400_000).toISOString().slice(0, 10),
          new Date(timestamp).toISOString().slice(0, 10)
        ],
        values: [45, score]
      })
    );

  const createProvider = () =>
    new CnnMarketSentimentService(
      configuration,
      { fetch } as unknown as FetchService,
      { get, set } as unknown as RedisCacheService
    );

  beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(now);
    mode = 'CNN';
    source = 'FEAR_GREED_FLOW';
    fetch = jest
      .fn<Promise<Response>, Parameters<FetchService['fetch']>>()
      .mockImplementation(() => Promise.resolve(response()));
    get = jest
      .fn<Promise<string | undefined>, [string]>()
      .mockResolvedValue(undefined);
    set = jest
      .fn<Promise<void>, [string, string, ...unknown[]]>()
      .mockResolvedValue(undefined);
    configuration = {
      get: () => 3000,
      getFearAndGreedMode: () => mode,
      getFearAndGreedSource: () => source
    } as unknown as ConfigurationService;
    provider = createProvider();
  });

  afterEach(() => jest.restoreAllMocks());

  it.each(['OFF', 'LEGACY'] as const)(
    'does not access cache or network in %s mode',
    async (inactiveMode) => {
      mode = inactiveMode;
      expect(await provider.get()).toBeUndefined();
      expect(get).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
    }
  );

  it('coalesces concurrent cold requests and caches the validated response', async () => {
    const results = await Promise.all([
      provider.get(),
      provider.get(),
      provider.get()
    ]);
    expect(results).toEqual(Array(3).fill(results[0]));
    expect(results[0]).toMatchObject({
      score: 54,
      source: 'FEAR_GREED_FLOW',
      stale: false
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toBe(
      'https://feargreedflow.com/api/fear-greed'
    );
    expect(get).toHaveBeenCalledWith('market-sentiment-fear-greed-flow-v1');
    expect(set.mock.calls[0][0]).toBe('market-sentiment-fear-greed-flow-v1');
    expect(fetch.mock.calls[0][2]).toEqual({ allowWebFetch: false });
    expect(set).toHaveBeenCalledTimes(1);
    await provider.get();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('reuses shared cache in another instance', async () => {
    await provider.get();
    get.mockResolvedValue(set.mock.calls[0][1]);
    expect(await createProvider().get()).toMatchObject({
      score: 54,
      stale: false
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('retains the last good value on HTTP failure and backs off', async () => {
    await provider.get();
    jest.spyOn(Date, 'now').mockReturnValue(now + 31 * minute);
    fetch.mockResolvedValueOnce(new Response(null, { status: 403 }));
    expect(await provider.get()).toMatchObject({ score: 54, stale: true });
    expect(await provider.get()).toMatchObject({ score: 54, stale: true });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(set).toHaveBeenCalledTimes(1);
  });

  it('returns unavailable without a valid cached response', async () => {
    fetch.mockResolvedValueOnce(new Response(null, { status: 418 }));
    expect(await provider.get()).toBeUndefined();
    expect(set).not.toHaveBeenCalled();
  });

  it('does not replace a good cache with invalid or regressing data', async () => {
    await provider.get();
    jest.spyOn(Date, 'now').mockReturnValue(now + 31 * minute);
    fetch.mockResolvedValueOnce(response(101));
    expect(await provider.get()).toMatchObject({ score: 54, stale: true });
    jest.spyOn(Date, 'now').mockReturnValue(now + 37 * minute);
    fetch.mockResolvedValueOnce(response(33, now - minute));
    expect(await provider.get()).toMatchObject({ score: 54, stale: true });
    expect(set).toHaveBeenCalledTimes(1);
  });

  it('continues serving a valid response during cache failures', async () => {
    get.mockRejectedValue(new Error('Redis unavailable'));
    set.mockRejectedValue(new Error('Redis unavailable'));
    expect(await provider.get()).toMatchObject({ score: 54 });
    expect(await provider.get()).toMatchObject({ score: 54 });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('retains the original CNN adapter and isolates both cache keys', async () => {
    const cache = new Map<string, string>();
    get.mockImplementation((key) => Promise.resolve(cache.get(key)));
    set.mockImplementation((key, value) => {
      cache.set(key, value);
      return Promise.resolve();
    });

    expect(await provider.get()).toMatchObject({
      score: 54,
      source: 'FEAR_GREED_FLOW'
    });

    source = 'CNN';
    fetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          fear_and_greed: {
            score: 31,
            timestamp: new Date(now).toISOString()
          },
          fear_and_greed_historical: {
            data: [{ x: now - 86_400_000, y: 30 }]
          }
        })
      )
    );

    expect(await createProvider().get()).toMatchObject({
      score: 31,
      source: 'CNN'
    });
    expect(fetch.mock.calls[1][0]).toBe(
      'https://production.dataviz.cnn.io/index/fearandgreed/graphdata'
    );
    expect([...cache.keys()].sort()).toEqual([
      'market-sentiment-cnn-v1',
      'market-sentiment-fear-greed-flow-v1'
    ]);

    source = 'FEAR_GREED_FLOW';
    expect(await createProvider().get()).toMatchObject({
      score: 54,
      source: 'FEAR_GREED_FLOW'
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('rejects a corrupt cache whose score disagrees with the latest day', async () => {
    await provider.get();
    const cached = JSON.parse(set.mock.calls[0][1]) as {
      data: { score: number };
    };
    cached.data.score = 99;
    get.mockResolvedValue(JSON.stringify(cached));
    fetch.mockRejectedValue(new Error('offline'));

    expect(await createProvider().get()).toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('does not fall back to the direct CNN feed on provider failure', async () => {
    fetch.mockResolvedValueOnce(new Response(null, { status: 503 }));
    expect(await provider.get()).toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toBe(
      'https://feargreedflow.com/api/fear-greed'
    );
  });

  it('trims the in-process history when the UTC calendar day changes', async () => {
    const first = Date.parse('2026-12-24T23:59:00Z');
    const start = first - 364 * 86_400_000;
    jest.spyOn(Date, 'now').mockReturnValue(first);
    fetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          asOf: new Date(first).toISOString(),
          dates: [new Date(start).toISOString().slice(0, 10), '2026-12-24'],
          values: [23, 54]
        })
      )
    );

    expect((await provider.get())?.historicalData).toHaveLength(2);
    jest.spyOn(Date, 'now').mockReturnValue(first + 2 * minute);
    expect((await provider.get())?.historicalData).toHaveLength(1);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('preserves cached data when the provider times out', async () => {
    await provider.get();

    jest.spyOn(Date, 'now').mockReturnValue(now + 31 * minute);

    fetch.mockRejectedValueOnce(
      new DOMException('Request timed out', 'TimeoutError')
    );

    expect(await provider.get()).toMatchObject({
      score: 54,
      stale: true
    });

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1][1]?.signal).toBeInstanceOf(AbortSignal);
    expect(set).toHaveBeenCalledTimes(1);
  });

  it('rejects malformed JSON without replacing the last good value', async () => {
    await provider.get();

    jest.spyOn(Date, 'now').mockReturnValue(now + 31 * minute);

    fetch.mockResolvedValueOnce(
      new Response('{ invalid JSON', {
        headers: { 'Content-Type': 'application/json' }
      })
    );

    expect(await provider.get()).toMatchObject({
      score: 54,
      stale: true
    });

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(set).toHaveBeenCalledTimes(1);
  });

  it('marks an observation stale exactly after three days', async () => {
    const threshold = now + 3 * 86_400_000;

    jest.spyOn(Date, 'now').mockReturnValue(threshold - 1);

    expect(await provider.get()).toMatchObject({
      score: 54,
      stale: false
    });

    jest.spyOn(Date, 'now').mockReturnValue(threshold);

    expect(await provider.get()).toMatchObject({
      score: 54,
      stale: true
    });

    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('recovers after the five-minute failure backoff', async () => {
    await provider.get();

    const failureTime = now + 31 * minute;

    jest.spyOn(Date, 'now').mockReturnValue(failureTime);

    fetch.mockResolvedValueOnce(new Response(null, { status: 503 }));

    expect(await provider.get()).toMatchObject({
      score: 54,
      stale: true
    });

    jest.spyOn(Date, 'now').mockReturnValue(failureTime + 5 * minute - 1);

    expect(await provider.get()).toMatchObject({
      score: 54,
      stale: true
    });

    expect(fetch).toHaveBeenCalledTimes(2);

    const recoveryTime = failureTime + 5 * minute;

    jest.spyOn(Date, 'now').mockReturnValue(recoveryTime);

    fetch.mockResolvedValueOnce(response(61, recoveryTime));

    expect(await provider.get()).toMatchObject({
      score: 61,
      source: 'FEAR_GREED_FLOW',
      stale: false
    });

    expect(fetch).toHaveBeenCalledTimes(3);
    expect(set).toHaveBeenCalledTimes(2);

    expect(await provider.get()).toMatchObject({
      score: 61,
      stale: false
    });

    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('expires the last good observation after seven days', async () => {
    await provider.get();
    jest.spyOn(Date, 'now').mockReturnValue(now + 7 * 86_400_000);
    fetch.mockRejectedValue(new Error('offline'));
    expect(await provider.get()).toBeUndefined();
  });

  describe('Redis and HTTP resilience', () => {
    const maximumBytes = 1024 * 1024;

    const sizedResponse = async (size: number) => {
      const body = await response().text();
      return new Response(body.padEnd(size, ' '));
    };

    it('continues when a Redis read never settles', async () => {
      get.mockImplementationOnce(
        () => new Promise<string | undefined>(() => undefined)
      );

      expect(await provider.get()).toMatchObject({
        score: 54,
        stale: false
      });

      expect(fetch).toHaveBeenCalledTimes(1);
      expect(set).toHaveBeenCalledTimes(1);
    });

    it('serves validated data when a Redis write never settles', async () => {
      set.mockImplementationOnce(() => new Promise<void>(() => undefined));

      expect(await provider.get()).toMatchObject({
        score: 54,
        stale: false
      });

      expect(await provider.get()).toMatchObject({
        score: 54
      });

      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('ignores a Redis read that resolves after its timeout', async () => {
      await provider.get();

      const previous = set.mock.calls[0][1];
      let resolveRead: (value: string) => void = () => undefined;

      get.mockImplementationOnce(
        () =>
          new Promise<string>((resolve) => {
            resolveRead = resolve;
          })
      );

      jest.spyOn(Date, 'now').mockReturnValue(now + 31 * minute);

      fetch.mockResolvedValueOnce(response(63, now + 31 * minute));

      expect(await provider.get()).toMatchObject({
        score: 63
      });

      resolveRead(previous);
      await Promise.resolve();

      expect(await provider.get()).toMatchObject({
        score: 63
      });

      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('rejects a newer cache entry containing an older observation', async () => {
      await provider.get();

      const oldCache = set.mock.calls[0][1];

      jest.spyOn(Date, 'now').mockReturnValue(now + 31 * minute);

      fetch.mockResolvedValueOnce(response(63, now + 31 * minute));

      expect(await provider.get()).toMatchObject({
        score: 63
      });

      const candidate = JSON.parse(oldCache) as {
        fetchedAt: number;
      };

      candidate.fetchedAt = now + 32 * minute;

      jest.spyOn(Date, 'now').mockReturnValue(now + 32 * minute);

      get.mockResolvedValueOnce(JSON.stringify(candidate));

      expect(await provider.get()).toMatchObject({
        score: 63
      });

      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('accepts a newer validated observation from another instance', async () => {
      await provider.get();

      jest.spyOn(Date, 'now').mockReturnValue(now + 31 * minute);

      fetch.mockResolvedValueOnce(response(63, now + 31 * minute));

      await createProvider().get();

      const newerCache = set.mock.calls[1][1];

      get.mockResolvedValueOnce(newerCache);

      expect(await provider.get()).toMatchObject({
        score: 63
      });

      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('accepts a valid JSON body exactly at the size limit', async () => {
      fetch.mockResolvedValueOnce(await sizedResponse(maximumBytes));

      expect(await provider.get()).toMatchObject({
        score: 54
      });

      expect(set).toHaveBeenCalledTimes(1);
    });

    it('rejects a body exceeding the size limit by one byte', async () => {
      fetch.mockResolvedValueOnce(await sizedResponse(maximumBytes + 1));

      expect(await provider.get()).toBeUndefined();
      expect(set).not.toHaveBeenCalled();
    });

    it('enforces the cumulative stream limit despite an incorrect content length', async () => {
      const cancel = jest.fn();

      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(maximumBytes / 2));
          controller.enqueue(new Uint8Array(maximumBytes / 2 + 1));
        },
        cancel
      });

      fetch.mockResolvedValueOnce(
        new Response(stream, {
          headers: { 'Content-Length': '16' }
        })
      );

      expect(await provider.get()).toBeUndefined();
      expect(cancel).toHaveBeenCalledTimes(1);
      expect(set).not.toHaveBeenCalled();
    });

    it('decodes UTF-8 characters split across stream chunks', async () => {
      const body = await response().text();

      const encoder = new TextEncoder();
      const prefix = encoder.encode(body.slice(0, -1) + ',"note":"');
      const character = encoder.encode('\u00e8');
      const suffix = encoder.encode('"}');

      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(prefix);
          controller.enqueue(character.slice(0, 1));
          controller.enqueue(character.slice(1));
          controller.enqueue(suffix);
          controller.close();
        }
      });

      fetch.mockResolvedValueOnce(new Response(stream));

      expect(await provider.get()).toMatchObject({
        score: 54
      });
    });

    it('rejects invalid UTF-8', async () => {
      const body = await response().text();
      const encoder = new TextEncoder();

      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoder.encode(body.slice(0, -1) + ',"note":"'));
          controller.enqueue(new Uint8Array([0xff]));
          controller.enqueue(encoder.encode('"}'));
          controller.close();
        }
      });

      fetch.mockResolvedValueOnce(new Response(stream));

      expect(await provider.get()).toBeUndefined();
      expect(set).not.toHaveBeenCalled();
    });

    it('handles a response stream that fails during reading', async () => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"asOf":'));
        },
        pull(controller) {
          controller.error(new Error('Connection interrupted'));
        }
      });

      fetch.mockResolvedValueOnce(new Response(stream));

      expect(await provider.get()).toBeUndefined();
      expect(set).not.toHaveBeenCalled();
    });

    it('rejects a response without a body', async () => {
      fetch.mockResolvedValueOnce(new Response(null));

      expect(await provider.get()).toBeUndefined();
      expect(set).not.toHaveBeenCalled();
    });

    it('preserves the last valid observation after an oversized response', async () => {
      await provider.get();

      jest.spyOn(Date, 'now').mockReturnValue(now + 31 * minute);

      fetch.mockResolvedValueOnce(await sizedResponse(maximumBytes + 1));

      expect(await provider.get()).toMatchObject({
        score: 54,
        stale: true
      });

      expect(set).toHaveBeenCalledTimes(1);
    });
  });
});
