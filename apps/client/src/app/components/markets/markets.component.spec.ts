import { UserService } from '@ghostfolio/client/services/user/user.service';
import type { MarketSentimentResponse } from '@ghostfolio/common/interfaces';
import { permissions } from '@ghostfolio/common/permissions';
import type { FearAndGreedProviderMode } from '@ghostfolio/common/types/fear-and-greed-index.type';
import { GfBenchmarkComponent } from '@ghostfolio/ui/benchmark';
import { GfFearAndGreedGaugeComponent } from '@ghostfolio/ui/fear-and-greed-gauge';
import { GfFearAndGreedIndexComponent } from '@ghostfolio/ui/fear-and-greed-index';
import { GfLineChartComponent } from '@ghostfolio/ui/line-chart';
import { DataService } from '@ghostfolio/ui/services';
import { GfToggleComponent } from '@ghostfolio/ui/toggle';

import { TestBed } from '@angular/core/testing';
import { DeviceDetectorService } from 'ngx-device-detector';
import { BehaviorSubject, of, Subject } from 'rxjs';

import { GfMarketsComponent } from './markets.component';

jest.mock('@ghostfolio/ui/benchmark', () => ({
  GfBenchmarkComponent: class {}
}));
jest.mock('@ghostfolio/ui/line-chart', () => ({
  GfLineChartComponent: class {}
}));
jest.mock('@ghostfolio/ui/fear-and-greed-index', () => ({
  GfFearAndGreedIndexComponent: class {}
}));
jest.mock('@ghostfolio/ui/fear-and-greed-gauge', () => ({
  GfFearAndGreedGaugeComponent: class {}
}));
jest.mock('@ghostfolio/ui/toggle', () => ({ GfToggleComponent: class {} }));

describe('Markets provider selection', () => {
  function user(viewMode = 'DEFAULT', canReadLegacy = true) {
    return {
      id: 'user',
      permissions: canReadLegacy ? [permissions.readMarketDataOfMarkets] : [],
      settings: { viewMode }
    };
  }

  async function create(
    mode: FearAndGreedProviderMode | undefined,
    initialUser = user(),
    enabled = true
  ) {
    const stateChanged = new BehaviorSubject({ user: initialUser });
    const cnn = new Subject<MarketSentimentResponse>();
    const summary = new Subject<MarketSentimentResponse>();
    const fetchMarketSentimentSummary = jest.fn(() => summary.asObservable());
    const fetchMarketSentiment = jest.fn(() => cnn.asObservable());
    const fetchMarketDataOfMarkets = jest.fn(() =>
      of({
        fearAndGreedIndex: {
          STOCKS: { marketPrice: 42, historicalData: [] },
          CRYPTOCURRENCIES: { marketPrice: 61, historicalData: [] }
        }
      })
    );
    const fetchBenchmarks = jest.fn(() => of({ benchmarks: [] }));

    await TestBed.configureTestingModule({
      imports: [GfMarketsComponent],
      providers: [
        { provide: UserService, useValue: { stateChanged } },
        {
          provide: DeviceDetectorService,
          useValue: { deviceInfo: () => ({ deviceType: 'desktop' }) }
        },
        {
          provide: DataService,
          useValue: {
            fetchInfo: () => ({
              fearAndGreedMode: mode,
              globalPermissions: enabled
                ? [permissions.enableFearAndGreedIndex]
                : [],
              fearAndGreedStocksMarketPrice: 41
            }),
            fetchMarketSentiment,
            fetchMarketSentimentSummary,
            fetchMarketDataOfMarkets,
            fetchBenchmarks
          }
        }
      ]
    })
      .overrideComponent(GfMarketsComponent, {
        remove: {
          imports: [
            GfBenchmarkComponent,
            GfFearAndGreedGaugeComponent,
            GfFearAndGreedIndexComponent,
            GfLineChartComponent,
            GfToggleComponent
          ]
        }
      })
      .compileComponents();

    const fixture = TestBed.createComponent(GfMarketsComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    return {
      fixture,
      host,
      stateChanged,
      cnn,
      summary,
      fetchMarketSentiment,
      fetchMarketSentimentSummary,
      fetchMarketDataOfMarkets,
      fetchBenchmarks
    };
  }

  it.each(['OFF', 'LEGACY', 'CNN'] as const)(
    'requests only the selected provider in %s mode',
    async (mode) => {
      const {
        host,
        fetchMarketSentiment,
        fetchMarketDataOfMarkets,
        fetchBenchmarks
      } = await create(mode);
      expect(fetchMarketSentiment).toHaveBeenCalledTimes(
        mode === 'CNN' ? 1 : 0
      );
      expect(fetchMarketDataOfMarkets).toHaveBeenCalledTimes(
        mode !== 'CNN' ? 1 : 0
      );
      expect(host.querySelector('.legacy-sentiment') !== null).toBe(
        mode !== 'CNN'
      );
      expect(fetchBenchmarks).toHaveBeenCalledTimes(1);
    }
  );

  it.each(['LEGACY', 'CNN'] as const)(
    'suppresses and restores %s in Zen mode',
    async (mode) => {
      const {
        fixture,
        stateChanged,
        fetchMarketSentiment,
        fetchMarketDataOfMarkets
      } = await create(mode, user('ZEN'));
      const selected =
        mode === 'CNN' ? fetchMarketSentiment : fetchMarketDataOfMarkets;
      const inactive =
        mode === 'CNN' ? fetchMarketDataOfMarkets : fetchMarketSentiment;
      expect(selected).not.toHaveBeenCalled();
      stateChanged.next({ user: user() });
      fixture.detectChanges();
      expect(selected).toHaveBeenCalledTimes(1);
      stateChanged.next({ user: user('ZEN') });
      fixture.detectChanges();
      stateChanged.next({ user: user() });
      fixture.detectChanges();
      expect(selected).toHaveBeenCalledTimes(2);
      expect(inactive).not.toHaveBeenCalled();
    }
  );

  it.each(['FEAR_GREED_FLOW', 'CNN', undefined] as const)(
    'attributes the returned source %s',
    async (source) => {
      const { cnn, fixture, host } = await create('CNN');
      cnn.next({
        sentiment: {
          historicalData: [],
          score: 54.3,
          source,
          stale: false,
          updatedAt: '2026-12-24T23:59:55.000Z'
        }
      });
      fixture.detectChanges();

      const expected =
        source === 'FEAR_GREED_FLOW'
          ? 'https://feargreedflow.com/data'
          : 'https://www.cnn.com/markets/fear-and-greed';

      const other =
        source === 'FEAR_GREED_FLOW'
          ? 'https://www.cnn.com/markets/fear-and-greed'
          : 'https://feargreedflow.com/data';

      expect(host.querySelector(`a[href="${expected}"]`)).not.toBeNull();
      expect(host.querySelector(`a[href="${other}"]`)).toBeNull();
    }
  );

  it('does not request legacy history without the original permission', async () => {
    const { fetchMarketDataOfMarkets, host } = await create(
      'LEGACY',
      user('DEFAULT', false)
    );
    expect(fetchMarketDataOfMarkets).not.toHaveBeenCalled();
    expect(host.querySelector('.legacy-sentiment')).not.toBeNull();
  });

  it('falls back to legacy for older info responses when enabled', async () => {
    const { fetchMarketDataOfMarkets, fetchMarketSentiment } =
      await create(undefined);
    expect(fetchMarketDataOfMarkets).toHaveBeenCalledTimes(1);
    expect(fetchMarketSentiment).not.toHaveBeenCalled();
  });

  it('does not fetch sentiment for older disabled info responses without history permission', async () => {
    const {
      fetchMarketDataOfMarkets,
      fetchMarketSentiment,
      fetchMarketSentimentSummary
    } = await create(undefined, user('DEFAULT', false), false);

    expect(fetchMarketDataOfMarkets).not.toHaveBeenCalled();
    expect(fetchMarketSentiment).not.toHaveBeenCalled();
    expect(fetchMarketSentimentSummary).not.toHaveBeenCalled();
  });

  describe('Sentiment authorization and endpoint selection', () => {
    const observation = {
      historicalData: [
        {
          date: '2026-12-24T00:00:00.000Z',
          value: 54.3
        }
      ],
      score: 54.3,
      source: 'FEAR_GREED_FLOW' as const,
      stale: false,
      updatedAt: '2026-12-24T23:59:55.000Z'
    };

    const summaryObservation = {
      ...observation,
      historicalData: []
    };

    it('requests annual history only for an authorized CNN user', async () => {
      const {
        cnn,
        fixture,
        host,
        fetchMarketSentiment,
        fetchMarketSentimentSummary,
        fetchMarketDataOfMarkets
      } = await create('CNN');

      expect(fetchMarketSentiment).toHaveBeenCalledWith({
        includeHistoricalData: 365
      });

      expect(fetchMarketSentimentSummary).not.toHaveBeenCalled();
      expect(fetchMarketDataOfMarkets).not.toHaveBeenCalled();

      cnn.next({ sentiment: observation });
      fixture.detectChanges();

      expect(host.querySelector('gf-fear-and-greed-gauge')).not.toBeNull();

      expect(host.querySelector('.sentiment-history')).not.toBeNull();

      expect(host.querySelector('.sentiment-summary-only')).toBeNull();
    });

    it('requests only the public summary without history permission', async () => {
      const {
        summary,
        fixture,
        host,
        fetchMarketSentiment,
        fetchMarketSentimentSummary,
        fetchMarketDataOfMarkets
      } = await create('CNN', user('DEFAULT', false));

      expect(fetchMarketSentiment).not.toHaveBeenCalled();

      expect(fetchMarketSentimentSummary).toHaveBeenCalledTimes(1);

      expect(fetchMarketDataOfMarkets).not.toHaveBeenCalled();

      summary.next({ sentiment: summaryObservation });

      fixture.detectChanges();

      expect(host.querySelector('gf-fear-and-greed-gauge')).not.toBeNull();

      expect(host.querySelector('.sentiment-history')).toBeNull();

      expect(host.querySelector('.sentiment-summary-only')).not.toBeNull();
    });

    it('never displays history without permission even if a response contains it', async () => {
      const { summary, fixture, host } = await create(
        'CNN',
        user('DEFAULT', false)
      );

      summary.next({ sentiment: observation });

      fixture.detectChanges();

      expect(host.querySelector('gf-fear-and-greed-gauge')).not.toBeNull();

      expect(host.querySelector('.sentiment-history')).toBeNull();
    });

    it('suppresses and restores summary acquisition in Zen mode', async () => {
      const {
        summary,
        fixture,
        host,
        stateChanged,
        fetchMarketSentiment,
        fetchMarketSentimentSummary
      } = await create('CNN', user('ZEN', false));

      expect(fetchMarketSentimentSummary).not.toHaveBeenCalled();

      stateChanged.next({
        user: user('DEFAULT', false)
      });

      fixture.detectChanges();

      expect(fetchMarketSentimentSummary).toHaveBeenCalledTimes(1);

      summary.next({ sentiment: summaryObservation });

      fixture.detectChanges();

      expect(host.querySelector('.sentiment-summary-only')).not.toBeNull();

      stateChanged.next({
        user: user('ZEN', false)
      });

      fixture.detectChanges();

      expect(host.querySelector('.sentiment-layout')).toBeNull();

      stateChanged.next({
        user: user('DEFAULT', false)
      });

      fixture.detectChanges();

      expect(fetchMarketSentimentSummary).toHaveBeenCalledTimes(2);

      expect(fetchMarketSentiment).not.toHaveBeenCalled();
    });

    it('removes historical data immediately after permission revocation', async () => {
      const {
        cnn,
        summary,
        fixture,
        host,
        stateChanged,
        fetchMarketSentiment,
        fetchMarketSentimentSummary
      } = await create('CNN');

      cnn.next({ sentiment: observation });
      fixture.detectChanges();

      expect(host.querySelector('.sentiment-history')).not.toBeNull();

      stateChanged.next({
        user: user('DEFAULT', false)
      });

      fixture.detectChanges();

      expect(host.querySelector('.sentiment-history')).toBeNull();

      expect(cnn.observed).toBe(false);

      expect(fetchMarketSentimentSummary).toHaveBeenCalledTimes(1);

      // A late emission from the previous request must be ignored.
      cnn.next({ sentiment: observation });

      fixture.detectChanges();

      expect(host.querySelector('.sentiment-layout')).toBeNull();

      summary.next({ sentiment: summaryObservation });

      fixture.detectChanges();

      expect(host.querySelector('.sentiment-summary-only')).not.toBeNull();

      expect(host.querySelector('.sentiment-history')).toBeNull();

      expect(fetchMarketSentiment).toHaveBeenCalledTimes(1);
    });

    it('requests history when permission is granted', async () => {
      const {
        cnn,
        summary,
        fixture,
        host,
        stateChanged,
        fetchMarketSentiment,
        fetchMarketSentimentSummary
      } = await create('CNN', user('DEFAULT', false));

      summary.next({ sentiment: summaryObservation });
      fixture.detectChanges();

      stateChanged.next({
        user: user('DEFAULT', true)
      });

      fixture.detectChanges();

      expect(summary.observed).toBe(false);

      expect(fetchMarketSentiment).toHaveBeenCalledTimes(1);

      cnn.next({ sentiment: observation });
      fixture.detectChanges();

      expect(host.querySelector('.sentiment-history')).not.toBeNull();

      expect(host.querySelector('.sentiment-summary-only')).toBeNull();

      expect(fetchMarketSentimentSummary).toHaveBeenCalledTimes(1);
    });

    it('does not repeat requests for unchanged authorization state', async () => {
      const {
        fixture,
        stateChanged,
        fetchMarketSentiment,
        fetchMarketSentimentSummary
      } = await create('CNN', user('DEFAULT', false));

      stateChanged.next({
        user: user('DEFAULT', false)
      });

      fixture.detectChanges();

      expect(fetchMarketSentimentSummary).toHaveBeenCalledTimes(1);
      expect(fetchMarketSentiment).not.toHaveBeenCalled();
    });

    it('preserves Legacy history in OFF mode for authorized users', async () => {
      const {
        host,
        fetchMarketSentiment,
        fetchMarketSentimentSummary,
        fetchMarketDataOfMarkets
      } = await create('OFF', user('DEFAULT', true), false);

      expect(fetchMarketDataOfMarkets).toHaveBeenCalledTimes(1);

      expect(fetchMarketSentiment).not.toHaveBeenCalled();

      expect(fetchMarketSentimentSummary).not.toHaveBeenCalled();

      expect(host.querySelector('.legacy-sentiment')).not.toBeNull();
    });

    it('hides sentiment in OFF mode without history permission', async () => {
      const {
        host,
        fetchMarketSentiment,
        fetchMarketSentimentSummary,
        fetchMarketDataOfMarkets
      } = await create('OFF', user('DEFAULT', false), false);

      expect(fetchMarketSentiment).not.toHaveBeenCalled();

      expect(fetchMarketSentimentSummary).not.toHaveBeenCalled();

      expect(fetchMarketDataOfMarkets).not.toHaveBeenCalled();

      expect(host.querySelector('.legacy-sentiment')).toBeNull();

      expect(host.querySelector('.sentiment-layout')).toBeNull();
    });

    it('preserves authorized Legacy access with older Info responses', async () => {
      const {
        host,
        fetchMarketSentiment,
        fetchMarketSentimentSummary,
        fetchMarketDataOfMarkets
      } = await create(undefined, user('DEFAULT', true), false);

      expect(fetchMarketDataOfMarkets).toHaveBeenCalledTimes(1);

      expect(fetchMarketSentiment).not.toHaveBeenCalled();

      expect(fetchMarketSentimentSummary).not.toHaveBeenCalled();

      expect(host.querySelector('.legacy-sentiment')).not.toBeNull();
    });

    it('handles unavailable summary data without affecting benchmarks', async () => {
      const { summary, fixture, host, fetchBenchmarks } = await create(
        'CNN',
        user('DEFAULT', false)
      );

      summary.next({ sentiment: null });

      fixture.detectChanges();

      expect(host.textContent).toContain('Fear & Greed Index unavailable');

      expect(host.querySelector('.sentiment-history')).toBeNull();

      expect(fetchBenchmarks).toHaveBeenCalledTimes(1);
    });

    it('handles summary request errors without affecting benchmarks', async () => {
      const { summary, fixture, host, fetchBenchmarks } = await create(
        'CNN',
        user('DEFAULT', false)
      );

      summary.error(new Error('Summary unavailable'));

      fixture.detectChanges();

      expect(host.textContent).toContain('Fear & Greed Index unavailable');

      expect(fetchBenchmarks).toHaveBeenCalledTimes(1);
    });
  });
});
