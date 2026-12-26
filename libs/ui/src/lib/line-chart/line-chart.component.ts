import {
  getChartBorderColor,
  getTimeAxisOptions,
  getValueAxisOptions,
  getVerticalHoverLinePlugin
} from '@ghostfolio/common/chart-helper';
import { primaryColorRgb, secondaryColorRgb } from '@ghostfolio/common/config';
import { getBackgroundColor, getLocale } from '@ghostfolio/common/helper';
import {
  LineChartItem,
  NullableLineChartItem
} from '@ghostfolio/common/interfaces';
import type { ColorScheme } from '@ghostfolio/common/types';

import {
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  type ElementRef,
  Input,
  OnChanges,
  OnDestroy,
  SimpleChanges,
  ViewChild
} from '@angular/core';
import {
  type AnimationsSpec,
  Chart,
  type ChartData,
  Filler,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  TimeScale,
  Tooltip,
  type TooltipOptions
} from 'chart.js';
import 'chartjs-adapter-date-fns';
import ms from 'ms';
import { NgxSkeletonLoaderModule } from 'ngx-skeleton-loader';

import {
  getTimeSeriesTooltipOptions,
  onPrefersColorSchemeChange,
  registerChartConfiguration
} from '../chart';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgxSkeletonLoaderModule],
  selector: 'gf-line-chart',
  styleUrls: ['./line-chart.component.scss'],
  templateUrl: './line-chart.component.html'
})
export class GfLineChartComponent
  implements AfterViewInit, OnChanges, OnDestroy
{
  @Input() aspectRatio = 16 / 9;
  @Input() sentimentBands = false;
  @Input() benchmarkDataItems: NullableLineChartItem[] = [];
  @Input() benchmarkLabel = '';
  @Input() colorScheme?: ColorScheme;
  @Input() currency?: string;
  @Input() historicalDataItems: LineChartItem[] | null;
  @Input() isAnimated = false;
  @Input() label: string;
  @Input() locale = getLocale();
  @Input() showGradient = false;
  @Input() showLegend = false;
  @Input() showLoader = true;
  @Input() showXAxis = false;
  @Input() showYAxis = false;
  @Input() unit: string;
  @Input() yMax: number;
  @Input() yMaxLabel: string;
  @Input() yMin: number;
  @Input() yMinLabel: string;

  @ViewChild('chartCanvas') chartCanvas: ElementRef<HTMLCanvasElement>;

  public chart?: Chart<'line'>;
  public isLoading = true;

  private readonly ANIMATION_DURATION = ms('1.2 seconds');
  private readonly GRADIENT_OPACITY = 0.25;

  public constructor(private changeDetectorRef: ChangeDetectorRef) {
    Chart.register(
      Filler,
      LineController,
      LineElement,
      PointElement,
      LinearScale,
      TimeScale,
      Tooltip
    );

    registerChartConfiguration();

    onPrefersColorSchemeChange(() => {
      if (this.chart && !this.colorScheme) {
        this.chart.destroy();
        this.chart = undefined;

        this.initialize();
      }
    });
  }

  public ngAfterViewInit() {
    if (this.historicalDataItems) {
      setTimeout(() => {
        // Wait for the chartCanvas
        this.initialize();

        this.changeDetectorRef.markForCheck();
      });
    }
  }

  public ngOnChanges(changes: SimpleChanges) {
    if (changes.colorScheme && this.chart) {
      this.chart.destroy();
      this.chart = undefined;
    }

    if (this.historicalDataItems || this.historicalDataItems === null) {
      setTimeout(() => {
        // Wait for the chartCanvas
        this.initialize();

        this.changeDetectorRef.markForCheck();
      });
    }
  }

  public ngOnDestroy() {
    this.chart?.destroy();
  }

  private initialize() {
    this.isLoading = true;
    const benchmarkPrices: (number | null)[] = [];
    const labels: string[] = [];
    const marketPrices: number[] = [];

    this.historicalDataItems?.forEach((historicalDataItem, index) => {
      benchmarkPrices.push(this.benchmarkDataItems?.[index]?.value ?? null);
      labels.push(historicalDataItem.date);
      marketPrices.push(historicalDataItem.value);
    });

    const data: ChartData<'line'> = {
      labels,
      datasets: [
        {
          borderColor: `rgb(${secondaryColorRgb.r}, ${secondaryColorRgb.g}, ${secondaryColorRgb.b})`,
          borderWidth: 1,
          data: benchmarkPrices,
          fill: false,
          label: this.benchmarkLabel,
          pointRadius: 0,
          spanGaps: false
        },
        {
          backgroundColor: this.showGradient
            ? ({ chart }) => {
                return this.getGradient(chart);
              }
            : 'transparent',
          borderColor: `rgb(${primaryColorRgb.r}, ${primaryColorRgb.g}, ${primaryColorRgb.b})`,
          borderWidth: 2,
          data: marketPrices,
          fill: true,
          label: this.label,
          // Do not calculate the gradient for each point
          pointBackgroundColor: 'transparent',
          pointRadius: 0
        }
      ]
    };

    if (this.chartCanvas) {
      const animations = {
        x: this.getAnimationConfigurationForAxis({ labels, axis: 'x' }),
        y: this.getAnimationConfigurationForAxis({ labels, axis: 'y' })
      };

      if (this.chart) {
        this.chart.data = data;
        this.chart.options.plugins ??= {};
        this.chart.options.plugins.tooltip =
          this.getTooltipPluginConfiguration();
        this.chart.options.animations = this.isAnimated
          ? animations
          : undefined;

        this.chart.update();
      } else {
        this.chart = new Chart<'line'>(this.chartCanvas.nativeElement, {
          data,
          options: {
            animations: this.isAnimated ? animations : undefined,
            aspectRatio: this.aspectRatio,
            elements: {
              point: {
                hoverBackgroundColor: getBackgroundColor(this.colorScheme),
                hoverRadius: 2
              }
            },
            interaction: { intersect: false, mode: 'index' },
            plugins: {
              legend: {
                align: 'start',
                display: this.showLegend,
                position: 'bottom'
              },
              tooltip: this.getTooltipPluginConfiguration(),
              verticalHoverLine: {
                color: getChartBorderColor(this.colorScheme)
              }
            },
            scales: {
              x: getTimeAxisOptions({
                colorScheme: this.colorScheme,
                display: this.showXAxis,
                locale: this.locale
              }),
              y: {
                ...getValueAxisOptions({
                  colorScheme: this.colorScheme,
                  display: this.showYAxis,
                  highlightedValues: [this.yMax, this.yMin],
                  tickCallback: (tickValue, index, ticks) => {
                    if (index === 0 || index === ticks.length - 1) {
                      // Only print last and first legend entry

                      if (index === 0 && this.yMinLabel) {
                        return this.yMinLabel;
                      }

                      if (index === ticks.length - 1 && this.yMaxLabel) {
                        return this.yMaxLabel;
                      }

                      if (typeof tickValue === 'number') {
                        return tickValue.toLocaleString(this.locale, {
                          maximumFractionDigits: 2,
                          minimumFractionDigits: 2,
                          useGrouping: true
                        });
                      }

                      return tickValue;
                    }

                    return '';
                  }
                }),
                max: this.yMax,
                min: this.yMin,
                type: 'linear'
              }
            },
            spanGaps: true
          },
          plugins: [
            getVerticalHoverLinePlugin(this.chartCanvas, this.colorScheme),
            ...(this.sentimentBands
              ? [
                  {
                    id: 'sentimentBands',
                    beforeDraw(chart: Chart<'line'>) {
                      const { chartArea, ctx, scales } = chart;
                      if (!chartArea || !scales.y) return;
                      ctx.save();
                      for (const [low, high, color] of [
                        [0, 25, '#d94e48'],
                        [25, 45, '#ed943e'],
                        [45, 55, '#dfbf42'],
                        [55, 75, '#a1bd50'],
                        [75, 100, '#3fa269']
                      ] as const) {
                        const top = scales.y.getPixelForValue(high);
                        const bottom = scales.y.getPixelForValue(low);
                        ctx.globalAlpha = 0.08;
                        ctx.fillStyle = color;
                        ctx.fillRect(
                          chartArea.left,
                          top,
                          chartArea.width,
                          bottom - top
                        );
                      }
                      ctx.restore();
                    }
                  }
                ]
              : [])
          ],
          type: 'line'
        });
      }
    }

    this.isLoading = false;
  }

  private getAnimationConfigurationForAxis({
    axis,
    labels
  }: {
    axis: 'x' | 'y';
    labels: string[];
  }): Partial<AnimationsSpec<'line'>[string]> {
    const delayBetweenPoints = this.ANIMATION_DURATION / labels.length;

    return {
      delay(context) {
        if (context.type !== 'data' || context[`${axis}Started`]) {
          return 0;
        }

        context[`${axis}Started`] = true;
        return context.dataIndex * delayBetweenPoints;
      },
      duration: delayBetweenPoints,
      easing: 'linear',
      from: NaN,
      type: 'number'
    };
  }

  private getGradient(chart: Chart): CanvasGradient | string {
    const { chartArea, ctx, scales } = chart;

    if (!chartArea) {
      // The chart area is not available before the first layout
      return 'transparent';
    }

    // Relative position of the origin (the base line of the fill) in the
    // chart area: 0 is the top edge, 1 is the bottom edge
    const originOffset = Math.min(
      Math.max((scales.y.getBasePixel() - chartArea.top) / chartArea.height, 0),
      1
    );

    if (!Number.isFinite(originOffset)) {
      return 'transparent';
    }

    const colorAtEdge = `rgba(${primaryColorRgb.r}, ${primaryColorRgb.g}, ${primaryColorRgb.b}, ${this.GRADIENT_OPACITY})`;
    const colorAtOrigin = `rgba(${primaryColorRgb.r}, ${primaryColorRgb.g}, ${primaryColorRgb.b}, 0)`;

    const gradient = ctx.createLinearGradient(
      0,
      chartArea.top,
      0,
      chartArea.bottom
    );

    // The color is strongest at the edges of the chart area and transparent at
    // the origin. Thus, the fill is correct for positive and negative values.
    gradient.addColorStop(0, originOffset > 0 ? colorAtEdge : colorAtOrigin);
    gradient.addColorStop(originOffset, colorAtOrigin);
    gradient.addColorStop(1, originOffset < 1 ? colorAtEdge : colorAtOrigin);

    return gradient;
  }

  private getTooltipPluginConfiguration(): Partial<TooltipOptions<'line'>> {
    return getTimeSeriesTooltipOptions<'line'>({
      colorScheme: this.colorScheme,
      currency: this.currency,
      locale: this.locale,
      unit: this.unit
    });
  }
}
