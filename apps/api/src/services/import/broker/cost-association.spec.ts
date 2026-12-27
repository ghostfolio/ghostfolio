import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { automaticallyMatchesCost, compatibleCost } from './cost-association';
import { DirectaAdapter } from './directa.adapter';

const adapter = new DirectaAdapter();
const rows = adapter.parse(
  readFileSync(join(__dirname, '__fixtures__/directa.csv'), 'utf8')
).rows;
const dividend = rows.find((row) => row.kind === 'DIVIDEND'),
  tax = rows.find((row) => row.attachment === 'DIVIDEND');
describe('Compound withholding identity', () => {
  it('matches only the complete income identity, never adjacency or date alone', () => {
    expect(automaticallyMatchesCost(tax, dividend, adapter)).toBe(true);
    for (const change of [
      { isin: 'XX0000000010' },
      { isin: '' },
      { currency: 'USD' },
      { valueDate: '2026-01-04' },
      { operationDate: '2026-01-04' },
      { amount: '-11' },
      { amount: '1' },
      { sourceType: 'Ritenuta dividendi italia' },
      { orderReference: 'UNRELATED' }
    ])
      expect(compatibleCost({ ...tax, ...change }, dividend, adapter)).toBe(
        false
      );
  });
  it('requires stable references for automatic trade costs', () => {
    const fee = rows.find((row) => row.kind === 'FEE'),
      buy = rows.find((row) => row.kind === 'BUY');
    expect(automaticallyMatchesCost(fee, buy, adapter)).toBe(true);
    expect(compatibleCost({ ...fee, orderReference: '' }, buy, adapter)).toBe(
      true
    );
    expect(
      automaticallyMatchesCost({ ...fee, orderReference: '' }, buy, adapter)
    ).toBe(false);
  });
  it('separates domestic and foreign dividends on the same date regardless of row order', () => {
    const source = adapter.parse(
      readFileSync(
        join(__dirname, '__fixtures__/directa-dividends.csv'),
        'utf8'
      )
    ).rows;
    const incomes = source.filter((row) => row.kind === 'DIVIDEND'),
      withholdings = source.filter((row) => row.kind === 'TAX');
    expect(
      withholdings.map((cost) =>
        incomes
          .filter((income) => automaticallyMatchesCost(cost, income, adapter))
          .map((income) => income.protocol)
      )
    ).toEqual([['INC-FOR'], ['INC-DOM']]);
    expect(
      withholdings.map((cost) =>
        incomes.filter((income) =>
          automaticallyMatchesCost({ ...cost, isin: '' }, income, adapter)
        )
      )
    ).toEqual([[], []]);
  });
});
