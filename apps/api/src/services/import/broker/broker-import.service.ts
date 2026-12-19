import { AssetProfileChangedEvent } from '@ghostfolio/api/events/asset-profile-changed.event';
import { PortfolioChangedEvent } from '@ghostfolio/api/events/portfolio-changed.event';
import { getTagsWithDraftTag } from '@ghostfolio/api/helper/activity.helper';
import { DataProviderService } from '@ghostfolio/api/services/data-provider/data-provider.service';
import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import { DataGatheringService } from '@ghostfolio/api/services/queues/data-gathering/data-gathering.service';
import {
  TAG_ID_DRAFT,
  DATA_GATHERING_QUEUE_PRIORITY_HIGH
} from '@ghostfolio/common/config';
import {
  BrokerSourceRow,
  BrokerImportInput,
  BrokerImportPreview,
  BrokerPlannedOperation,
  BrokerDiagnosticCode,
  BrokerListingCandidate
} from '@ghostfolio/common/interfaces/broker-import.interface';
import { UserWithSettings } from '@ghostfolio/common/types';

import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Prisma } from '@prisma/client';
import { Big } from 'big.js';
import { createHash } from 'node:crypto';

import { BrokerAdapter } from './broker-adapter';
import { BrokerInstrumentResolver } from './broker-instrument-resolver.service';
import { automaticallyMatchesCost, compatibleCost } from './cost-association';
import { DirectaAdapter } from './directa.adapter';

export const brokerHash = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const brokerOutputFingerprint = (order: {
  date: Date;
  type: string;
  quantity: number;
  unitPrice: number;
  fee: number;
  currency: string | null;
  accountId: string | null;
  symbolProfileId: string;
  SymbolProfile: {
    symbol: string;
    dataSource: string;
    currency: string;
    isin: string | null;
  };
}) =>
  brokerHash({
    date: order.date.toISOString(),
    type: order.type,
    quantity: order.quantity,
    unitPrice: order.unitPrice,
    fee: order.fee,
    currency: order.currency ?? order.SymbolProfile.currency,
    accountId: order.accountId,
    symbolProfileId: order.symbolProfileId,
    asset: {
      symbol: order.SymbolProfile.symbol,
      dataSource: order.SymbolProfile.dataSource,
      isin: order.SymbolProfile.isin,
      currency: order.SymbolProfile.currency
    }
  });
interface Group {
  primary: BrokerSourceRow;
  rows: BrokerSourceRow[];
  fee: Big;
  tax: Big;
  net: Big;
  issues: Set<BrokerDiagnosticCode>;
  profile?: BrokerListingCandidate;
}
@Injectable()
export class BrokerImportService {
  private readonly adapters: BrokerAdapter[] = [new DirectaAdapter()];
  constructor(
    private readonly prisma: PrismaService,
    private readonly resolver: BrokerInstrumentResolver,
    private readonly providers: DataProviderService,
    private readonly emitter: EventEmitter2,
    @Optional() private readonly gathering?: DataGatheringService
  ) {}
  async run(
    input: BrokerImportInput,
    user: UserWithSettings,
    preview: boolean,
    maxActivitiesToImport: number
  ): Promise<BrokerImportPreview> {
    const userId = user.id;
    const adapter = this.adapters.find((item) => item.format === input.format);
    if (!adapter?.recognizes(input.csv))
      throw new BadRequestException('Invalid broker format.');
    for (const map of [input.symbols, input.links])
      if (
        map &&
        (typeof map !== 'object' ||
          Array.isArray(map) ||
          Object.keys(map).length > 5000 ||
          Object.entries(map).some(
            ([key, value]) =>
              key.length > 128 ||
              typeof value !== 'string' ||
              value.length > 128
          ))
      )
        throw new BadRequestException('Invalid broker choices.');
    if (
      input.excluded &&
      (!Array.isArray(input.excluded) ||
        input.excluded.length > 5000 ||
        input.excluded.some((id) => typeof id !== 'string' || id.length > 128))
    )
      throw new BadRequestException('Invalid exclusions.');
    const scope = { accountId: input.accountId, userId };
    if (
      !(await this.prisma.account.findUnique({
        where: { id_userId: { id: input.accountId, userId } }
      }))
    )
      throw new NotFoundException();
    const parsed = adapter.parse(input.csv),
      excluded = new Set(input.excluded ?? []),
      unique: BrokerSourceRow[] = [],
      seen = new Map<string, string>();
    const key = (row: BrokerSourceRow) =>
      brokerHash([input.format, parsed.sourceAccount, row.protocol]);
    const fingerprint = (row: BrokerSourceRow) =>
      brokerHash(
        Object.fromEntries(
          Object.entries(row).filter(([name]) => name !== 'line')
        )
      );
    let conflictingSource = false;
    for (const row of parsed.rows) {
      const old = seen.get(key(row));
      if (old && old !== fingerprint(row)) conflictingSource = true;
      if (!old) unique.push(row);
      seen.set(key(row), fingerprint(row));
    }
    if (
      Object.keys(input.symbols ?? {}).some(
        (isin) => !unique.some((row) => row.isin === isin)
      )
    )
      throw new BadRequestException('Unknown instrument choice.');
    const groups: Group[] = unique
      .filter((row) => row.attachment === 'NONE')
      .map((primary) => ({
        primary,
        rows: [primary],
        fee: new Big(0),
        tax: new Big(0),
        net: new Big(primary.amount),
        issues: new Set(
          ['BUY', 'SELL', 'DIVIDEND'].includes(primary.kind)
            ? []
            : ['UNSUPPORTED']
        )
      }));
    const associations: BrokerImportPreview['costAssociations'] = [];
    for (const row of unique.filter((row) => row.attachment !== 'NONE')) {
      const candidates = groups.filter((group) =>
        compatibleCost(row, group.primary, adapter)
      );
      const explicit = input.links?.[row.protocol];
      const matches = explicit
        ? candidates.filter((group) => group.primary.protocol === explicit)
        : candidates.filter((group) =>
            automaticallyMatchesCost(row, group.primary, adapter)
          );
      const association = {
        sourceId: row.protocol,
        line: row.line,
        kind: row.kind as 'FEE' | 'TAX',
        status:
          matches.length === 1
            ? explicit
              ? ('CONFIRMED' as const)
              : ('AUTOMATIC' as const)
            : candidates.length
              ? ('CONFIRMATION_REQUIRED' as const)
              : ('UNRESOLVED' as const),
        targetId:
          matches.length === 1 ? matches[0].primary.protocol : undefined,
        candidates: candidates.map((group) => ({
          id: group.primary.protocol,
          line: group.primary.line,
          isin: group.primary.isin,
          kind: group.primary.kind,
          date: group.primary.operationDate,
          gross: group.primary.amount
        }))
      };
      associations.push(association);
      if (matches.length === 1) {
        const group = matches[0];
        group.rows.push(row);
        group[row.kind === 'FEE' ? 'fee' : 'tax'] = group[
          row.kind === 'FEE' ? 'fee' : 'tax'
        ].minus(row.amount);
        group.net = group.net.plus(row.amount);
        if (row.kind === 'TAX') group.issues.add('TAX_UNSUPPORTED');
      } else {
        // Never allow a plausible gross income/trade to escape an unassociated cost.
        const related = groups.filter(
          (group) =>
            ['BUY', 'SELL', 'DIVIDEND'].includes(group.primary.kind) &&
            group.primary.operationDate === row.operationDate &&
            (!row.isin || group.primary.isin === row.isin) &&
            (row.attachment === 'DIVIDEND'
              ? group.primary.kind === 'DIVIDEND'
              : row.attachment === 'SALE'
                ? group.primary.kind === 'SELL'
                : ['BUY', 'SELL'].includes(group.primary.kind))
        );
        for (const group of related)
          group.issues.add(
            row.kind === 'TAX' ? 'TAX_UNSUPPORTED' : 'COST_ASSOCIATION'
          );
        groups.push({
          primary: row,
          rows: [row],
          fee: new Big(0),
          tax: new Big(0),
          net: new Big(row.amount),
          issues: new Set([
            row.kind === 'TAX' ? 'TAX_UNSUPPORTED' : 'COST_ASSOCIATION'
          ])
        });
      }
    }
    if (
      [...excluded].some(
        (id) => !groups.some((group) => group.primary.protocol === id)
      ) ||
      Object.keys(input.links ?? {}).some(
        (id) =>
          !unique.some(
            (row) => row.protocol === id && row.attachment !== 'NONE'
          )
      )
    )
      throw new BadRequestException('Unknown operation choice.');
    for (const group of groups) {
      if (
        !Number.isFinite(group.fee.toNumber()) ||
        !new Big(group.fee.toNumber()).eq(group.fee)
      )
        group.issues.add('INVALID_SOURCE');
      const row = group.primary,
        amount = new Big(row.amount),
        quantity = new Big(row.quantity);
      if (
        row.currency !== 'EUR' ||
        !new Big(row.originalAmount).eq(0) ||
        row.operationDate < '1970-01-02' ||
        (['BUY', 'SELL'].includes(row.kind) &&
          (!quantity.gt(0) ||
            (row.kind === 'BUY' ? !amount.lt(0) : !amount.gt(0)))) ||
        (row.kind === 'DIVIDEND' && !amount.gt(0)) ||
        group.fee.lt(0)
      )
        group.issues.add('INVALID_SOURCE');
      if (['BUY', 'SELL', 'DIVIDEND'].includes(row.kind)) {
        const q = row.kind === 'DIVIDEND' ? 1 : quantity.toNumber();
        if (!Number.isFinite(q) || q <= 0) {
          group.issues.add('INVALID_SOURCE');
          continue;
        }
        const price = amount.abs().div(q).toNumber();
        if (
          !Number.isFinite(q) ||
          !Number.isFinite(price) ||
          !new Big(price).mul(q).round(2).eq(amount.abs()) ||
          (!new Big(q).eq(quantity) && row.kind !== 'DIVIDEND')
        )
          group.issues.add('INVALID_SOURCE');
      }
    }
    const previous = await this.prisma.brokerImportRecord.findMany({
      where: scope
    });
    const needingResolution = groups
      .filter(
        (group) =>
          !group.issues.size &&
          !excluded.has(group.primary.protocol) &&
          !previous.some((record) => record.key === key(group.primary))
      )
      .map((group) => group.primary);
    const instruments = await this.resolver.resolve(
      needingResolution,
      userId,
      input.symbols ?? {}
    );
    for (const group of groups.filter(
      (group) => !group.issues.size && !excluded.has(group.primary.protocol)
    )) {
      const item = instruments.find((item) => item.isin === group.primary.isin);
      const candidate = item?.candidates.find(
        (candidate) => candidate.key === item.selected
      );
      if (candidate) {
        group.profile = candidate;
      } else if (!previous.some((record) => record.key === key(group.primary)))
        group.issues.add(
          item?.status === 'CONFIRMATION_REQUIRED'
            ? 'INSTRUMENT_CHOICE'
            : item?.reason === 'PROVIDER_UNAVAILABLE'
              ? 'PROVIDER_UNAVAILABLE'
              : 'INSTRUMENT_UNRESOLVED'
        );
    }
    const toValidate = groups.filter(
      (group) =>
        !group.issues.size &&
        !!group.profile &&
        !excluded.has(group.primary.protocol)
    );
    let providerFailure = false;
    try {
      if (toValidate.length && toValidate.length <= maxActivitiesToImport)
        await this.providers.validateActivities({
          activitiesDto: toValidate.map((group) => ({
            accountId: input.accountId,
            currency: group.primary.currency,
            dataSource: group.profile.dataSource,
            symbol: group.profile.symbol,
            date: group.primary.operationDate + 'T00:00:00.000Z',
            type: group.primary.kind as 'BUY' | 'SELL' | 'DIVIDEND',
            quantity:
              group.primary.kind === 'DIVIDEND'
                ? 1
                : Number(group.primary.quantity),
            unitPrice: new Big(group.primary.amount)
              .abs()
              .div(
                group.primary.kind === 'DIVIDEND' ? 1 : group.primary.quantity
              )
              .toNumber(),
            fee: group.fee.toNumber()
          })),
          maxActivitiesToImport,
          subscription: user.subscription,
          userId
        });
    } catch {
      providerFailure = true;
    }
    groups.sort(
      (a, b) =>
        a.primary.operationDate.localeCompare(b.primary.operationDate) ||
        a.primary.line - b.primary.line
    );
    const result = await this.prisma
      .$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT "id" FROM "Account" WHERE "id"=${input.accountId} AND "userId"=${userId} FOR UPDATE`;
          const account = await tx.account.findUnique({
            where: { id_userId: { id: input.accountId, userId } }
          });
          if (!account) throw new NotFoundException();
          const records = await tx.brokerImportRecord.findMany({
              where: scope,
              orderBy: { key: 'asc' }
            }),
            orders = await tx.order.findMany({
              where: scope,
              include: { SymbolProfile: true },
              orderBy: { id: 'asc' }
            });
          const profiles = await tx.symbolProfile.findMany({
            where: {
              AND: [
                { OR: [{ userId: null }, { userId }] },
                {
                  OR: [
                    {
                      isin: {
                        in: unique.map((row) => row.isin).filter(Boolean)
                      }
                    },
                    {
                      symbol: {
                        in: toValidate.map((group) => group.profile.symbol)
                      }
                    }
                  ]
                }
              ]
            },
            orderBy: { id: 'asc' }
          });
          const statuses = new Map<Group, BrokerPlannedOperation['status']>();
          const errors = new Set<BrokerDiagnosticCode>();
          if (conflictingSource) errors.add('CHANGED_IMPORT');
          if (!input.useOperationDate) errors.add('DATE_POLICY');
          if (providerFailure) errors.add('PROVIDER_UNAVAILABLE');
          for (const group of groups) {
            const matching = group.rows.map((row) =>
              records.find((record) => record.key === key(row))
            );
            const hasPrior = matching.some(Boolean);
            const alias = group.rows.some(
              (row) =>
                row.orderIdentity &&
                records.some(
                  (record) =>
                    record.sourceIdentity ===
                      brokerHash([input.format, row.orderIdentity]) &&
                    record.key !== key(row) &&
                    (record.details as { identitySource?: string })
                      .identitySource !== row.identitySource
                )
            );
            if (alias) group.issues.add('CHANGED_IMPORT');
            if (hasPrior) {
              const intact = matching.every((record, i) => {
                const order = orders.find(
                  (order) => order.id === record?.orderId
                );
                return (
                  record?.fingerprint === fingerprint(group.rows[i]) &&
                  order &&
                  record.outputFingerprint === brokerOutputFingerprint(order)
                );
              });
              if (!intact) group.issues.add('CHANGED_IMPORT');
              else statuses.set(group, 'DUPLICATE');
            }
            if (group.profile) {
              const candidate = group.profile,
                current = profiles.find(
                  (profile) =>
                    profile.dataSource === candidate.dataSource &&
                    profile.symbol === candidate.symbol
                );
              if (
                (current &&
                  ((current.userId && current.userId !== userId) ||
                    (current.isin && current.isin !== candidate.isin) ||
                    current.currency !== candidate.currency)) ||
                (candidate.id && current?.id !== candidate.id)
              )
                group.issues.add('PROFILE_CONFLICT');
              const quantity =
                group.primary.kind === 'DIVIDEND'
                  ? 1
                  : Number(group.primary.quantity);
              if (
                orders.some(
                  (order) =>
                    order.SymbolProfile.dataSource === candidate.dataSource &&
                    order.SymbolProfile.symbol === candidate.symbol &&
                    order.type === group.primary.kind &&
                    order.date.toISOString().slice(0, 10) ===
                      group.primary.operationDate &&
                    order.quantity === quantity &&
                    new Big(order.unitPrice)
                      .mul(quantity)
                      .minus(new Big(group.primary.amount).abs())
                      .abs()
                      .lt('0.005') &&
                    !records.some((record) => record.orderId === order.id)
                )
              )
                group.issues.add('EXISTING_RECORD');
            }
            if (group.issues.has('CHANGED_IMPORT')) {
              statuses.set(group, 'BLOCKED');
              errors.add('CHANGED_IMPORT');
              continue;
            }
            if (statuses.has(group)) continue;
            if (excluded.has(group.primary.protocol))
              statuses.set(group, 'EXCLUDED');
            else if (
              group.issues.has('UNSUPPORTED') ||
              group.issues.has('TAX_UNSUPPORTED')
            ) {
              statuses.set(group, 'UNSUPPORTED');
              errors.add(
                group.issues.has('TAX_UNSUPPORTED')
                  ? 'TAX_UNSUPPORTED'
                  : 'UNSUPPORTED'
              );
            } else if (group.issues.size) {
              statuses.set(group, 'BLOCKED');
              for (const code of group.issues) errors.add(code);
            } else statuses.set(group, 'IMPORTABLE');
          }
          const importable = groups.filter(
            (group) => statuses.get(group) === 'IMPORTABLE'
          );
          if (importable.length > maxActivitiesToImport) errors.add('LIMIT');
          if (
            groups.some((group) => statuses.get(group) === 'EXCLUDED') &&
            !input.confirmPartial
          )
            errors.add('PARTIAL_REQUIRED');
          const displaySeen = new Set<string>();
          const plan: BrokerImportPreview = {
            format: input.format,
            digest: '',
            rowsRead: parsed.rows.length,
            duplicates:
              parsed.rows.length -
              unique.length +
              unique.filter((row) => {
                const group = groups.find((group) =>
                  group.rows.some((source) => source.protocol === row.protocol)
                );
                return statuses.get(group) === 'DUPLICATE';
              }).length,
            instruments,
            costAssociations: associations,
            operations: groups.map((group) => ({
              id: group.primary.protocol,
              lines: group.rows.map((row) => row.line),
              date: group.primary.operationDate,
              valueDates: group.rows.map((row) => row.valueDate),
              kind: group.primary.kind,
              isin: group.primary.isin,
              symbol: group.profile?.symbol,
              gross: group.primary.amount,
              fee: group.fee.toFixed(),
              tax: (group.primary.kind === 'TAX'
                ? group.tax.plus(new Big(group.primary.amount).abs())
                : group.tax
              ).toFixed(),
              net: group.net.toFixed(),
              status: statuses.get(group),
              diagnostics: [...group.issues]
            })),
            rows: parsed.rows.map((row) => {
              const identity = key(row),
                repeat = displaySeen.has(identity);
              displaySeen.add(identity);
              return {
                ...row,
                status: repeat
                  ? 'DUPLICATE'
                  : statuses.get(
                      groups.find((group) =>
                        group.rows.some(
                          (source) => source.protocol === row.protocol
                        )
                      )
                    )
              };
            }),
            errors: [...errors],
            reconciliation: [],
            summary: {
              recognized: unique.filter((row) => row.kind !== 'UNSUPPORTED')
                .length,
              importable: importable.length,
              blocked: groups.filter(
                (group) => statuses.get(group) === 'BLOCKED'
              ).length,
              unsupported: groups.filter(
                (group) => statuses.get(group) === 'UNSUPPORTED'
              ).length,
              excluded: groups.filter(
                (group) => statuses.get(group) === 'EXCLUDED'
              ).length,
              automatic: instruments.filter(
                (item) => item.status === 'AUTOMATIC'
              ).length,
              confirmed: instruments.filter(
                (item) => item.status === 'CONFIRMED'
              ).length,
              needsConfirmation: instruments.filter(
                (item) => item.status === 'CONFIRMATION_REQUIRED'
              ).length,
              unresolvable: instruments.filter(
                (item) => item.status === 'UNRESOLVED'
              ).length
            }
          };
          for (const currency of [
            ...new Set(unique.map((row) => row.currency))
          ]) {
            const sum = (status?: BrokerPlannedOperation['status']) =>
              unique
                .filter(
                  (row) =>
                    row.currency === currency &&
                    (!status ||
                      statuses.get(
                        groups.find((group) =>
                          group.rows.some(
                            (source) => source.protocol === row.protocol
                          )
                        )
                      ) === status)
                )
                .reduce((sum, row) => sum.plus(row.amount), new Big(0));
            const source = sum(),
              imported = sum('IMPORTABLE'),
              duplicates = sum('DUPLICATE'),
              omitted = sum('EXCLUDED');
            plan.reconciliation.push({
              currency,
              source: source.toFixed(),
              imported: imported.toFixed(),
              duplicates: duplicates.toFixed(),
              excluded: omitted.toFixed(),
              unresolved: source
                .minus(imported)
                .minus(duplicates)
                .minus(omitted)
                .toFixed()
            });
          }
          plan.digest = brokerHash({
            input: { ...input, digest: undefined },
            account,
            orders,
            profiles,
            records,
            instruments,
            operations: plan.operations,
            maxActivitiesToImport
          });
          if (preview) return plan;
          if (input.digest !== plan.digest)
            throw new ConflictException('Preview again.');
          if (errors.size)
            throw new BadRequestException('Unresolved broker preview.');
          const draftTag = await tx.tag.findUnique({
            where: { id: TAG_ID_DRAFT }
          });
          for (const group of importable) {
            const profile = group.profile;
            const stored = await tx.symbolProfile.upsert({
              where: {
                dataSource_symbol: {
                  dataSource: profile.dataSource,
                  symbol: profile.symbol
                }
              },
              create: {
                symbol: profile.symbol,
                dataSource: profile.dataSource,
                isin: profile.isin,
                name: profile.name,
                currency: profile.currency,
                assetClass: profile.assetClass,
                assetSubClass: profile.assetSubClass
              },
              update: {}
            });
            if (
              (stored.userId && stored.userId !== userId) ||
              (stored.isin && stored.isin !== profile.isin) ||
              stored.currency !== profile.currency
            )
              throw new ConflictException('Instrument changed.');
            if (!stored.isin)
              await tx.symbolProfile.update({
                where: { id: stored.id },
                data: { isin: profile.isin }
              });
            const date = new Date(
                group.primary.operationDate + 'T00:00:00.000Z'
              ),
              type = group.primary.kind as 'BUY' | 'SELL' | 'DIVIDEND';
            const tags = getTagsWithDraftTag({
              date,
              type,
              tags: [],
              draftTag: { id: TAG_ID_DRAFT }
            });
            if (tags.length && !draftTag)
              throw new ConflictException('Draft tag unavailable.');
            const quantity =
              type === 'DIVIDEND' ? 1 : Number(group.primary.quantity);
            const order = await tx.order.create({
              data: {
                userId,
                accountUserId: userId,
                accountId: input.accountId,
                symbolProfileId: stored.id,
                currency:
                  group.primary.currency === stored.currency
                    ? null
                    : group.primary.currency,
                date,
                type,
                quantity,
                unitPrice: new Big(group.primary.amount)
                  .abs()
                  .div(quantity)
                  .toNumber(),
                fee: group.fee.toNumber(),
                comment: 'Broker CSV: ' + input.format,
                tags: { connect: tags }
              },
              include: { SymbolProfile: true }
            });
            for (const row of group.rows)
              await tx.brokerImportRecord.create({
                data: {
                  ...scope,
                  key: key(row),
                  fingerprint: fingerprint(row),
                  sourceIdentity: row.orderIdentity
                    ? brokerHash([input.format, row.orderIdentity])
                    : null,
                  orderId: order.id,
                  outputFingerprint: brokerOutputFingerprint(order),
                  details: {
                    format: input.format,
                    operationDate: row.operationDate,
                    valueDate: row.valueDate,
                    kind: row.kind,
                    identitySource: row.identitySource
                  }
                }
              });
          }
          return { ...plan, restored: true };
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          timeout: 30000
        }
      )
      .catch((error) => {
        if (['P2034', 'P2002'].includes(error?.code))
          throw new ConflictException('Preview again.');
        throw error;
      });
    if (!preview && result.summary.importable) {
      this.emitter.emit(
        PortfolioChangedEvent.getName(),
        new PortfolioChangedEvent({ userId })
      );
      for (const group of groups.filter(
        (group) => group.profile && !excluded.has(group.primary.protocol)
      ))
        this.emitter.emit(
          AssetProfileChangedEvent.getName(),
          new AssetProfileChangedEvent({
            symbol: group.profile.symbol,
            dataSource: group.profile.dataSource,
            currency: group.profile.currency
          })
        );
      if (this.gathering)
        void this.gathering
          .gatherSymbols({
            priority: DATA_GATHERING_QUEUE_PRIORITY_HIGH,
            dataGatheringItems: [
              ...new Map(
                groups
                  .filter(
                    (group) =>
                      group.profile && !excluded.has(group.primary.protocol)
                  )
                  .map((group) => [
                    group.profile.key,
                    {
                      dataSource: group.profile.dataSource,
                      symbol: group.profile.symbol
                    }
                  ])
              ).values()
            ]
          })
          .catch(() => undefined);
    }
    return result;
  }
}
