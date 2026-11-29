import { UserService } from '@ghostfolio/client/services/user/user.service';
import { BrokerImportPreview } from '@ghostfolio/common/interfaces/broker-import.interface';
import { DataService } from '@ghostfolio/ui/services';

import { provideHttpClient } from '@angular/common/http';
import {
  provideHttpClientTesting,
  HttpTestingController
} from '@angular/common/http/testing';
import { TestBed, fakeAsync, flush } from '@angular/core/testing';
import '@angular/localize/init';
import { MatDialogRef, MatDialog } from '@angular/material/dialog';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TextDecoder } from 'node:util';
import { of, throwError } from 'rxjs';

import { GfBrokerImportDialogComponent } from './broker-import-dialog.component';

jest.mock('@ghostfolio/client/services/user/user.service', () => ({
  UserService: class UserService {}
}));
jest.mock('@ghostfolio/ui/services', () => ({
  DataService: class DataService {}
}));
Object.defineProperty(globalThis, 'TextDecoder', {
  value: TextDecoder,
  configurable: true
});
describe('Upstream Directa review dialog', () => {
  let component: GfBrokerImportDialogComponent, http: HttpTestingController;
  const close = jest.fn(),
    get = jest.fn(() => of({}));
  const plan = (): BrokerImportPreview => ({
    format: 'DIRECTA',
    digest: 'a'.repeat(64),
    rowsRead: 1,
    duplicates: 0,
    instruments: [],
    costAssociations: [],
    operations: [],
    rows: [],
    reconciliation: [],
    errors: [],
    summary: {
      recognized: 1,
      importable: 1,
      blocked: 0,
      unsupported: 0,
      excluded: 0,
      automatic: 0,
      confirmed: 0,
      needsConfirmation: 0,
      unresolvable: 0
    }
  });
  beforeEach(async () => {
    close.mockClear();
    get.mockReturnValue(of({}));
    await TestBed.configureTestingModule({
      imports: [GfBrokerImportDialogComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideNoopAnimations(),
        { provide: MatDialogRef, useValue: { close } },
        { provide: UserService, useValue: { get } },
        {
          provide: DataService,
          useValue: { fetchAccounts: () => of({ accounts: [] }) }
        }
      ]
    }).compileComponents();
    component = TestBed.createComponent(
      GfBrokerImportDialogComponent
    ).componentInstance;
    http = TestBed.inject(HttpTestingController);
    component.accountId = 'account';
    component.csv = 'synthetic';
  });
  afterEach(() => http.verify());
  it('requires a fresh error-free preview and an explicit final confirmation', async () => {
    await component.commit();
    http.expectNone('/api/v1/import/broker');
    component.plan.set({ ...plan(), errors: ['PARTIAL_REQUIRED'] });
    component.confirmed = true;
    await component.commit();
    http.expectNone('/api/v1/import/broker');
  });
  it('clears digest, partial acknowledgement and final confirmation after an exclusion', () => {
    component.plan.set(plan());
    component.confirmed = true;
    component.confirmPartial = true;
    component.csv = '';
    component.includeOperation('SYNTHETIC', false);
    expect(component.confirmed).toBe(false);
    expect(component.confirmPartial).toBe(false);
    expect(component.plan().digest).toBe('');
    expect(component.excluded).toEqual(['SYNTHETIC']);
  });
  it('submits partial consent explicitly without modifying account settings', async () => {
    component.confirmPartial = true;
    component.excluded = ['OMITTED'];
    const pending = component.loadPreview(),
      request = http.expectOne('/api/v1/import/broker/preview');
    expect(request.request.body).toMatchObject({
      confirmPartial: true,
      excluded: ['OMITTED']
    });
    expect(request.request.body).not.toHaveProperty('updateAccountBalance');
    request.flush(plan());
    await pending;
  });
  it('keeps a successful commit successful when refreshing user data fails', async () => {
    component.plan.set(plan());
    component.confirmed = true;
    get.mockReturnValue(throwError(() => Error('refresh')));
    const pending = component.commit();
    http.expectOne('/api/v1/import/broker').flush({ restored: true });
    await pending;
    expect(close).toHaveBeenCalledWith(true);
    expect(component.error()).toBe('');
  });
  it('does not display arbitrary English server exception text', async () => {
    const pending = component.loadPreview();
    http
      .expectOne('/api/v1/import/broker/preview')
      .flush(
        { message: 'PRIVATE SERVER MESSAGE' },
        { status: 400, statusText: 'Bad Request' }
      );
    await pending;
    expect(component.error()).toBe(component.text.formatError);
  });
  it('rejects malformed UTF-8 and clears previous file choices', async () => {
    component.symbols = { old: 'old' };
    await component.readFile({
      target: {
        files: [
          {
            name: 'synthetic.csv',
            size: 2,
            arrayBuffer: async () => new Uint8Array([255, 255]).buffer
          }
        ]
      }
    } as unknown as Event);
    expect(component.csv).toBe('');
    expect(component.symbols).toEqual({});
    expect(component.error()).toBe(component.text.invalidFile);
  });
  it('renders an unsupported group with localized diagnostics in a real dialog', fakeAsync(() => {
    const ref = TestBed.inject(MatDialog).open(GfBrokerImportDialogComponent);
    const preview = plan();
    preview.operations = [
      {
        id: 'SYNTHETIC',
        lines: [1, 2],
        date: '2026-01-01',
        valueDates: ['2026-01-01'],
        kind: 'DIVIDEND',
        isin: 'XX0000000002',
        gross: '10',
        fee: '0',
        tax: '2.6',
        net: '7.4',
        status: 'UNSUPPORTED',
        diagnostics: ['TAX_UNSUPPORTED']
      }
    ];
    preview.errors = ['TAX_UNSUPPORTED'];
    preview.summary = { ...preview.summary, importable: 0, unsupported: 1 };
    ref.componentInstance.plan.set(preview);
    ref.componentRef.changeDetectorRef.detectChanges();
    flush();
    expect(ref.componentRef.location.nativeElement.textContent).toContain(
      ref.componentInstance.text.TAX_UNSUPPORTED
    );
    expect(ref.componentRef.location.nativeElement.textContent).not.toContain(
      'TAX_UNSUPPORTED'
    );
    ref.close();
    flush();
  }));
  it('bulk-excludes only unsupported groups and still requires partial confirmation', () => {
    const preview = plan();
    preview.operations = [
      { id: 'OMITTED', status: 'UNSUPPORTED' },
      { id: 'REVIEW', status: 'BLOCKED' }
    ] as never;
    component.plan.set(preview);
    component.csv = '';
    component.confirmPartial = true;
    component.excludeUnsupported();
    expect(component.excluded).toEqual(['OMITTED']);
    expect(component.confirmPartial).toBe(false);
    expect(component.plan().digest).toBe('');
  });
  it('translates every new broker message in all supported locales', () => {
    const source = readFileSync(
        join(__dirname, 'broker-import.messages.ts'),
        'utf8'
      ),
      ids = [...source.matchAll(/@@(\w+):/g)].map((match) => match[1]);
    expect(ids).toHaveLength(74);
    for (const lang of [
      'ca',
      'de',
      'es',
      'fr',
      'it',
      'ja',
      'ko',
      'nl',
      'pl',
      'pt',
      'tr',
      'uk',
      'zh'
    ]) {
      const text = readFileSync(
        join(__dirname, '../../../locales', `messages.${lang}.xlf`),
        'utf8'
      );
      for (const id of ids)
        expect(
          new RegExp(
            `<trans-unit id="${id}"[\\s\\S]*?<target>[^<]+</target>[\\s\\S]*?</trans-unit>`
          ).test(text)
        ).toBe(true);
    }
  });
});
