import { resolveFearAndGreedIndex } from '@ghostfolio/common/helper';
import { translate } from '@ghostfolio/ui/i18n';

import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input
} from '@angular/core';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'gf-fear-and-greed-gauge',
  styleUrls: ['./fear-and-greed-gauge.component.scss'],
  templateUrl: './fear-and-greed-gauge.component.html'
})
export class GfFearAndGreedGaugeComponent {
  public readonly locale = input.required<string>();
  public readonly score = input.required<number>();

  protected readonly formattedScore = computed(() =>
    this.score().toLocaleString(this.locale(), {
      maximumFractionDigits: 1,
      minimumFractionDigits: 0
    })
  );

  protected readonly sentiment = computed(() =>
    translate(resolveFearAndGreedIndex(this.score()).key)
  );

  protected readonly angle = computed(() => this.score() * 1.8 - 90);

  protected readonly sectors = [
    { start: 0, end: 25, color: '#d94e48' },
    { start: 25, end: 45, color: '#ed943e' },
    { start: 45, end: 55, color: '#dfbf42' },
    { start: 55, end: 75, color: '#a1bd50' },
    { start: 75, end: 100, color: '#3fa269' }
  ].map(({ start, end, color }) => {
    const point = (value: number) => {
      const radians = (value * Math.PI) / 100;
      return [100 - 76 * Math.cos(radians), 91 - 76 * Math.sin(radians)].join(
        ' '
      );
    };

    return {
      color,
      path: 'M ' + point(start + 1.2) + ' A 76 76 0 0 1 ' + point(end - 1.2)
    };
  });
}
