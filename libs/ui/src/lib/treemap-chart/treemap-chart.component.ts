import {
  getAnnualizedPerformancePercent,
  getIntervalFromDateRange
} from '@ghostfolio/common/calculation-helper';
import { getTooltipOptions } from '@ghostfolio/common/chart-helper';
import {
  canOpenHoldingDetail,
  getHoldingName,
  getLocale
} from '@ghostfolio/common/helper';
import {
  AssetProfileIdentifier,
  PortfolioPosition
} from '@ghostfolio/common/interfaces';
import { ColorScheme, DateRange } from '@ghostfolio/common/types';

import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  input,
  OnChanges,
  OnDestroy,
  output,
  viewChild
} from '@angular/core';
import { Big } from 'big.js';
import type {
  ActiveElement,
  ChartData,
  TooltipItem,
  TooltipOptions
} from 'chart.js';
import { Chart, LinearScale, Tooltip } from 'chart.js';
import { TreemapController, TreemapElement } from 'chartjs-chart-treemap';
import { isUUID } from 'class-validator';
import { differenceInDays, max } from 'date-fns';
import { orderBy, round } from 'lodash-es';
import { NgxSkeletonLoaderModule } from 'ngx-skeleton-loader';
import OpenColor from 'open-color';

import { onPrefersColorSchemeChange } from '../chart';
import type {
  GetColorParams,
  GfTreemapDataPoint,
  GfTreemapScriptableContext
} from './interfaces/interfaces';

const { gray, green, red } = OpenColor;

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgxSkeletonLoaderModule],
  selector: 'gf-treemap-chart',
  styleUrls: ['./treemap-chart.component.scss'],
  templateUrl: './treemap-chart.component.html'
})
export class GfTreemapChartComponent
  implements AfterViewInit, OnChanges, OnDestroy
{
  public readonly baseCurrency = input.required<string>();
  public readonly colorScheme = input<ColorScheme>();
  public readonly cursor = input.required<string>();
  public readonly dateRange = input.required<DateRange>();
  public readonly holdings = input<PortfolioPosition[]>();
  public readonly locale = input<string>(getLocale());

  public readonly treemapChartClicked = output<AssetProfileIdentifier>();

  protected isLoading = true;

  private chart: Chart<'treemap'>;
  private readonly chartCanvas =
    viewChild.required<ElementRef<HTMLCanvasElement>>('chartCanvas');

  public constructor() {
    Chart.register(LinearScale, Tooltip, TreemapController, TreemapElement);

    onPrefersColorSchemeChange(() => {
      if (this.chart && !this.colorScheme()) {
        this.initialize();
      }
    });
  }

  public ngAfterViewInit() {
    this.initialize();
  }

  public ngOnChanges() {
    this.initialize();
  }

  public ngOnDestroy() {
    this.chart?.destroy();
  }

  private getColor({
    annualizedNetPerformancePercent,
    negativeNetPerformancePercentsRange,
    positiveNetPerformancePercentsRange
  }: GetColorParams) {
    if (Math.abs(annualizedNetPerformancePercent) === 0) {
      return {
        backgroundColor: gray[3],
        fontColor: gray[9]
      };
    }

    if (annualizedNetPerformancePercent > 0) {
      let backgroundIndex: number;
      const range =
        positiveNetPerformancePercentsRange.max -
        positiveNetPerformancePercentsRange.min;

      if (
        annualizedNetPerformancePercent >=
        positiveNetPerformancePercentsRange.max - range * 0.25
      ) {
        backgroundIndex = 9;
      } else if (
        annualizedNetPerformancePercent >=
        positiveNetPerformancePercentsRange.max - range * 0.5
      ) {
        backgroundIndex = 7;
      } else if (
        annualizedNetPerformancePercent >=
        positiveNetPerformancePercentsRange.max - range * 0.75
      ) {
        backgroundIndex = 5;
      } else {
        backgroundIndex = 3;
      }

      return {
        backgroundColor: green[backgroundIndex],
        fontColor: green[backgroundIndex <= 4 ? 9 : 0]
      };
    } else {
      let backgroundIndex: number;
      const range =
        negativeNetPerformancePercentsRange.min -
        negativeNetPerformancePercentsRange.max;

      if (
        annualizedNetPerformancePercent <=
        negativeNetPerformancePercentsRange.min + range * 0.25
      ) {
        backgroundIndex = 9;
      } else if (
        annualizedNetPerformancePercent <=
        negativeNetPerformancePercentsRange.min + range * 0.5
      ) {
        backgroundIndex = 7;
      } else if (
        annualizedNetPerformancePercent <=
        negativeNetPerformancePercentsRange.min + range * 0.75
      ) {
        backgroundIndex = 5;
      } else {
        backgroundIndex = 3;
      }

      return {
        backgroundColor: red[backgroundIndex],
        fontColor: red[backgroundIndex <= 4 ? 9 : 0]
      };
    }
  }

  private getHolding(
    chart: Chart<'treemap'>,
    activeElement: ActiveElement
  ): PortfolioPosition | undefined {
    if (!activeElement) {
      return undefined;
    }

    const dataset = orderBy(
      chart.data.datasets[activeElement.datasetIndex].tree,
      ['allocationInPercentage'],
      ['desc']
    ) as PortfolioPosition[];

    return dataset[activeElement.index];
  }

  private initialize() {
    const holdings = this.holdings();

    if (!holdings) {
      return;
    }

    this.isLoading = true;

    const { endDate, startDate } = getIntervalFromDateRange({
      dateRange: this.dateRange()
    });

    const netPerformancePercentsWithCurrencyEffect = holdings.map(
      ({ dateOfFirstActivity, netPerformancePercentWithCurrencyEffect }) => {
        return getAnnualizedPerformancePercent({
          daysInMarket: differenceInDays(
            endDate,
            max([dateOfFirstActivity ?? new Date(0), startDate])
          ),
          netPerformancePercentage: new Big(
            netPerformancePercentWithCurrencyEffect
          )
        }).toNumber();
      }
    );

    const positiveNetPerformancePercents =
      netPerformancePercentsWithCurrencyEffect.filter(
        (annualizedNetPerformancePercent) => {
          return annualizedNetPerformancePercent > 0;
        }
      );

    const positiveNetPerformancePercentsRange = {
      max: Math.max(...positiveNetPerformancePercents),
      min: Math.min(...positiveNetPerformancePercents)
    };

    const negativeNetPerformancePercents =
      netPerformancePercentsWithCurrencyEffect.filter(
        (annualizedNetPerformancePercent) => {
          return annualizedNetPerformancePercent < 0;
        }
      );

    const negativeNetPerformancePercentsRange = {
      max: Math.max(...negativeNetPerformancePercents),
      min: Math.min(...negativeNetPerformancePercents)
    };

    const data: ChartData<'treemap'> = {
      datasets: [
        {
          backgroundColor: (context: GfTreemapScriptableContext) => {
            const raw = context.raw as GfTreemapDataPoint;

            if (!raw) {
              return undefined;
            }

            let annualizedNetPerformancePercent =
              getAnnualizedPerformancePercent({
                daysInMarket: differenceInDays(
                  endDate,
                  max([raw._data.dateOfFirstActivity ?? new Date(0), startDate])
                ),
                netPerformancePercentage: new Big(
                  raw._data.netPerformancePercentWithCurrencyEffect
                )
              }).toNumber();

            annualizedNetPerformancePercent = round(
              annualizedNetPerformancePercent,
              2
            );

            const { backgroundColor } = this.getColor({
              annualizedNetPerformancePercent,
              negativeNetPerformancePercentsRange,
              positiveNetPerformancePercentsRange
            });

            return backgroundColor;
          },
          borderRadius: 4,
          key: 'allocationInPercentage',
          labels: {
            align: 'left',
            color: (context: GfTreemapScriptableContext) => {
              const raw = context.raw as GfTreemapDataPoint;

              if (!raw) {
                return undefined;
              }

              let annualizedNetPerformancePercent =
                getAnnualizedPerformancePercent({
                  daysInMarket: differenceInDays(
                    endDate,
                    max([
                      raw._data.dateOfFirstActivity ?? new Date(0),
                      startDate
                    ])
                  ),
                  netPerformancePercentage: new Big(
                    raw._data.netPerformancePercentWithCurrencyEffect
                  )
                }).toNumber();

              annualizedNetPerformancePercent = round(
                annualizedNetPerformancePercent,
                2
              );

              const { fontColor } = this.getColor({
                annualizedNetPerformancePercent,
                negativeNetPerformancePercentsRange,
                positiveNetPerformancePercentsRange
              });

              return fontColor;
            },
            display: true,
            font: [{ size: 16 }, { lineHeight: 1.5, size: 14 }],
            formatter: (context: GfTreemapScriptableContext) => {
              const raw = context.raw as GfTreemapDataPoint;

              const name = raw._data.assetProfile.name;
              const symbol = raw._data.assetProfile.symbol;

              return [
                isUUID(symbol) ? (name ?? symbol) : symbol,
                `${(
                  raw._data.netPerformancePercentWithCurrencyEffect * 100
                ).toLocaleString(this.locale(), {
                  maximumFractionDigits: 2,
                  minimumFractionDigits: 2,
                  signDisplay: 'exceptZero',
                  useGrouping: true
                })}%`
              ];
            },
            hoverColor: undefined,
            position: 'top'
          },
          spacing: 1,
          // @ts-expect-error: should be PortfolioPosition[]
          tree: this.holdings()
        }
      ]
    };

    if (this.chartCanvas()) {
      if (this.chart) {
        this.chart.data = data;
        this.chart.options.plugins ??= {};
        this.chart.options.plugins.tooltip =
          this.getTooltipPluginConfiguration();

        this.chart.update();
      } else {
        this.chart = new Chart<'treemap'>(this.chartCanvas().nativeElement, {
          data,
          options: {
            animation: false,
            onClick: (_, activeElements, chart: Chart<'treemap'>) => {
              try {
                const holding = this.getHolding(chart, activeElements[0]);

                if (holding && canOpenHoldingDetail(holding)) {
                  this.treemapChartClicked.emit({
                    dataSource: holding.assetProfile.dataSource,
                    symbol: holding.assetProfile.symbol
                  });
                }
              } catch {}
            },
            onHover: (event, chartElements, chart: Chart<'treemap'>) => {
              if (this.cursor()) {
                const holding = this.getHolding(chart, chartElements[0]);

                (event.native?.target as HTMLElement).style.cursor =
                  holding && canOpenHoldingDetail(holding)
                    ? this.cursor()
                    : 'default';
              }
            },
            plugins: {
              tooltip: this.getTooltipPluginConfiguration()
            }
          },
          type: 'treemap'
        });
      }
    }

    this.isLoading = false;
  }

  private getTooltipPluginConfiguration(): Partial<TooltipOptions<'treemap'>> {
    return {
      ...getTooltipOptions({
        colorScheme: this.colorScheme(),
        currency: this.baseCurrency(),
        locale: this.locale()
      }),
      // @ts-expect-error: no need to set all attributes in callbacks
      callbacks: {
        label: (context: TooltipItem<'treemap'>) => {
          const raw = context.raw as GfTreemapDataPoint;

          const allocationInPercentage = `${(
            raw._data.allocationInPercentage * 100
          ).toLocaleString(this.locale(), {
            maximumFractionDigits: 2,
            minimumFractionDigits: 2,
            useGrouping: true
          })}%`;
          const name = getHoldingName(raw._data.assetProfile);

          const netPerformanceInPercentageWithSign = `${(
            raw._data.netPerformancePercentWithCurrencyEffect * 100
          ).toLocaleString(this.locale(), {
            maximumFractionDigits: 2,
            minimumFractionDigits: 2,
            signDisplay: 'exceptZero',
            useGrouping: true
          })}%`;

          if (raw._data.valueInBaseCurrency !== null) {
            const value = raw._data.valueInBaseCurrency;

            return [
              `${name} (${allocationInPercentage})`,
              `${value?.toLocaleString(this.locale(), {
                maximumFractionDigits: 2,
                minimumFractionDigits: 2,
                useGrouping: true
              })} ${this.baseCurrency()}`,
              '',
              $localize`Change` + ' (' + $localize`Performance` + ')',
              `${raw._data.netPerformanceWithCurrencyEffect.toLocaleString(
                this.locale(),
                {
                  maximumFractionDigits: 2,
                  minimumFractionDigits: 2,
                  signDisplay: 'exceptZero',
                  useGrouping: true
                }
              )} ${this.baseCurrency()} (${netPerformanceInPercentageWithSign})`
            ];
          } else {
            return [
              `${name} (${allocationInPercentage})`,
              '',
              $localize`Performance`,
              netPerformanceInPercentageWithSign
            ];
          }
        },
        title: () => {
          return '';
        }
      },
      xAlign: 'center',
      yAlign: 'center'
    };
  }
}
