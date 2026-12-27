import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { DirectaAdapter, italiana } from './directa.adapter';

const csv = readFileSync(join(__dirname, '__fixtures__/directa.csv'), 'utf8');
describe('Directa adapter', () => {
  const adapter = new DirectaAdapter();
  it('reads BOM, metadata, dates, zero dividend quantity, signed cents and order references', () => {
    const result = adapter.parse(csv);
    expect(adapter.recognizes(csv)).toBe(true);
    expect(result.sourceAccount).toBe('SYNTHETIC');
    expect(result.rows).toHaveLength(10);
    expect(result.rows[1]).toMatchObject({
      line: 6,
      kind: 'BUY',
      quantity: '10',
      amount: '-100',
      operationDate: '2026-01-02',
      valueDate: '2026-01-05',
      orderReference: 'O001'
    });
    expect(result.rows[4]).toMatchObject({
      kind: 'TAX',
      amount: '-2.6',
      orderReference: ''
    });
  });
  it.each(['-1.234,56', '0', '12,345'])(
    'parses an Italian number %s',
    (value) => expect(() => italiana(value)).not.toThrow()
  );
  it.each(['1,234.56', '1.23', '1e3', '1 000', 'NaN', '', ',5', '-'])(
    'rejects malformed number %s',
    (value) => expect(() => italiana(value)).toThrow()
  );
  it('rejects missing, extra and duplicate columns, malformed dates, invalid encoding and oversized input', () => {
    for (const data of [
      csv.replace('Protocollo;', ';'),
      csv.replace('Protocollo;', 'Protocollo;Extra;'),
      csv.replace('02-01-2026', '31-02-2026'),
      csv.replace('Conto : SYNTHETIC', 'Account'),
      csv + '\uFFFD',
      'x'.repeat(2_000_001)
    ])
      expect(() => adapter.parse(data)).toThrow();
  });
  it('requires an explicit recognized format and preserves unknown operation types', () => {
    expect(adapter.recognizes('Date,Type,Symbol')).toBe(false);
    expect(
      adapter.parse(
        csv.replace(';Bollo portafoglio titoli*;', ';Unknown event;')
      ).rows[6].kind
    ).toBe('UNSUPPORTED');
  });
  it('localizes both source-menu entries in every supported locale', () => {
    const directory = join(__dirname, '../../../../../client/src/locales');
    const files = readdirSync(directory).filter((name) =>
      /^messages\..+\.xlf$/.test(name)
    );
    expect(files.length).toBe(13);
    for (const file of files) {
      const text = readFileSync(join(directory, file), 'utf8');
      for (const id of [
        'brokerUpstream_fromGhostfolio',
        'brokerUpstream_fromDirecta',
        'brokerUpstream_sourceMenu'
      ])
        expect(text).toMatch(
          new RegExp('id="' + id + '"[\\s\\S]*?<target[^>]*>[^<]+</target>')
        );
    }
  });

  it('uses the order reference when Directa omits trade protocols and blocks indistinguishable executions', () => {
    const data = csv.replace(';B001;', ';;').replace(';F001;', ';;');
    const rows = adapter.parse(data).rows;
    expect(rows[1].identitySource).toBe('ORDER_REFERENCE');
    expect(rows[1].protocol).toMatch(/^order:/);
    expect(rows[1].protocol).not.toBe(rows[2].protocol);
    expect(
      adapter.parse(data.replace(';-100;', ';-101;')).rows[1].protocol
    ).toBe(rows[1].protocol);
    const trade = data.split('\n').find((line) => line.includes(';Acquisto;'));
    expect(() => adapter.parse(data + '\n' + trade)).toThrow('ambiguous');
  });
});
