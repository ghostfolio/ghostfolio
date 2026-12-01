import { AssetClass, AssetSubClass, DataSource } from '@prisma/client';

import { MarketSentimentService } from './market-sentiment.service';

describe('MarketSentimentService', () => {
  const asset = {
    assetClass: AssetClass.EQUITY,
    assetSubClass: AssetSubClass.STOCK,
    currency: 'USD',
    dataSource: DataSource.YAHOO,
    name: 'Synthetic Corporation',
    symbol: 'SYN'
  };
  const row = {
    bullish_pct: 60,
    buzz_score: 40,
    company_name: 'Synthetic Corporation',
    mentions: 12,
    ticker: 'SYN',
    trade_count: 7,
    trend: 'rising'
  };
  const originalFetch = global.fetch;
  let configuration: Record<string, string | number>;
  let cache: Map<string, string>;
  let service: MarketSentimentService;
  beforeEach(() => {
    configuration = {
      API_KEY_ADANOS: 'synthetic-adanos-fixture',
      CACHE_MARKET_SENTIMENT_TTL: 1000,
      REQUEST_TIMEOUT: 5000
    };
    cache = new Map();
    service = new MarketSentimentService(
      { get: (key: string) => configuration[key] } as never,
      {
        get: jest.fn(async (key: string) => cache.get(key)),
        set: jest.fn(async (key: string, value: string) =>
          cache.set(key, value)
        )
      } as never
    );
    global.fetch = jest
      .fn()
      .mockResolvedValue({ ok: true, json: async () => ({ stocks: [row] }) });
    jest.useFakeTimers().setSystemTime(new Date('2026-12-01T00:30:00Z'));
  });
  afterEach(() => {
    global.fetch = originalFetch;
    jest.useRealTimers();
  });

  it('does not request sentiment when disabled', async () => {
    configuration.API_KEY_ADANOS = '';
    expect(await service.getWatchlistMarketSentiment([asset])).toEqual([]);
    expect(global.fetch).not.toHaveBeenCalled();
  });
  it('returns no overlay for an absent holding profile', async () => {
    expect(await service.getHoldingMarketSentiment()).toBeUndefined();
    expect(global.fetch).not.toHaveBeenCalled();
  });
  it('sends the same explicit inclusive UTC window to all four sources', async () => {
    await service.getHoldingMarketSentiment(asset);
    const calls = (global.fetch as jest.Mock).mock.calls;
    expect(calls).toHaveLength(4);
    expect(calls.map(([url]) => url.pathname)).toEqual([
      '/reddit/stocks/v1/compare',
      '/x/stocks/v1/compare',
      '/news/stocks/v1/compare',
      '/polymarket/stocks/v1/compare'
    ]);
    for (const [url, options] of calls) {
      expect(url.origin).toBe('https://api.adanos.com');
      expect(Object.fromEntries(url.searchParams)).toEqual({
        from: '2026-11-25',
        to: '2026-12-01',
        tickers: 'SYN'
      });
      expect(options.headers).toEqual({
        'X-API-Key': 'synthetic-adanos-fixture'
      });
    }
  });
  it('retains the configured request timeout', async () => {
    const timeout = jest.spyOn(AbortSignal, 'timeout');
    configuration.REQUEST_TIMEOUT = 1234;
    await service.getHoldingMarketSentiment(asset);
    expect(timeout).toHaveBeenCalledWith(1234);
    timeout.mockRestore();
  });
  it('aggregates source metrics without exposing the credential', async () => {
    const sentiment = await service.getHoldingMarketSentiment(asset);
    expect(sentiment).toEqual({
      averageBullishPct: 60,
      averageBuzzScore: 40,
      coverage: 4,
      sourceAlignment: 'ALIGNED',
      sourceMetrics: ['REDDIT', 'X', 'NEWS', 'POLYMARKET'].map((source) => ({
        activityCount: source === 'POLYMARKET' ? 7 : 12,
        bullishPct: 60,
        buzzScore: 40,
        source,
        trend: 'RISING'
      })),
      trend: 'RISING'
    });
    expect(JSON.stringify(sentiment)).not.toContain('synthetic-adanos-fixture');
  });
  it.each([
    { symbol: 'BRK-B' },
    { symbol: 'ABC.L' },
    { symbol: 'BTC-USD' },
    { currency: 'EUR' },
    { assetSubClass: AssetSubClass.ETF },
    { dataSource: DataSource.MANUAL },
    { name: null }
  ])(
    'does not infer an identity for unsupported asset %j',
    async (override) => {
      expect(
        await service.getHoldingMarketSentiment({ ...asset, ...override })
      ).toBeUndefined();
      expect(global.fetch).not.toHaveBeenCalled();
    }
  );
  it('rejects a matching ticker belonging to a different issuer', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        stocks: [{ ...row, company_name: 'Other Corporation' }]
      })
    });
    expect(await service.getHoldingMarketSentiment(asset)).toBeUndefined();
  });
  it('preserves missing buzz, bullishness, and trend rather than inventing zero or stable', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        stocks: [{ ...row, buzz_score: null, bullish_pct: null, trend: null }]
      })
    });
    const sentiment = await service.getHoldingMarketSentiment(asset);
    expect(sentiment.averageBuzzScore).toBeUndefined();
    expect(sentiment.averageBullishPct).toBeUndefined();
    expect(sentiment.trend).toBeUndefined();
    expect(sentiment.sourceAlignment).toBeUndefined();
    expect(sentiment.sourceMetrics).toHaveLength(4);
    expect(sentiment.sourceMetrics[0]).toEqual({
      activityCount: 12,
      bullishPct: undefined,
      buzzScore: undefined,
      source: 'REDDIT',
      trend: undefined
    });
  });
  it('omits empty and malformed rows without failing other sources', async () => {
    global.fetch = jest.fn().mockImplementation(async (url: URL) => ({
      ok: true,
      json: async () => ({
        stocks: url.pathname.startsWith('/x/')
          ? [row]
          : [null, { ...row, mentions: 0, trade_count: 0, buzz_score: null }]
      })
    }));
    const sentiment = await service.getHoldingMarketSentiment(asset);
    expect(sentiment.coverage).toBe(1);
    expect(sentiment.sourceMetrics.map(({ source }) => source)).toEqual(['X']);
  });
  it('isolates source HTTP failures and does not cache them as no activity', async () => {
    global.fetch = jest.fn().mockImplementation(async (url: URL) => ({
      ok: !url.pathname.startsWith('/news/'),
      status: 429,
      statusText: 'synthetic failure',
      json: async () => ({ stocks: [row] })
    }));
    expect((await service.getHoldingMarketSentiment(asset)).coverage).toBe(3);
    expect((await service.getHoldingMarketSentiment(asset)).coverage).toBe(3);
    expect(global.fetch).toHaveBeenCalledTimes(5);
  });
  it('fails open when Redis is unavailable', async () => {
    const unavailable = new MarketSentimentService(
      { get: (key: string) => configuration[key] } as never,
      {
        get: async () => {
          throw new Error('synthetic cache failure');
        },
        set: async () => {
          throw new Error('synthetic cache failure');
        }
      } as never
    );
    expect((await unavailable.getHoldingMarketSentiment(asset)).coverage).toBe(
      4
    );
  });
  it('expires the request identity when the UTC date or credential changes', async () => {
    await service.getHoldingMarketSentiment(asset);
    await service.getHoldingMarketSentiment(asset);
    expect(global.fetch).toHaveBeenCalledTimes(4);
    jest.setSystemTime(new Date('2026-12-02T00:01:00Z'));
    await service.getHoldingMarketSentiment(asset);
    expect(global.fetch).toHaveBeenCalledTimes(8);
    configuration.API_KEY_ADANOS = 'synthetic-replacement';
    await service.getHoldingMarketSentiment(asset);
    expect(global.fetch).toHaveBeenCalledTimes(12);
    expect(JSON.stringify([...cache.keys()])).not.toContain(
      'synthetic-replacement'
    );
  });
  it('chunks requests at ten tickers and deduplicates assets', async () => {
    const items = Array.from({ length: 11 }, (_, i) => ({
      ...asset,
      symbol: 'SYN' + i
    }));
    await service.getWatchlistMarketSentiment([...items, items[0]]);
    expect(global.fetch).toHaveBeenCalledTimes(8);
    expect(
      (global.fetch as jest.Mock).mock.calls[0][0].searchParams
        .get('tickers')
        .split(',')
    ).toHaveLength(10);
  });
  it('ignores malformed optional metrics while preserving observed activity', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        stocks: [{ ...row, buzz_score: '40', bullish_pct: 101, trend: 3 }]
      })
    });
    const sentiment = await service.getHoldingMarketSentiment(asset);
    expect(sentiment.averageBuzzScore).toBeUndefined();
    expect(sentiment.averageBullishPct).toBeUndefined();
    expect(sentiment.sourceMetrics[0].activityCount).toBe(12);
    expect(sentiment.sourceMetrics[0].trend).toBeUndefined();
  });
});
