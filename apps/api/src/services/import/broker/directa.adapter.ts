import { BrokerSourceRow } from '@ghostfolio/common/interfaces/broker-import.interface';

import { BadRequestException } from '@nestjs/common';
import { Big } from 'big.js';
import { createHash } from 'node:crypto';
import { parse } from 'papaparse';

import { BrokerAdapter } from './broker-adapter';

export const DIRECTA_COLUMNS = [
  'Data operazione',
  'Data valuta',
  'Tipo operazione',
  'Ticker',
  'Isin',
  'Protocollo',
  'Descrizione',
  'Quantità',
  'Importo euro',
  'Importo Divisa',
  'Divisa',
  'Riferimento ordine'
];
export function italiana(value: string): string {
  if (!/^-?(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d+)?$/.test(value))
    throw new BadRequestException('Invalid Italian decimal number.');
  const number = new Big(value.replace(/\./g, '').replace(',', '.'));
  if (number.abs().gte('1e20') || !number.eq(number.round(12, Big.roundDown)))
    throw new BadRequestException(
      'Broker amount exceeds the supported precision.'
    );
  return number.toFixed();
}
function date(value: string) {
  const match = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(value);
  const iso = match ? `${match[3]}-${match[2]}-${match[1]}` : '';
  const parsed = new Date(`${iso}T00:00:00Z`);
  if (
    !iso ||
    !Number.isFinite(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== iso ||
    iso < '1900-01-01'
  )
    throw new BadRequestException('Invalid broker date.');
  return iso;
}
const kinds: Record<string, BrokerSourceRow['kind']> = {
  Acquisto: 'BUY',
  Vendita: 'SELL',
  Commissioni: 'FEE',
  'Incasso dividendi italia': 'DIVIDEND',
  'Incasso dividendi esteri': 'DIVIDEND',
  'Ritenuta dividendi italia': 'TAX',
  'Ritenuta dividendi esteri': 'TAX',
  'Rit. etf': 'TAX',
  'Ritenuta su plusvalenza': 'TAX',
  'Tobin tax italia': 'TAX',
  'Conferimento con bonifico': 'DEPOSIT',
  'Prelievo con bonifico': 'WITHDRAWAL',
  'Bollo portafoglio titoli*': 'EXPENSE',
  'Bollo portafoglio titoli': 'EXPENSE'
};
export class DirectaAdapter implements BrokerAdapter {
  readonly format = 'DIRECTA' as const;
  incomeGroup(row: BrokerSourceRow): string | undefined {
    if (
      ['Incasso dividendi italia', 'Ritenuta dividendi italia'].includes(
        row.sourceType
      )
    )
      return 'DOMESTIC_DIVIDEND';
    if (
      ['Incasso dividendi esteri', 'Ritenuta dividendi esteri'].includes(
        row.sourceType
      )
    )
      return 'FOREIGN_DIVIDEND';
    return undefined;
  }
  recognizes(csv: string) {
    return (
      csv.includes('Data operazione;Data valuta;Tipo operazione;') ||
      csv.includes('"Data operazione";"Data valuta";"Tipo operazione"')
    );
  }
  parse(csv: string) {
    if (
      typeof csv !== 'string' ||
      Buffer.byteLength(csv, 'utf8') > 2_000_000 ||
      csv.includes('\uFFFD') ||
      csv.includes('\0')
    )
      throw new BadRequestException('Use a UTF-8 CSV under 2 MB.');
    const parsed = parse<string[]>(csv.replace(/^\uFEFF/, ''), {
      delimiter: ';',
      skipEmptyLines: false,
      dynamicTyping: false
    });
    if (parsed.errors.length)
      throw new BadRequestException('Invalid Directa CSV quoting.');
    const header = parsed.data.findIndex(
      (r) => r[0]?.trim() === 'Data operazione'
    );
    if (
      header < 0 ||
      header > 30 ||
      parsed.data[header].length !== DIRECTA_COLUMNS.length ||
      parsed.data[header].some((v, i) => v.trim() !== DIRECTA_COLUMNS[i])
    )
      throw new BadRequestException('Unsupported Directa columns.');
    const account = parsed.data
      .slice(0, header)
      .flat()
      .map((c) => /^Conto\s*:\s*([A-Z0-9-]+)/i.exec(c.trim())?.[1])
      .filter(Boolean);
    if (account.length !== 1)
      throw new BadRequestException(
        'A single Directa source account is required in the file metadata.'
      );
    const data = parsed.data
      .slice(header + 1)
      .map((r, i) => ({ r, line: header + i + 2 }))
      .filter(({ r }) => r.some((c) => c.trim()));
    if (!data.length || data.length > 5000)
      throw new BadRequestException('Import between 1 and 5000 rows.');
    const rows: BrokerSourceRow[] = data.map(({ r, line }, i) => {
      if (r.length !== DIRECTA_COLUMNS.length || r.some((c) => c.length > 1000))
        throw new BadRequestException(
          `Invalid structure at data row ${i + 1}.`
        );
      const [
        operationDate,
        valueDate,
        sourceType,
        ticker,
        isin,
        rawProtocol,
        ,
        quantity,
        amount,
        originalAmount,
        currency,
        reference
      ] = r.map((c) => c.trim());
      const hasProtocol = !!rawProtocol && rawProtocol !== '0';
      const hasOrder = !['', '0', '-'].includes(reference);
      if (
        (!hasProtocol && !hasOrder) ||
        rawProtocol.length > 128 ||
        reference.length > 128
      )
        throw new BadRequestException(
          `Missing or invalid broker identity at data row ${i + 1}.`
        );
      // Trade exports omit Protocollo. The order reference and component role,
      // not the row amount/hash, identify that broker record.
      const role = ['Acquisto', 'Vendita'].includes(sourceType)
        ? 'TRADE'
        : sourceType;
      const protocol = hasProtocol
        ? rawProtocol
        : `order:${createHash('sha256')
            .update(JSON.stringify([reference, role]))
            .digest('hex')}`;
      return {
        line,
        operationDate: date(operationDate),
        valueDate: date(valueDate),
        attachment:
          sourceType === 'Commissioni'
            ? 'TRADE'
            : sourceType.startsWith('Ritenuta dividendi')
              ? 'DIVIDEND'
              : sourceType === 'Rit. etf'
                ? 'SALE'
                : sourceType === 'Tobin tax italia' &&
                    !['', '0', '-'].includes(reference)
                  ? 'TRADE'
                  : 'NONE',
        sourceType,
        ticker,
        isin: isin.toUpperCase(),
        protocol,
        identitySource: hasProtocol ? 'PROTOCOL' : 'ORDER_REFERENCE',
        orderIdentity: hasOrder
          ? createHash('sha256')
              .update(
                JSON.stringify([account[0].toUpperCase(), reference, role])
              )
              .digest('hex')
          : '',
        quantity: italiana(quantity),
        amount: italiana(amount),
        originalAmount: italiana(originalAmount),
        currency,
        orderReference: ['', '0', '-'].includes(reference) ? '' : reference,
        kind: kinds[sourceType] ?? 'UNSUPPORTED'
      };
    });
    const references = rows
      .filter((row) => row.identitySource === 'ORDER_REFERENCE')
      .map((row) => row.protocol);
    if (new Set(references).size !== references.length)
      throw new BadRequestException(
        'Multiple executions share an order reference and component role. Their identities are ambiguous; automatic import is blocked.'
      );
    const ascending = rows.every(
      (row, index) =>
        !index || rows[index - 1].operationDate <= row.operationDate
    );
    const descending = rows.every(
      (row, index) =>
        !index || rows[index - 1].operationDate >= row.operationDate
    );
    const ordering =
      ascending && !descending
        ? ('ASCENDING' as const)
        : descending && !ascending
          ? ('DESCENDING' as const)
          : ('UNSPECIFIED' as const);
    return { sourceAccount: account[0].toUpperCase(), rows, ordering };
  }
}
