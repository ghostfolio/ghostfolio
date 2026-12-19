import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import { BrokerImportInput } from '@ghostfolio/common/interfaces/broker-import.interface';

import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { BrokerImportService } from './broker-import.service';

jest.mock('@ghostfolio/api/services/fetch/fetch.service', () => ({
  FetchService: class FetchService {}
}));

const source = readFileSync(
  join(__dirname, '__fixtures__/directa.csv'),
  'utf8'
);
const url = process.env.BROKER_TEST_DATABASE_URL;
const describeDb = url ? describe : describe.skip;
describeDb('Broker import on upstream PostgreSQL', () => {
  let prisma: PrismaService,
    service: BrokerImportService,
    userId: string,
    accountId: string,
    symbol: string,
    profileId: string;
  let quoteCurrency = 'EUR';
  const users: string[] = [],
    profiles: string[] = [];
  const emitter = new EventEmitter2(),
    providers = { validateActivities: jest.fn(async () => ({})) };
  const base = (
    changes: Partial<BrokerImportInput> = {}
  ): BrokerImportInput => ({
    format: 'DIRECTA',
    accountId,
    csv: source,
    symbols: { XX0000000002: symbol },
    useOperationDate: true,
    ...changes
  });
  const user = () => ({ id: userId, subscription: { type: 'Basic' } }) as never;
  beforeAll(async () => {
    const parsed = new URL(url);
    if (
      parsed.hostname !== '127.0.0.1' ||
      !parsed.pathname.startsWith('/broker_test_')
    )
      throw Error('Disposable broker_test_ DB required');
    prisma = new PrismaService(
      new ConfigService({ DATABASE_URL: url, LOG_LEVELS: '[]' })
    );
    await prisma.$connect();
    service = new BrokerImportService(
      prisma,
      {
        resolve: async (rows) =>
          rows.length
            ? [
                {
                  isin: 'XX0000000002',
                  name: 'Synthetic equity',
                  status: 'AUTOMATIC',
                  reason: 'UNIQUE',
                  affectedOperations: rows.length,
                  selected: 'YAHOO:' + symbol,
                  candidates: [
                    {
                      key: 'YAHOO:' + symbol,
                      id: profileId,
                      isin: 'XX0000000002',
                      name: 'Synthetic equity',
                      symbol,
                      dataSource: 'YAHOO',
                      currency: quoteCurrency,
                      exchange: 'Synthetic exchange',
                      sources: ['Synthetic proof']
                    }
                  ]
                }
              ]
            : []
      } as never,
      providers as never,
      emitter
    );
  });
  beforeEach(async () => {
    quoteCurrency = 'EUR';
    providers.validateActivities.mockResolvedValue({});
    userId = randomUUID();
    users.push(userId);
    symbol = 'SYN-' + randomUUID();
    await prisma.user.create({ data: { id: userId } });
    const account = await prisma.account.create({
      data: {
        userId,
        currency: 'EUR',
        name: 'Synthetic broker account',
        balances: { create: { date: new Date('2025-01-01'), value: 123 } }
      }
    });
    accountId = account.id;
    const profile = await prisma.symbolProfile.create({
      data: {
        symbol,
        isin: 'XX0000000002',
        dataSource: 'YAHOO',
        name: 'Synthetic equity',
        currency: 'EUR'
      }
    });
    profileId = profile.id;
    profiles.push(profileId);
  });
  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.symbolProfile.deleteMany({ where: { id: { in: profiles } } });
    await prisma.$disconnect();
  });
  const counts = () =>
    Promise.all([
      prisma.order.count({ where: { userId } }),
      prisma.brokerImportRecord.count({ where: { userId } }),
      prisma.accountBalance.count({ where: { userId } }),
      prisma.symbolProfile.count()
    ]);
  const run = (input: BrokerImportInput, preview = true) =>
    service.run(input, user(), preview, 500);
  async function accepted() {
    const first = await run(base());
    return base({
      excluded: first.operations
        .filter((op) => op.status === 'UNSUPPORTED')
        .map((op) => op.id),
      confirmPartial: true
    });
  }
  async function commit(input: BrokerImportInput) {
    const plan = await run(input);
    expect(plan.errors).toEqual([]);
    await run({ ...input, digest: plan.digest }, false);
    return plan;
  }
  it('marks unsupported tax and cash groups without writes or hiding gross/net amounts', async () => {
    const before = await counts(),
      balance = await prisma.accountBalance.findMany({ where: { userId } });
    const plan = await run(base());
    expect(await counts()).toEqual(before);
    expect(plan.rowsRead).toBe(10);
    expect(plan.operations.find((op) => op.id === 'T002').tax).toBe('0.2');
    expect(plan.errors).toContain('TAX_UNSUPPORTED');
    expect(plan.operations.find((op) => op.kind === 'DIVIDEND')).toMatchObject({
      status: 'UNSUPPORTED',
      gross: '10',
      tax: '2.6',
      net: '7.4'
    });
    expect(plan.operations.find((op) => op.kind === 'SELL').status).toBe(
      'UNSUPPORTED'
    );
    expect(plan.summary.importable).toBe(1);
    expect(await prisma.accountBalance.findMany({ where: { userId } })).toEqual(
      balance
    );
  });
  it('requires explicit partial confirmation and excludes the whole group including tax and commissions', async () => {
    const input = await accepted(),
      notConfirmed = await run({ ...input, confirmPartial: false });
    expect(notConfirmed.errors).toContain('PARTIAL_REQUIRED');
    await expect(
      run(
        { ...input, confirmPartial: false, digest: notConfirmed.digest },
        false
      )
    ).rejects.toThrow();
    const balance = await prisma.accountBalance.findMany({ where: { userId } });
    const plan = await commit(input);
    expect(plan.reconciliation[0].unresolved).toBe('0');
    expect(
      await prisma.order.findMany({
        where: { userId },
        select: { type: true, fee: true, quantity: true, unitPrice: true }
      })
    ).toEqual([{ type: 'BUY', fee: 2, quantity: 10, unitPrice: 10 }]);
    expect(await prisma.brokerImportRecord.count({ where: { userId } })).toBe(
      2
    );
    expect(await prisma.accountBalance.findMany({ where: { userId } })).toEqual(
      balance
    );
  });
  it('preserves source EUR amounts for a verified USD listing using upstream activity currency', async () => {
    quoteCurrency = 'USD';
    await prisma.symbolProfile.update({
      where: { id: profileId },
      data: { currency: 'USD' }
    });
    const input = await accepted();
    await commit(input);
    const order = await prisma.order.findFirst({
      where: { userId },
      include: { SymbolProfile: true }
    });
    expect(order).toMatchObject({
      currency: 'EUR',
      quantity: 10,
      unitPrice: 10,
      fee: 2,
      SymbolProfile: { currency: 'USD' }
    });
    expect((await run(input)).duplicates).toBe(2);
    await prisma.symbolProfile.update({
      where: { id: profileId },
      data: { currency: 'GBP' }
    });
    expect((await run(input)).errors).toContain('CHANGED_IMPORT');
  });
  it('deduplicates repeated files and overlapping periods while retaining distinct source protocols', async () => {
    const input = await accepted();
    await commit(input);
    const before = await counts();
    const again = await run(input);
    expect(again.duplicates).toBe(2);
    expect(again.summary.importable).toBe(0);
    await run({ ...input, digest: again.digest }, false);
    expect(await counts()).toEqual(before);
    const subset = source
      .split('\n')
      .filter((line) => !line.includes(';F001;'))
      .join('\n');
    const preview = await run({ ...input, csv: subset });
    expect(preview.errors).toEqual([]);
    expect(preview.duplicates).toBe(1);
    const trade = source
      .split('\n')
      .find((line) => line.includes(';B001;'))
      .replace(';B001;', ';B002;')
      .replace(';O001', ';O009');
    await commit({ ...input, csv: source + '\n' + trade });
    expect(await prisma.order.count({ where: { userId } })).toBe(2);
  });
  it('ignores an identical repeated source reference without charging its commission twice', async () => {
    const input = await accepted(),
      fee = source.split('\n').find((line) => line.includes(';F001;'));
    const plan = await commit({ ...input, csv: source + '\n' + fee });
    expect(plan.duplicates).toBe(1);
    expect((await prisma.order.findFirst({ where: { userId } })).fee).toBe(2);
  });
  it('serializes competing confirmations and prevents duplicate orders', async () => {
    const input = await accepted(),
      plan = await run(input),
      outcomes = await Promise.allSettled([
        run({ ...input, digest: plan.digest }, false),
        run({ ...input, digest: plan.digest }, false)
      ]);
    expect(outcomes.filter((item) => item.status === 'fulfilled')).toHaveLength(
      1
    );
    expect(await prisma.order.count({ where: { userId } })).toBe(1);
    expect(await prisma.brokerImportRecord.count({ where: { userId } })).toBe(
      2
    );
  });
  it('blocks changed source/output and deleted activity tombstones even when exclusion is requested', async () => {
    const input = await accepted();
    await commit(input);
    expect(
      (await run({ ...input, csv: source.replace(';-100;', ';-101;') })).errors
    ).toContain('CHANGED_IMPORT');
    const order = await prisma.order.findFirst({ where: { userId } });
    await prisma.order.update({ where: { id: order.id }, data: { fee: 3 } });
    expect((await run(input)).errors).toContain('CHANGED_IMPORT');
    await prisma.order.delete({ where: { id: order.id } });
    expect(
      await prisma.brokerImportRecord.count({
        where: { userId, orderId: null }
      })
    ).toBe(2);
    expect(
      (await run({ ...input, excluded: [...input.excluded, 'B001'] })).errors
    ).toContain('CHANGED_IMPORT');
  });
  it('rolls back order and provenance if a later audit write fails', async () => {
    const input = await accepted(),
      plan = await run(input),
      before = await counts(),
      original = prisma.$transaction.bind(prisma);
    let writes = 0;
    const spy = jest.spyOn(prisma, '$transaction').mockImplementationOnce(((
      callback,
      options
    ) =>
      original(
        async (tx) =>
          callback(
            new Proxy(tx, {
              get(target, property) {
                if (property === 'brokerImportRecord')
                  return new Proxy(target.brokerImportRecord, {
                    get(delegate, method) {
                      if (method === 'create')
                        return async (args) => {
                          if (++writes === 2)
                            throw Error('Synthetic persistence failure');
                          return delegate.create(args);
                        };
                      return Reflect.get(delegate, method);
                    }
                  });
                return Reflect.get(target, property);
              }
            })
          ),
        options
      )) as never);
    await expect(run({ ...input, digest: plan.digest }, false)).rejects.toThrow(
      'Synthetic persistence failure'
    );
    spy.mockRestore();
    expect(await counts()).toEqual(before);
  });
  it('keeps other users private profiles out of preview state and fingerprints', async () => {
    const foreignUser = randomUUID();
    users.push(foreignUser);
    await prisma.user.create({ data: { id: foreignUser } });
    const foreign = await prisma.symbolProfile.create({
      data: {
        symbol: randomUUID(),
        isin: 'XX0000000002',
        currency: 'EUR',
        dataSource: 'MANUAL',
        name: 'Synthetic private profile',
        userId: foreignUser
      }
    });
    const input = await accepted(),
      plan = await run(input);
    await prisma.symbolProfile.update({
      where: { id: foreign.id },
      data: { name: 'Updated private profile' }
    });
    await run({ ...input, digest: plan.digest }, false);
    expect(await prisma.order.count({ where: { userId } })).toBe(1);
  });
  it('rejects stale previews and unauthorized accounts and applies configured activity limits', async () => {
    const input = await accepted(),
      plan = await run(input);
    await prisma.account.update({
      where: { id_userId: { id: accountId, userId } },
      data: { name: 'Changed' }
    });
    await expect(run({ ...input, digest: plan.digest }, false)).rejects.toThrow(
      'Preview again'
    );
    await expect(
      service.run(input, { id: randomUUID() } as never, true, 500)
    ).rejects.toThrow();
    expect((await service.run(input, user(), true, 0)).errors).toContain(
      'LIMIT'
    );
  });
  it('keeps a late cost for an imported activity blocked without editing existing data', async () => {
    const input = await accepted(),
      without = {
        ...input,
        csv: source
          .split('\n')
          .filter((line) => !line.includes(';F001;'))
          .join('\n')
      };
    await commit(without);
    const before = await counts();
    expect((await run(input)).errors).toContain('CHANGED_IMPORT');
    expect(await counts()).toEqual(before);
  });
  it('keeps provider validation failures blocked', async () => {
    const input = await accepted();
    providers.validateActivities.mockRejectedValueOnce(
      Error('Provider unavailable')
    );
    expect((await run(input)).errors).toContain('PROVIDER_UNAVAILABLE');
    expect(await prisma.order.count({ where: { userId } })).toBe(0);
  });
});
