import { UserService } from '@ghostfolio/client/services/user/user.service';
import {
  BrokerImportInput,
  BrokerImportPreview,
  BrokerDiagnosticCode
} from '@ghostfolio/common/interfaces/broker-import.interface';
import { DataService } from '@ghostfolio/ui/services';

import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { firstValueFrom } from 'rxjs';

import { BROKER_IMPORT_TEXT } from './broker-import.messages';

@Component({
  selector: 'gf-broker-import-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    MatButtonModule,
    MatCheckboxModule,
    MatDialogModule,
    MatFormFieldModule,
    MatSelectModule
  ],
  templateUrl: './broker-import-dialog.html',
  styleUrls: ['./broker-import-dialog.scss']
})
export class GfBrokerImportDialogComponent {
  readonly text = BROKER_IMPORT_TEXT;
  readonly accounts = signal<
    { id: string; name: string | null; currency: string | null }[]
  >([]);
  readonly plan = signal<BrokerImportPreview | null>(null);
  readonly busy = signal(false);
  readonly committing = signal(false);
  readonly error = signal('');
  accountId = '';
  csv = '';
  symbols: Record<string, string> = {};
  links: Record<string, string> = {};
  excluded: string[] = [];
  useOperationDate = false;
  confirmPartial = false;
  confirmed = false;
  statusFilter = 'ALL';
  private readonly http = inject(HttpClient);
  private readonly data = inject(DataService);
  private readonly user = inject(UserService);
  private readonly destroy = inject(DestroyRef);
  private readonly dialog = inject(MatDialogRef<GfBrokerImportDialogComponent>);
  private timer: ReturnType<typeof setTimeout> | undefined;
  private alive = true;
  constructor() {
    this.destroy.onDestroy(() => {
      this.alive = false;
      clearTimeout(this.timer);
    });
  }
  async ngOnInit() {
    try {
      this.accounts.set(
        (
          await firstValueFrom(
            this.data.fetchAccounts().pipe(takeUntilDestroyed(this.destroy))
          )
        ).accounts
      );
    } catch {
      if (this.alive) this.error.set(this.text.loadError);
    }
  }
  close() {
    if (!this.committing()) this.dialog.close();
  }
  choicesChanged() {
    this.confirmed = false;
    this.plan.update((plan) => (plan ? { ...plan, digest: '' } : null));
    clearTimeout(this.timer);
    if (this.csv && this.accountId)
      this.timer = setTimeout(() => void this.loadPreview(), 250);
  }
  async readFile(event: Event) {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    clearTimeout(this.timer);
    this.plan.set(null);
    this.csv = '';
    this.symbols = {};
    this.links = {};
    this.excluded = [];
    this.confirmed = false;
    this.confirmPartial = false;
    this.error.set('');
    this.busy.set(true);
    try {
      if (file.size > 2000000 || !file.name.toLowerCase().endsWith('.csv'))
        throw Error();
      this.csv = new TextDecoder('utf-8', { fatal: true }).decode(
        await file.arrayBuffer()
      );
    } catch {
      this.error.set(this.text.invalidFile);
    } finally {
      this.busy.set(false);
    }
    if (this.csv && this.accountId) this.choicesChanged();
  }
  private payload(): BrokerImportInput {
    return {
      format: 'DIRECTA',
      accountId: this.accountId,
      csv: this.csv,
      symbols: this.symbols,
      links: this.links,
      excluded: this.excluded,
      useOperationDate: this.useOperationDate,
      confirmPartial: this.confirmPartial
    };
  }
  async loadPreview() {
    if (this.busy() || !this.csv || !this.accountId) return;
    clearTimeout(this.timer);
    this.busy.set(true);
    this.confirmed = false;
    this.plan.update((plan) => (plan ? { ...plan, digest: '' } : null));
    this.error.set('');
    try {
      const plan = await firstValueFrom(
        this.http
          .post<BrokerImportPreview>(
            '/api/v1/import/broker/preview',
            this.payload()
          )
          .pipe(takeUntilDestroyed(this.destroy))
      );
      if (this.alive) this.plan.set(plan);
    } catch (error) {
      if (this.alive) this.showError(error);
    } finally {
      if (this.alive) this.busy.set(false);
    }
  }
  async commit() {
    const plan = this.plan();
    if (
      this.busy() ||
      !this.confirmed ||
      !plan?.digest ||
      plan.errors.length ||
      !plan.summary.importable
    )
      return;
    this.busy.set(true);
    this.committing.set(true);
    try {
      await firstValueFrom(
        this.http.post('/api/v1/import/broker', {
          ...this.payload(),
          digest: plan.digest
        })
      );
      await firstValueFrom(this.user.get(true)).catch(() => undefined);
      this.dialog.close(true);
    } catch (error) {
      this.confirmed = false;
      this.plan.update((plan) => (plan ? { ...plan, digest: '' } : null));
      this.showError(error);
    } finally {
      this.busy.set(false);
      this.committing.set(false);
    }
  }
  private showError(error: unknown) {
    this.error.set(
      error instanceof HttpErrorResponse && error.status === 409
        ? this.text.previewAgain
        : error instanceof HttpErrorResponse && error.status === 403
          ? this.text.permission
          : error instanceof HttpErrorResponse && error.status === 400
            ? this.text.formatError
            : this.text.loadError
    );
  }
  diagnostic(code: BrokerDiagnosticCode) {
    return this.text[code];
  }
  rowStatus(status: string) {
    return (
      (
        {
          IMPORTABLE: this.text.ready,
          BLOCKED: this.text.blocked,
          UNSUPPORTED: this.text.unsupported,
          EXCLUDED: this.text.excluded,
          DUPLICATE: this.text.existing
        } as Record<string, string>
      )[status] ?? this.text.blocked
    );
  }
  resolutionStatus(status: string) {
    return status === 'AUTOMATIC'
      ? this.text.automatic
      : status === 'CONFIRMED'
        ? this.text.confirmed
        : status === 'CONFIRMATION_REQUIRED'
          ? this.text.choose
          : this.text.unresolved;
  }
  operationType(kind: string) {
    return (
      (
        {
          BUY: this.text.buy,
          SELL: this.text.sell,
          DIVIDEND: this.text.dividend,
          FEE: this.text.fee,
          TAX: this.text.tax,
          EXPENSE: this.text.expense
        } as Record<string, string>
      )[kind] ?? this.text.unsupported
    );
  }
  excludeUnsupported() {
    this.excluded = [
      ...new Set([
        ...this.excluded,
        ...(this.plan()
          ?.operations.filter((op) => op.status === 'UNSUPPORTED')
          .map((op) => op.id) ?? [])
      ])
    ];
    this.confirmPartial = false;
    this.choicesChanged();
  }
  includeOperation(id: string, include: boolean) {
    this.excluded = include
      ? this.excluded.filter((value) => value !== id)
      : [...new Set([...this.excluded, id])];
    this.confirmPartial = false;
    this.choicesChanged();
  }
  usesOtherCurrency() {
    return (
      this.plan()?.instruments.some((instrument) =>
        instrument.candidates.some(
          (candidate) =>
            candidate.key === instrument.selected &&
            candidate.currency !== 'EUR'
        )
      ) ?? false
    );
  }
  hasDividends() {
    return (
      this.plan()?.operations.some(
        (op) => op.kind === 'DIVIDEND' && op.status === 'IMPORTABLE'
      ) ?? false
    );
  }
  filteredRows() {
    return (
      this.plan()?.rows.filter(
        (row) => this.statusFilter === 'ALL' || row.status === this.statusFilter
      ) ?? []
    );
  }
  pendingCosts() {
    return this.plan()?.costAssociations.filter((cost) => !cost.targetId) ?? [];
  }
  diagnosticGroups() {
    const groups = new Map<BrokerDiagnosticCode, number[]>();
    for (const op of this.plan()?.operations ?? [])
      if (op.status !== 'EXCLUDED' && op.status !== 'DUPLICATE')
        for (const code of op.diagnostics)
          groups.set(code, [...(groups.get(code) ?? []), ...op.lines]);
    return [...groups].map(([code, lines]) => ({
      code,
      lines: [...new Set(lines)]
    }));
  }
}
