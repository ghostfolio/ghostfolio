import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { DataProviderService } from '@ghostfolio/api/services/data-provider/data-provider.service';
import { ListingQuote } from '@ghostfolio/api/services/data-provider/interfaces/data-provider.interface';
import { FetchService } from '@ghostfolio/api/services/fetch/fetch.service';
import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import {
  BrokerInstrumentResolution,
  BrokerSourceRow
} from '@ghostfolio/common/interfaces/broker-import.interface';

import { Injectable, Optional } from '@nestjs/common';
import { isISIN } from 'class-validator';

import { parseJustEtfListings } from './published-listings.parser';

interface PublishedListing {
  symbol: string;
  exchange: string;
  currency?: string;
  source: string;
}
interface Evidence {
  listings: PublishedListing[];
  unavailable: boolean;
}
const TIMEOUT = 8000;
const MAX_CANDIDATES = 24;
const MARKETS: Record<string, { code: string; name: string; mic: string }> = {
  MI: { code: 'MIL', name: 'Borsa Italiana', mic: 'XMIL' },
  DE: { code: 'GER', name: 'Xetra', mic: 'XETR' },
  AS: { code: 'AMS', name: 'Euronext Amsterdam', mic: 'XAMS' },
  PA: { code: 'PAR', name: 'Euronext Paris', mic: 'XPAR' },
  L: { code: 'LSE', name: 'London Stock Exchange', mic: 'XLON' },
  SW: { code: 'EBS', name: 'SIX Swiss Exchange', mic: 'XSWX' },
  F: { code: 'FRA', name: 'Frankfurt', mic: 'XFRA' }
};
const PUBLISHED_MARKETS: Record<string, string> = {
  'Borsa Italiana': 'MI',
  XETRA: 'DE',
  Xetra: 'DE',
  'Euronext Amsterdam': 'AS',
  'Euronext Paris': 'PA',
  'London Stock Exchange': 'L',
  'SIX Swiss Exchange': 'SW',
  'Frankfurt Stock Exchange': 'F'
};
const QUOTE_MARKETS: Record<string, { name: string; mic: string }> = {
  MIL: { name: 'Borsa Italiana', mic: 'XMIL' },
  GER: { name: 'Xetra', mic: 'XETR' },
  AMS: { name: 'Euronext Amsterdam', mic: 'XAMS' },
  PAR: { name: 'Euronext Paris', mic: 'XPAR' },
  LSE: { name: 'London Stock Exchange', mic: 'XLON' },
  EBS: { name: 'SIX Swiss Exchange', mic: 'XSWX' },
  FRA: { name: 'Frankfurt', mic: 'XFRA' },
  NMS: { name: 'Nasdaq', mic: 'XNAS' },
  NGM: { name: 'Nasdaq', mic: 'XNAS' },
  NCM: { name: 'Nasdaq', mic: 'XNAS' },
  NYQ: { name: 'NYSE', mic: 'XNYS' },
  PCX: { name: 'NYSE Arca', mic: 'ARCX' }
};
function text(value: string) {
  return value
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#(?:x([0-9a-f]+)|(\d+));/gi, (_, hex, dec) =>
      String.fromCodePoint(
        Math.min(0x10ffff, parseInt(hex ?? dec, hex ? 16 : 10))
      )
    )
    .replace(/\s+/g, ' ')
    .trim();
}
/** Identity is taken from labeled table cells, never an ISIN echoed in a URL or search text. */
export function parseBorsaListing(
  html: string,
  isin: string
): PublishedListing[] {
  const rows = (html.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) ?? []).map((row) =>
    (row.match(/<(?:td|th)\b[^>]*>[\s\S]*?<\/(?:td|th)>/gi) ?? []).map(text)
  );
  const values = (labels: RegExp) =>
    rows
      .filter((row) => row.length >= 2 && labels.test(row[0]))
      .map((row) => row[1]);
  const isins = values(/^(?:Isin Code|ISIN|Codice Isin)$/i),
    tickers = values(/^(?:Alphanumeric Code|Codice Alfanumerico)$/i);
  if (
    isins.length !== 1 ||
    isins[0] !== isin ||
    tickers.length !== 1 ||
    !/^[A-Z0-9][A-Z0-9.-]{0,24}$/.test(tickers[0])
  )
    return [];
  const market = values(/^(?:Market\/Segment|Mercato\/Segmento)$/i);
  if (
    market.length &&
    !/Euronext|Milan|Global Equity|MT[AAH]|GEM|TAH|Trading After/i.test(
      market[0]
    )
  )
    return [];
  return [
    { symbol: tickers[0] + '.MI', exchange: 'MIL', source: 'Borsa Italiana' }
  ];
}
export function parseVerifiedEtfListings(
  html: string,
  isin: string
): PublishedListing[] {
  const tags = (html.match(/<link\b[^>]*>/gi) ?? []).filter((tag) =>
    /\brel=["']canonical["']/i.test(tag)
  );
  if (tags.length !== 1) return [];
  const href = /\bhref=["']([^"']+)["']/i.exec(tags[0])?.[1];
  if (!href) return [];
  let url: URL;
  try {
    url = new URL(href.replace(/&amp;/g, '&'), 'https://www.justetf.com');
  } catch {
    return [];
  }
  if (
    url.hostname !== 'www.justetf.com' ||
    !url.pathname.endsWith('/etf-profile.html') ||
    url.searchParams.get('isin') !== isin
  )
    return [];
  return parseJustEtfListings(html).flatMap((row) => {
    const suffix = PUBLISHED_MARKETS[row.exchange],
      market = MARKETS[suffix];
    if (
      !market ||
      !row.reuters ||
      !row.reuters.toUpperCase().endsWith('.' + suffix) ||
      row.reuters.slice(0, -suffix.length - 1).toUpperCase() !==
        row.ticker.toUpperCase() ||
      !/^[A-Z]{3}$/.test(row.currency)
    )
      return [];
    return [
      {
        symbol: row.reuters.toUpperCase(),
        exchange: market.code,
        currency: row.currency,
        source: 'justETF'
      }
    ];
  });
}
@Injectable()
export class BrokerInstrumentResolver {
  private readonly cache = new Map<
    string,
    { expires: number; value: Promise<unknown> }
  >();
  constructor(
    private readonly prisma: PrismaService,
    private readonly providers: DataProviderService,
    private readonly fetcher: FetchService,
    @Optional() private readonly configuration?: ConfigurationService
  ) {}
  private cached<T>(
    key: string,
    load: () => Promise<T>,
    ttl = 300000
  ): Promise<T> {
    const prior = this.cache.get(key);
    if (prior && prior.expires > Date.now()) return prior.value as Promise<T>;
    if (this.cache.size >= 300)
      this.cache.delete(this.cache.keys().next().value);
    const value = load().catch((error) => {
      this.cache.delete(key);
      throw error;
    });
    this.cache.set(key, { expires: Date.now() + ttl, value });
    return value;
  }
  private async html(url: string): Promise<{ body: string; status: number }> {
    const original = new URL(url);
    let target = original;
    for (let attempt = 0; attempt < 4; attempt++) {
      const response = await this.fetcher.fetch(
        target.toString(),
        {
          signal: AbortSignal.timeout(TIMEOUT),
          redirect: 'manual'
        },
        { allowWebFetch: false }
      );
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get('location');
        if (!location) throw new Error('Invalid provider redirect');
        const next = new URL(location, target);
        if (next.origin !== original.origin)
          throw new Error('Unexpected provider redirect');
        target = next;
        continue;
      }
      if ([404, 410].includes(response.status))
        return { body: '', status: response.status };
      if (!response.ok) throw new Error('Provider unavailable');
      const reader = response.body?.getReader();
      if (!reader) throw new Error('Empty provider response');
      const chunks: Uint8Array[] = [];
      let total = 0;
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        total += part.value.length;
        if (total > 2500000) {
          await reader.cancel();
          throw new Error('Provider response too large');
        }
        chunks.push(part.value);
      }
      return {
        body: Buffer.concat(chunks).toString('utf8'),
        status: response.status
      };
    }
    throw new Error('Too many provider redirects');
  }
  private async published(isin: string, hints: string[]): Promise<Evidence> {
    return this.cached(
      'published:' + isin + ':' + hints.slice().sort().join(','),
      async () => {
        const result: Evidence = { listings: [], unavailable: false };
        const routes = [
          `/borsa/azioni/dati-completi.html?isin=${isin}`,
          `/borsa/etf/scheda/${isin}.html?`,
          `/borsa/etc-etn/scheda/${isin}.html?`,
          `/borsa/azioni/global-equity-market/dati-completi.html?isin=${isin}`,
          `/borsa/azioni/mercato-serale/dati-completi.html?isin=${isin}`
        ];
        for (const route of routes) {
          try {
            const url = new URL('https://www.borsaitaliana.it' + route);
            url.searchParams.set('lang', 'en');
            const page = await this.html(url.toString());
            const rows = parseBorsaListing(page.body, isin);
            result.listings.push(...rows);
            if (rows.some((row) => hints.includes(row.symbol.slice(0, -3))))
              break;
          } catch {
            result.unavailable = true;
            break;
          }
        }
        try {
          const page = await this.html(
            'https://www.justetf.com/it/etf-profile.html?isin=' + isin
          );
          result.listings.push(...parseVerifiedEtfListings(page.body, isin));
        } catch {
          result.unavailable = true;
        }
        if (result.unavailable)
          this.cache.delete(
            'published:' + isin + ':' + hints.slice().sort().join(',')
          );
        return result;
      }
    );
  }
  private async quote(symbol: string): Promise<ListingQuote | undefined> {
    return this.cached('quote:' + symbol, async () => {
      const provider = this.providers.getDataProvider('YAHOO');
      if (!provider.getListingQuote)
        throw new Error('Listing quote unavailable');
      let quote: ListingQuote | undefined;
      try {
        quote = await provider.getListingQuote({
          symbol,
          requestTimeout: TIMEOUT
        });
      } catch (error) {
        if (['NotFoundError', 'BadRequestError'].includes(error?.name))
          return undefined;
        throw error;
      }
      if (
        quote?.symbol.toUpperCase() !== symbol.toUpperCase() ||
        !/^[A-Z]{3}$/.test(quote.currency) ||
        !QUOTE_MARKETS[quote.exchange]
      )
        return undefined;
      const suffix = symbol.includes('.')
        ? symbol.slice(symbol.lastIndexOf('.') + 1)
        : '';
      if (MARKETS[suffix] && MARKETS[suffix].code !== quote.exchange)
        return undefined;
      return quote;
    });
  }
  private async figi(
    isin: string,
    quotes: ListingQuote[]
  ): Promise<PublishedListing[]> {
    if (!quotes.length) return [];
    const key =
      'figi:' +
      isin +
      ':' +
      quotes
        .map((q) => q.symbol + ':' + q.currency)
        .sort()
        .join(',');
    return this.cached(key, async () => {
      const jobs = [
        ...new Map(
          quotes.map((quote) => {
            const market = QUOTE_MARKETS[quote.exchange];
            return [
              market.mic + ':' + quote.currency,
              {
                idType: 'ID_ISIN',
                idValue: isin,
                micCode: market.mic,
                currency: quote.currency
              }
            ];
          })
        ).values()
      ].slice(0, 10);
      const apiKey = this.configuration?.get('API_KEY_OPEN_FIGI');
      const response = await this.fetcher.fetch(
        'https://api.openfigi.com/v3/mapping',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(apiKey ? { 'X-OPENFIGI-APIKEY': apiKey } : {})
          },
          body: JSON.stringify(jobs),
          signal: AbortSignal.timeout(TIMEOUT)
        }
      );
      if (!response.ok) throw new Error('Mapping provider unavailable');
      const data = (await response.json()) as {
        data?: { ticker?: string; figi?: string }[];
        error?: string;
      }[];
      if (
        !Array.isArray(data) ||
        data.length !== jobs.length ||
        data.some((item) => item.error)
      )
        throw new Error('Invalid mapping response');
      return quotes.flatMap((quote) => {
        const market = QUOTE_MARKETS[quote.exchange],
          index = jobs.findIndex(
            (job) =>
              job.micCode === market.mic && job.currency === quote.currency
          );
        const bare = Object.keys(MARKETS).some((suffix) =>
          quote.symbol.endsWith('.' + suffix)
        )
          ? quote.symbol.slice(0, quote.symbol.lastIndexOf('.'))
          : quote.symbol;
        const matches =
          data[index]?.data?.filter(
            (item) => item.ticker === bare && typeof item.figi === 'string'
          ) ?? [];
        return matches.length === 1
          ? [
              {
                symbol: quote.symbol,
                exchange: quote.exchange,
                currency: quote.currency,
                source: 'OpenFIGI'
              }
            ]
          : [];
      });
    });
  }
  async resolve(
    rows: BrokerSourceRow[],
    userId: string,
    choices: Record<string, string> = {}
  ): Promise<BrokerInstrumentResolution[]> {
    const groups = [...new Set(rows.map((row) => row.isin))];
    const profiles = await this.prisma.symbolProfile.findMany({
      where: { isin: { in: groups }, OR: [{ userId: null }, { userId }] }
    });
    const result: BrokerInstrumentResolution[] = new Array(groups.length);
    let cursor = 0;
    const worker = async () => {
      for (;;) {
        const index = cursor++;
        if (index >= groups.length) return;
        const isin = groups[index],
          source = rows.filter((row) => row.isin === isin),
          hints = [
            ...new Set(
              source.map((row) => row.ticker.toUpperCase()).filter(Boolean)
            )
          ],
          currencies = [...new Set(source.map((row) => row.currency))];
        const resolution: BrokerInstrumentResolution = {
          isin,
          name: '',
          status: 'UNRESOLVED',
          reason: 'NO_EVIDENCE',
          affectedOperations: source.length,
          candidates: []
        };
        result[index] = resolution;
        if (!isISIN(isin)) {
          resolution.reason = 'INVALID_ISIN';
          continue;
        }
        let unavailable = false;
        try {
          const evidence = structuredClone(await this.published(isin, hints));
          unavailable = evidence.unavailable;
          const symbols = new Set(evidence.listings.map((row) => row.symbol));
          for (const profile of profiles.filter(
            (profile) => profile.isin === isin && profile.dataSource === 'YAHOO'
          ))
            symbols.add(profile.symbol);
          const choice = choices[isin]?.replace(/^YAHOO:/, '');
          if (choice) symbols.add(choice);
          try {
            const search = await this.cached('search:' + isin, () =>
              this.providers
                .getDataProvider('YAHOO')
                .search({ query: isin, requestTimeout: TIMEOUT })
            );
            if (search.status === 'UNAVAILABLE') {
              unavailable = true;
              this.cache.delete('search:' + isin);
            }
            for (const item of search.items ?? [])
              if (item.dataSource === 'YAHOO') symbols.add(item.symbol);
          } catch {
            unavailable = true;
          }
          const quotes: ListingQuote[] = [];
          for (const symbol of [...symbols].slice(0, MAX_CANDIDATES)) {
            try {
              const quote = await this.quote(symbol);
              if (quote) quotes.push(quote);
            } catch {
              unavailable = true;
            }
          }
          const unverified = quotes.filter(
            (quote) =>
              !evidence.listings.some(
                (listing) =>
                  listing.symbol === quote.symbol &&
                  listing.exchange === quote.exchange &&
                  (!listing.currency || listing.currency === quote.currency)
              )
          );
          if (unverified.length) {
            try {
              evidence.listings.push(...(await this.figi(isin, unverified)));
            } catch {
              unavailable = true;
            }
          }
          let conflict = false;
          for (const quote of quotes) {
            if (
              evidence.listings.some(
                (listing) =>
                  listing.symbol === quote.symbol &&
                  listing.exchange === quote.exchange &&
                  listing.currency &&
                  listing.currency !== quote.currency
              )
            ) {
              conflict = true;
              continue;
            }
            const proof = evidence.listings.filter(
              (listing) =>
                listing.symbol === quote.symbol &&
                listing.exchange === quote.exchange &&
                (!listing.currency || listing.currency === quote.currency)
            );
            if (!proof.length) continue;
            const stored = await this.prisma.symbolProfile.findUnique({
              where: {
                dataSource_symbol: { dataSource: 'YAHOO', symbol: quote.symbol }
              }
            });
            const same = stored ? [stored] : [];
            if (
              same.some(
                (profile) =>
                  (profile.userId && profile.userId !== userId) ||
                  (profile.isin && profile.isin !== isin) ||
                  profile.currency !== quote.currency
              )
            ) {
              conflict = true;
              continue;
            }
            resolution.candidates.push({
              key: 'YAHOO:' + quote.symbol,
              id: same[0]?.id,
              isin,
              symbol: quote.symbol,
              dataSource: 'YAHOO',
              name: quote.name,
              exchange: QUOTE_MARKETS[quote.exchange].name,
              currency: quote.currency,
              sources: [...new Set(proof.map((row) => row.source))],
              assetClass: quote.assetClass,
              assetSubClass: quote.assetSubClass
            });
          }
          resolution.candidates.sort((a, b) => a.key.localeCompare(b.key));
          resolution.name = resolution.candidates[0]?.name ?? '';
          const selected = resolution.candidates.filter(
            (candidate) =>
              choices[isin] === candidate.key ||
              choices[isin] === candidate.symbol
          );
          if (choices[isin] && selected.length === 1) {
            resolution.status = 'CONFIRMED';
            resolution.selected = selected[0].key;
            resolution.reason = 'UNIQUE';
            continue;
          }
          const preferred = resolution.candidates.filter(
            (candidate) =>
              hints.length === 1 &&
              currencies.length === 1 &&
              candidate.currency === currencies[0] &&
              hints[0] ===
                (candidate.symbol.endsWith('.MI') ||
                candidate.symbol.includes('.')
                  ? candidate.symbol.slice(0, candidate.symbol.lastIndexOf('.'))
                  : candidate.symbol)
          );
          if (!choices[isin] && preferred.length === 1 && !unavailable) {
            resolution.status = 'AUTOMATIC';
            resolution.selected = preferred[0].key;
            resolution.reason = 'UNIQUE';
          } else if (resolution.candidates.length) {
            resolution.status = 'CONFIRMATION_REQUIRED';
            resolution.reason = unavailable
              ? 'PROVIDER_UNAVAILABLE'
              : preferred.length > 1
                ? 'MULTIPLE_LISTINGS'
                : 'MARKET_CONFIRMATION';
          } else
            resolution.reason = conflict
              ? 'PROFILE_CONFLICT'
              : unavailable
                ? 'PROVIDER_UNAVAILABLE'
                : 'NO_EVIDENCE';
        } catch {
          resolution.reason = 'PROVIDER_UNAVAILABLE';
        }
      }
    };
    await Promise.all([worker(), worker()]);
    return result;
  }
}
