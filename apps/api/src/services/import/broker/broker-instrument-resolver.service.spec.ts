import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  BrokerInstrumentResolver,
  parseBorsaListing,
  parseVerifiedEtfListings
} from './broker-instrument-resolver.service';
import { DirectaAdapter } from './directa.adapter';

jest.mock('@ghostfolio/api/services/fetch/fetch.service', () => ({
  FetchService: class FetchService {}
}));

const ISIN = 'XX0000000002';
const rows = new DirectaAdapter()
  .parse(readFileSync(join(__dirname, '__fixtures__/directa.csv'), 'utf8'))
  .rows.filter((row) => row.kind === 'BUY');
const page = (ticker = 'SYN', isin = ISIN) =>
  `<table><tr><td>Isin Code</td><td>${isin}</td></tr><tr><td>Alphanumeric Code</td><td>${ticker}</td></tr><tr><td>Market/Segment</td><td>Euronext Milan</td></tr></table>`;
function setup(
  options: {
    body?: string;
    search?: string[];
    quotes?: Record<string, unknown>;
    stored?: unknown;
    down?: boolean;
    mapping?: unknown;
  } = {}
) {
  const search = jest.fn(async () => ({
    items: (options.search ?? []).map((symbol) => ({
      symbol,
      dataSource: 'YAHOO'
    }))
  }));
  const quote = jest.fn(
    async ({ symbol }) =>
      options.quotes?.[symbol] ??
      (symbol === 'SYN.MI'
        ? {
            symbol,
            currency: 'EUR',
            exchange: 'MIL',
            name: 'Synthetic ordinary shares'
          }
        : undefined)
  );
  const fetch = jest.fn(async (url: string) => {
    if (options.down) throw Error('Provider unavailable');
    if (url.includes('openfigi'))
      return new Response(JSON.stringify(options.mapping ?? [{}]), {
        status: 200
      });
    return new Response(
      url.includes('borsaitaliana') ? (options.body ?? page()) : '',
      { status: 200 }
    );
  });
  const prisma = {
    symbolProfile: {
      findMany: jest.fn(async () => []),
      findUnique: jest.fn(async () => options.stored ?? null)
    }
  };
  return {
    resolver: new BrokerInstrumentResolver(
      prisma as never,
      { getDataProvider: () => ({ search, getListingQuote: quote }) } as never,
      { fetch } as never
    ),
    search,
    quote,
    fetch,
    prisma
  };
}
describe('Broker instrument identity and listing proof', () => {
  it('requires labeled identity fields, rejecting echoed identifiers and other instruments', () => {
    expect(parseBorsaListing(`<p>${ISIN}</p>`, ISIN)).toEqual([]);
    expect(parseBorsaListing(page('SYN', 'XX0000000010'), ISIN)).toEqual([]);
    expect(parseBorsaListing(page(), ISIN)[0].symbol).toBe('SYN.MI');
    expect(
      parseVerifiedEtfListings(
        `<link rel="canonical" href="https://www.justetf.com/it/etf-profile.html?isin=XX0000000010">`,
        ISIN
      )
    ).toEqual([]);
  });
  it('verifies a new ETF using canonical ISIN and published exchange, Reuters ticker and currency', async () => {
    const fields = {
      listing: 'XETRA',
      ticker: 'SYN',
      reuters: 'SYN.DE',
      'trade-currency': 'EUR'
    };
    const html = `<link rel="canonical" href="https://www.justetf.com/it/etf-profile.html?isin=${ISIN}"><tr data-testid="etf-trade-data-panel_row-0">${Object.entries(
      fields
    )
      .map(
        ([key, value]) =>
          `<td data-testid="etf-trade-data-panel_row-0_${key}">${value}</td>`
      )
      .join('')}</tr>`;
    expect(parseVerifiedEtfListings(html, ISIN)).toEqual([
      { symbol: 'SYN.DE', exchange: 'GER', currency: 'EUR', source: 'justETF' }
    ]);
    expect(
      parseVerifiedEtfListings(html.replace('SYN.DE', 'OTHER.DE'), ISIN)
    ).toEqual([]);
  });
  it('discovers a new equity without a catalog mapping and deduplicates repeated ISIN work', async () => {
    const { resolver, search, quote } = setup();
    const result = await resolver.resolve([...rows, ...rows], 'user');
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      status: 'AUTOMATIC',
      selected: 'YAHOO:SYN.MI',
      affectedOperations: 2
    });
    expect(result[0].candidates[0]).toMatchObject({
      isin: ISIN,
      currency: 'EUR',
      exchange: 'Borsa Italiana',
      sources: ['Borsa Italiana']
    });
    await resolver.resolve(rows, 'user');
    expect(search).toHaveBeenCalledTimes(1);
    expect(quote).toHaveBeenCalledTimes(1);
  });
  it('keeps genuinely valid alternatives pending until explicitly confirmed', async () => {
    const { resolver } = setup({
      search: ['SYN.DE'],
      quotes: {
        'SYN.DE': {
          symbol: 'SYN.DE',
          currency: 'EUR',
          exchange: 'GER',
          name: 'Synthetic shares'
        }
      },
      mapping: [{ data: [{ ticker: 'SYN', figi: 'SYNTHETIC-FIGI' }] }]
    });
    expect((await resolver.resolve(rows, 'user'))[0]).toMatchObject({
      status: 'CONFIRMATION_REQUIRED',
      reason: 'MULTIPLE_LISTINGS'
    });
    const selected = (
      await resolver.resolve(rows, 'user', { [ISIN]: 'YAHOO:SYN.DE' })
    )[0];
    expect(selected).toMatchObject({
      status: 'CONFIRMED',
      selected: 'YAHOO:SYN.DE'
    });
    expect(selected.candidates).toHaveLength(2);
  });
  it('does not accept manual symbols without independent identity evidence', async () => {
    const { resolver } = setup({
      body: '',
      quotes: {
        'WRONG.MI': {
          symbol: 'WRONG.MI',
          currency: 'EUR',
          exchange: 'MIL',
          name: 'Wrong instrument'
        }
      }
    });
    expect(
      (await resolver.resolve(rows, 'user', { [ISIN]: 'WRONG.MI' }))[0]
    ).toMatchObject({
      status: 'UNRESOLVED',
      reason: 'NO_EVIDENCE',
      candidates: []
    });
  });
  it('rejects quote exchange mismatches and catalog identity conflicts', async () => {
    const mismatch = setup({
      quotes: {
        'SYN.MI': {
          symbol: 'SYN.MI',
          currency: 'EUR',
          exchange: 'GER',
          name: 'Wrong market'
        }
      }
    });
    expect(
      (await mismatch.resolver.resolve(rows, 'user'))[0].candidates
    ).toEqual([]);
    const conflict = setup({
      stored: {
        id: 'saved',
        isin: 'XX0000000010',
        currency: 'EUR',
        userId: null
      }
    });
    expect((await conflict.resolver.resolve(rows, 'user'))[0]).toMatchObject({
      status: 'UNRESOLVED',
      reason: 'PROFILE_CONFLICT'
    });
  });
  it('distinguishes unavailable providers from unsupported identity and retries failures', async () => {
    const context = setup({ down: true });
    expect((await context.resolver.resolve(rows, 'user'))[0]).toMatchObject({
      status: 'UNRESOLVED',
      reason: 'PROVIDER_UNAVAILABLE'
    });
    const before = context.fetch.mock.calls.length;
    await context.resolver.resolve(rows, 'user');
    expect(context.fetch.mock.calls.length).toBeGreaterThan(before);
    const invalid = await setup().resolver.resolve(
      [{ ...rows[0], isin: 'XX0000000000' }],
      'user'
    );
    expect(invalid[0].reason).toBe('INVALID_ISIN');
  });
  it('uses generic ISIN, MIC and currency mapping for a non-Italian equity', async () => {
    const { resolver, fetch } = setup({
      body: '',
      search: ['SYN'],
      quotes: {
        SYN: {
          symbol: 'SYN',
          currency: 'USD',
          exchange: 'NMS',
          name: 'Synthetic US equity'
        }
      },
      mapping: [{ data: [{ ticker: 'SYN', figi: 'SYNTHETIC-FIGI' }] }]
    });
    const result = await resolver.resolve(rows, 'user');
    expect(result[0]).toMatchObject({ status: 'CONFIRMATION_REQUIRED' });
    expect(result[0].candidates[0]).toMatchObject({
      symbol: 'SYN',
      currency: 'USD',
      exchange: 'Nasdaq',
      sources: ['OpenFIGI']
    });
    expect(
      fetch.mock.calls.some(
        ([url]) => url === 'https://api.openfigi.com/v3/mapping'
      )
    ).toBe(true);
  });
});
