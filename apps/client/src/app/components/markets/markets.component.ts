import { UserService } from '@ghostfolio/client/services/user/user.service';
import { DEFAULT_LOCALE } from '@ghostfolio/common/config';
import { resetHours } from '@ghostfolio/common/helper';
import {
  Benchmark,
  InfoItem,
  LineChartItem,
  MarketDataOfMarketsResponse,
  MarketSentimentResponse,
  User
} from '@ghostfolio/common/interfaces';
import { hasPermission, permissions } from '@ghostfolio/common/permissions';
import { FearAndGreedIndexMode, ToggleOption } from '@ghostfolio/common/types';
import { GfBenchmarkComponent } from '@ghostfolio/ui/benchmark';
import { GfFearAndGreedGaugeComponent } from '@ghostfolio/ui/fear-and-greed-gauge';
import { GfFearAndGreedIndexComponent } from '@ghostfolio/ui/fear-and-greed-index';
import { GfLineChartComponent } from '@ghostfolio/ui/line-chart';
import { DataService } from '@ghostfolio/ui/services';
import { GfToggleComponent } from '@ghostfolio/ui/toggle';

import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  computed,
  CUSTOM_ELEMENTS_SCHEMA,
  DestroyRef,
  inject,
  OnInit,
  signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { isNumber } from 'lodash-es';
import { DeviceDetectorService } from 'ngx-device-detector';
import { catchError, distinctUntilChanged, map, of, switchMap } from 'rxjs';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    GfBenchmarkComponent,
    GfFearAndGreedGaugeComponent,
    GfFearAndGreedIndexComponent,
    GfLineChartComponent,
    GfToggleComponent
  ],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  selector: 'gf-markets',
  styleUrls: ['./markets.scss'],
  templateUrl: './markets.html'
})
export class GfMarketsComponent implements OnInit {
  protected readonly DEFAULT_LOCALE = DEFAULT_LOCALE;

  protected readonly benchmarks = signal<Benchmark[] | undefined>(undefined);

  protected readonly deviceType = computed(
    () => this.deviceDetectorService.deviceInfo().deviceType
  );

  protected readonly fearAndGreedIndexModeOptions: ToggleOption<FearAndGreedIndexMode>[] =
    [
      { label: $localize`Stocks`, value: 'STOCKS' },
      { label: $localize`Cryptocurrencies`, value: 'CRYPTOCURRENCIES' }
    ];
  protected readonly legacyVisible = signal(false);
  protected fearAndGreedIndex: number | undefined;
  protected fearAndGreedIndexMode: FearAndGreedIndexMode = 'STOCKS';
  protected hasPermissionToReadMarketDataOfMarkets = false;
  protected historicalDataItems: LineChartItem[] = [];
  protected isLoadingFearAndGreedIndex = false;

  protected readonly fearLabel = $localize`Fear`;
  protected readonly greedLabel = $localize`Greed`;
  protected readonly numberOfDays = 365;
  protected readonly sentimentLabel = $localize`:@@marketSentimentTitle:Fear & Greed Index`;
  protected readonly sentiment =
    signal<MarketSentimentResponse['sentiment']>(null);
  protected readonly sentimentVisible = signal(false);
  protected readonly sentimentLoading = signal(false);
  protected hasPermissionToOpenBenchmarkDetails = false;
  protected user: User;

  private fearAndGreedIndexData?: MarketDataOfMarketsResponse['fearAndGreedIndex'];

  private readonly info: InfoItem;

  private readonly changeDetectorRef = inject(ChangeDetectorRef);
  private readonly dataService = inject(DataService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly deviceDetectorService = inject(DeviceDetectorService);
  private readonly userService = inject(UserService);

  public constructor() {
    this.info = this.dataService.fetchInfo();

    const featureEnabled = hasPermission(
      this.info?.globalPermissions,
      permissions.enableFearAndGreedIndex
    );

    const mode =
      this.info?.fearAndGreedMode ?? (featureEnabled ? 'LEGACY' : 'OFF');

    this.userService.stateChanged
      .pipe(
        map((state) => {
          this.user = state?.user;
          this.hasPermissionToOpenBenchmarkDetails = !!this.user;
          this.hasPermissionToReadMarketDataOfMarkets = hasPermission(
            this.user?.permissions,
            permissions.readMarketDataOfMarkets
          );
          this.changeDetectorRef.markForCheck();
          return {
            userId: this.user?.id,
            canReadLegacy: this.hasPermissionToReadMarketDataOfMarkets,
            visible:
              !!this.user &&
              (mode !== 'OFF' || this.hasPermissionToReadMarketDataOfMarkets) &&
              this.user.settings?.viewMode !== 'ZEN'
          };
        }),
        distinctUntilChanged(
          (previous, current) =>
            previous.userId === current.userId &&
            previous.visible === current.visible &&
            previous.canReadLegacy === current.canReadLegacy
        ),
        switchMap(({ visible, canReadLegacy }) => {
          const cnn = visible && mode === 'CNN';
          const legacy =
            visible && (mode === 'LEGACY' || (mode === 'OFF' && canReadLegacy));
          this.sentimentVisible.set(cnn);
          this.legacyVisible.set(legacy);
          this.sentiment.set(null);
          this.sentimentLoading.set(cnn);
          this.fearAndGreedIndexData = undefined;
          this.historicalDataItems = [];
          this.fearAndGreedIndex = legacy
            ? this.info.fearAndGreedStocksMarketPrice
            : undefined;
          this.isLoadingFearAndGreedIndex = legacy && canReadLegacy;

          if (cnn) {
            const request = canReadLegacy
              ? this.dataService.fetchMarketSentiment({
                  includeHistoricalData: this.numberOfDays
                })
              : this.dataService.fetchMarketSentimentSummary();

            return request.pipe(
              map(({ sentiment }) => ({ sentiment, legacyData: undefined })),
              catchError(() => of({ sentiment: null, legacyData: undefined }))
            );
          }

          if (legacy && canReadLegacy) {
            return this.dataService
              .fetchMarketDataOfMarkets({
                includeHistoricalData: this.numberOfDays
              })
              .pipe(
                map(({ fearAndGreedIndex }) => ({
                  sentiment: null,
                  legacyData: fearAndGreedIndex
                })),
                catchError(() => of({ sentiment: null, legacyData: undefined }))
              );
          }

          return of({ sentiment: null, legacyData: undefined });
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(({ sentiment, legacyData }) => {
        this.sentiment.set(sentiment);
        this.sentimentLoading.set(false);
        this.fearAndGreedIndexData = legacyData;
        if (legacyData) {
          this.initializeFearAndGreedIndex();
        }
        this.isLoadingFearAndGreedIndex = false;
        this.changeDetectorRef.markForCheck();
      });
  }

  public ngOnInit() {
    this.dataService
      .fetchBenchmarks()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        error: () => {
          this.benchmarks.set([]);
        },
        next: ({ benchmarks }) => {
          this.benchmarks.set(benchmarks ?? []);
        }
      });
  }

  protected formatSentimentTimestamp(timestamp: string): string {
    return new Intl.DateTimeFormat(
      this.user?.settings?.locale ?? DEFAULT_LOCALE,
      {
        dateStyle: 'short',
        timeStyle: 'short'
      }
    ).format(new Date(timestamp));
  }

  protected onChangeFearAndGreedIndexMode(
    aFearAndGreedIndexMode: FearAndGreedIndexMode
  ) {
    this.fearAndGreedIndexMode = aFearAndGreedIndexMode;

    this.initializeFearAndGreedIndex();
  }

  private initializeFearAndGreedIndex() {
    this.fearAndGreedIndex =
      this.fearAndGreedIndexData?.[this.fearAndGreedIndexMode]?.marketPrice;

    const historicalDataItems = (
      this.fearAndGreedIndexData?.[this.fearAndGreedIndexMode]
        ?.historicalData ?? []
    ).filter((item): item is LineChartItem => {
      return isNumber(item.value);
    });

    if (isNumber(this.fearAndGreedIndex)) {
      historicalDataItems.push({
        date: resetHours(new Date()).toISOString(),
        value: this.fearAndGreedIndex
      });
    }

    this.historicalDataItems = historicalDataItems;
  }
}
