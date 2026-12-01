// sort-imports-ignore
import '@angular/localize/init';

import { UserService } from '@ghostfolio/client/services/user/user.service';
import { Benchmark } from '@ghostfolio/common/interfaces';
import { GfBenchmarkComponent } from '@ghostfolio/ui/benchmark';
import { GfFabComponent } from '@ghostfolio/ui/fab';
import { GfPremiumIndicatorComponent } from '@ghostfolio/ui/premium-indicator';
import { DataService } from '@ghostfolio/ui/services';

import { CUSTOM_ELEMENTS_SCHEMA, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { DeviceDetectorService } from 'ngx-device-detector';
import { of, Subject } from 'rxjs';

import { GfHomeWatchlistComponent } from './home-watchlist.component';

jest.mock('@ionic/angular/standalone', () => ({ IonIcon: class {} }));

describe('GfHomeWatchlistComponent', () => {
  const item = (symbol: string, buzz?: number) =>
    ({
      dataSource: 'YAHOO',
      name: symbol,
      symbol,
      marketSentiment:
        buzz === undefined
          ? undefined
          : {
              averageBuzzScore: buzz,
              coverage: 1,
              sourceMetrics: [],
              trend: 'RISING'
            }
    }) as Benchmark;
  beforeEach(() => {
    TestBed.overrideComponent(GfHomeWatchlistComponent, {
      remove: {
        imports: [
          GfBenchmarkComponent,
          GfFabComponent,
          GfPremiumIndicatorComponent
        ]
      },
      add: { schemas: [CUSTOM_ELEMENTS_SCHEMA] }
    });
  });
  async function render(watchlist: Benchmark[]) {
    await TestBed.configureTestingModule({
      imports: [GfHomeWatchlistComponent],
      providers: [
        provideRouter([]),
        {
          provide: DataService,
          useValue: { fetchWatchlist: () => of({ watchlist }) }
        },
        {
          provide: DeviceDetectorService,
          useValue: { deviceInfo: signal({ deviceType: 'desktop' }) }
        },
        { provide: UserService, useValue: { stateChanged: new Subject() } }
      ]
    }).compileComponents();
    const fixture = TestBed.createComponent(GfHomeWatchlistComponent);
    fixture.detectChanges();
    return fixture;
  }
  it('renders the three highest-buzz overlays without reordering the watchlist', async () => {
    const watchlist = [
      item('ONE', 20),
      item('TWO', 60),
      item('NONE'),
      item('THREE', 40),
      item('FOUR', 80)
    ];
    const fixture = await render(watchlist);
    const titles = Array.from(
      fixture.nativeElement.querySelectorAll(
        '.card-body > div > strong'
      ) as NodeListOf<HTMLElement>
    ).map((el) => el.textContent.trim());
    expect(titles).toEqual(['FOUR', 'TWO', 'THREE']);
    expect(
      fixture.nativeElement.querySelectorAll('gf-market-sentiment-summary')
    ).toHaveLength(3);
    expect(watchlist.map(({ symbol }) => symbol)).toEqual([
      'ONE',
      'TWO',
      'NONE',
      'THREE',
      'FOUR'
    ]);
  });
  it('keeps the native watchlist and hides the overlay when unavailable', async () => {
    const fixture = await render([item('NONE')]);
    expect(fixture.nativeElement.querySelector('gf-benchmark')).not.toBeNull();
    expect(
      fixture.nativeElement.querySelector('.market-sentiment-section')
    ).toBeNull();
  });
});
