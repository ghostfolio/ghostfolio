import { UserService } from '@ghostfolio/client/services/user/user.service';
import { DataService } from '@ghostfolio/ui/services';

import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BehaviorSubject, of, throwError } from 'rxjs';

import { GfTargetAllocationsSettingsComponent } from './target-allocations-settings.component';

function makeUser(targetAllocations: Record<string, number> = {}) {
  return {
    id: 'user-1',
    permissions: ['updateUserSettings'],
    settings: { targetAllocations },
    subscription: null
  };
}

function makeHolding(symbol: string, dataSource: string, allocation: number) {
  return {
    allocationInPercentage: allocation,
    assetProfile: {
      assetClass: null,
      assetSubClass: null,
      countries: [],
      currency: 'USD',
      dataSource,
      holdings: [],
      isin: null,
      name: `${symbol} Fund`,
      sectors: [],
      symbol,
      url: null
    }
  } as any;
}

describe('GfTargetAllocationsSettingsComponent', () => {
  let dataServiceSpy: jasmine.SpyObj<DataService>;
  let userStateSubject: BehaviorSubject<{ user: any } | null>;

  function createComponent(
    holdings: any[] = [],
    savedTargets: Record<string, number> = {}
  ) {
    dataServiceSpy.fetchPortfolioHoldings.and.returnValue(
      of({ holdings })
    );
    userStateSubject.next({ user: makeUser(savedTargets) });

    const fixture = TestBed.createComponent(
      GfTargetAllocationsSettingsComponent
    );
    fixture.detectChanges();

    return fixture;
  }

  beforeEach(async () => {
    dataServiceSpy = jasmine.createSpyObj<DataService>('DataService', [
      'fetchPortfolioHoldings',
      'putUserSetting'
    ]);

    userStateSubject = new BehaviorSubject<{ user: any } | null>(null);

    const userServiceStub = {
      stateChanged: userStateSubject.asObservable(),
      get: jasmine.createSpy('get').and.callFake(() => of(makeUser()))
    };

    await TestBed.configureTestingModule({
      imports: [GfTargetAllocationsSettingsComponent],
      providers: [
        { provide: DataService, useValue: dataServiceSpy },
        { provide: UserService, useValue: userServiceStub }
      ]
    }).compileComponents();
  });

  it('should create', () => {
    const fixture = createComponent();
    expect(fixture.componentInstance).toBeTruthy();
  });

  describe('loading', () => {
    it('shows no rows when portfolio is empty', () => {
      const fixture = createComponent([]);
      const component = fixture.componentInstance as any;

      expect(component.allocationRows.length).toBe(0);
      expect(component.isLoading).toBeFalse();
    });

    it('builds one row per active holding', () => {
      const fixture = createComponent([
        makeHolding('VTI', 'YAHOO', 0.7),
        makeHolding('BND', 'YAHOO', 0.3)
      ]);
      const component = fixture.componentInstance as any;

      expect(component.allocationRows.length).toBe(2);
    });

    it('pre-fills input as saved_target × 100', () => {
      const fixture = createComponent(
        [makeHolding('VTI', 'YAHOO', 0.7)],
        { 'YAHOO-VTI': 0.6 }
      );
      const component = fixture.componentInstance as any;
      const row = component.allocationRows[0];

      expect(row.control.value).toBe('60');
    });

    it('leaves input blank when no saved target exists for a holding', () => {
      const fixture = createComponent(
        [makeHolding('VTI', 'YAHOO', 0.7)],
        {}
      );
      const component = fixture.componentInstance as any;

      expect(component.allocationRows[0].control.value).toBe('');
    });

    it('adds an unavailable row for a saved target with no current holding', () => {
      const fixture = createComponent(
        [makeHolding('VTI', 'YAHOO', 1.0)],
        { 'YAHOO-BND': 0.4 }
      );
      const component = fixture.componentInstance as any;
      const rows = component.allocationRows as any[];

      expect(rows.length).toBe(2);
      const unavailableRow = rows.find((r) => !r.isCurrentlyHeld);
      expect(unavailableRow).toBeTruthy();
      expect(unavailableRow.identifier).toBe('YAHOO-BND');
      expect(unavailableRow.control.value).toBe('40');
    });

    it('handles symbols with dashes correctly when parsing saved targets', () => {
      const fixture = createComponent(
        [],
        { 'YAHOO-BRK-B': 0.1 }
      );
      const component = fixture.componentInstance as any;
      const row = component.allocationRows[0];

      expect(row.symbol).toBe('BRK-B');
      expect(row.dataSource).toBe('YAHOO');
    });
  });

  describe('validation', () => {
    it('is valid when total configured equals exactly 100', () => {
      const fixture = createComponent([
        makeHolding('VTI', 'YAHOO', 0.7),
        makeHolding('BND', 'YAHOO', 0.3)
      ]);
      const component = fixture.componentInstance as any;
      const rows = component.allocationRows;

      rows[0].control.setValue('60');
      rows[1].control.setValue('40');
      fixture.detectChanges();

      expect(component.isTotalValid).toBeTrue();
      expect(component.totalConfiguredPercent).toBeCloseTo(100);
    });

    it('passes at boundary (65 + 35 = 100)', () => {
      const fixture = createComponent([
        makeHolding('VTI', 'YAHOO', 0.65),
        makeHolding('BND', 'YAHOO', 0.35)
      ]);
      const component = fixture.componentInstance as any;
      const rows = component.allocationRows;

      rows[0].control.setValue('65');
      rows[1].control.setValue('35');
      fixture.detectChanges();

      expect(component.isTotalValid).toBeTrue();
    });

    it('is invalid when total exceeds 100', () => {
      const fixture = createComponent([
        makeHolding('VTI', 'YAHOO', 0.7),
        makeHolding('BND', 'YAHOO', 0.3)
      ]);
      const component = fixture.componentInstance as any;
      const rows = component.allocationRows;

      rows[0].control.setValue('70');
      rows[1].control.setValue('40');
      fixture.detectChanges();

      expect(component.isTotalValid).toBeFalse();
    });

    it('calculates total ignoring empty inputs', () => {
      const fixture = createComponent([
        makeHolding('VTI', 'YAHOO', 0.7),
        makeHolding('BND', 'YAHOO', 0.3)
      ]);
      const component = fixture.componentInstance as any;
      const rows = component.allocationRows;

      rows[0].control.setValue('60');
      rows[1].control.setValue('');
      fixture.detectChanges();

      expect(component.totalConfiguredPercent).toBeCloseTo(60);
      expect(component.isTotalValid).toBeTrue();
    });

    it('treats explicit zero as a valid target included in total', () => {
      const fixture = createComponent([
        makeHolding('VTI', 'YAHOO', 0.06)
      ]);
      const component = fixture.componentInstance as any;
      const rows = component.allocationRows;

      rows[0].control.setValue('0');
      fixture.detectChanges();

      // 0 is a valid target, total = 0 which is ≤ 100
      expect(component.isTotalValid).toBeTrue();
    });
  });

  describe('saving', () => {
    let fixture: ComponentFixture<GfTargetAllocationsSettingsComponent>;
    let component: any;

    beforeEach(() => {
      fixture = createComponent([
        makeHolding('VTI', 'YAHOO', 0.7),
        makeHolding('BND', 'YAHOO', 0.3)
      ]);
      component = fixture.componentInstance as any;
      dataServiceSpy.putUserSetting.and.returnValue(of({} as any));
    });

    it('converts input percentages to fractions on save', () => {
      component.allocationRows[0].control.setValue('60');
      component.allocationRows[1].control.setValue('40');
      fixture.detectChanges();

      component.onSave();

      expect(dataServiceSpy.putUserSetting).toHaveBeenCalledWith({
        targetAllocations: {
          'YAHOO-VTI': 0.6,
          'YAHOO-BND': 0.4
        }
      });
    });

    it('omits blank inputs from the saved map', () => {
      component.allocationRows[0].control.setValue('60');
      component.allocationRows[1].control.setValue('');
      fixture.detectChanges();

      component.onSave();

      const arg = dataServiceSpy.putUserSetting.calls.mostRecent().args[0];
      expect(arg.targetAllocations['YAHOO-VTI']).toBeCloseTo(0.6);
      expect(arg.targetAllocations['YAHOO-BND']).toBeUndefined();
    });

    it('includes explicit zero targets in the saved map', () => {
      component.allocationRows[0].control.setValue('0');
      component.allocationRows[1].control.setValue('');
      fixture.detectChanges();

      component.onSave();

      const arg = dataServiceSpy.putUserSetting.calls.mostRecent().args[0];
      expect(arg.targetAllocations['YAHOO-VTI']).toBe(0);
    });

    it('sends empty map when all inputs are blank, clearing all targets', () => {
      component.allocationRows[0].control.setValue('');
      component.allocationRows[1].control.setValue('');
      fixture.detectChanges();

      component.onSave();

      expect(dataServiceSpy.putUserSetting).toHaveBeenCalledWith({
        targetAllocations: {}
      });
    });

    it('disables controls during save', () => {
      component.allocationRows[0].control.setValue('60');
      component.allocationRows[1].control.setValue('40');
      fixture.detectChanges();

      // Use a subject so we can hold the save in-flight
      const saveSubject = new BehaviorSubject({} as any);
      dataServiceSpy.putUserSetting.and.returnValue(saveSubject.asObservable());

      component.onSave();

      expect(component.allocationRows[0].control.disabled).toBeTrue();
      expect(component.allocationRows[1].control.disabled).toBeTrue();
    });

    it('re-enables controls and preserves input values on save failure', () => {
      component.allocationRows[0].control.setValue('60');
      component.allocationRows[1].control.setValue('40');
      fixture.detectChanges();

      dataServiceSpy.putUserSetting.and.returnValue(
        throwError(() => new Error('Network error'))
      );

      component.onSave();
      fixture.detectChanges();

      expect(component.isSaving).toBeFalse();
      expect(component.allocationRows[0].control.value).toBe('60');
      expect(component.allocationRows[1].control.value).toBe('40');
      expect(component.allocationRows[0].control.disabled).toBeFalse();
    });

    it('does not call putUserSetting when total exceeds 100', () => {
      component.allocationRows[0].control.setValue('70');
      component.allocationRows[1].control.setValue('40');
      fixture.detectChanges();

      component.onSave();

      expect(dataServiceSpy.putUserSetting).not.toHaveBeenCalled();
    });

    it('calls userService.get(true) to refresh settings after success', () => {
      const userServiceInstance = TestBed.inject(UserService) as any;
      component.allocationRows[0].control.setValue('60');
      component.allocationRows[1].control.setValue('40');
      fixture.detectChanges();

      component.onSave();
      fixture.detectChanges();

      expect(userServiceInstance.get).toHaveBeenCalledWith(true);
    });
  });
});
