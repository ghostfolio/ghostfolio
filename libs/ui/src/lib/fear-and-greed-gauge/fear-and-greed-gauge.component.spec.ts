import { resolveFearAndGreedIndex } from '@ghostfolio/common/helper';
import { translate } from '@ghostfolio/ui/i18n';

import '@angular/common/locales/global/it';
import { LOCALE_ID } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { GfFearAndGreedGaugeComponent } from './fear-and-greed-gauge.component';

describe('GfFearAndGreedGaugeComponent', () => {
  let fixture: ComponentFixture<GfFearAndGreedGaugeComponent>;
  let host: HTMLElement;

  async function create(locale = 'en-US', angularLocale = 'en-US') {
    await TestBed.configureTestingModule({
      imports: [GfFearAndGreedGaugeComponent],
      providers: [{ provide: LOCALE_ID, useValue: angularLocale }]
    }).compileComponents();

    fixture = TestBed.createComponent(GfFearAndGreedGaugeComponent);
    fixture.componentRef.setInput('locale', locale);
    host = fixture.nativeElement as HTMLElement;
  }

  function updateScore(score: number) {
    fixture.componentRef.setInput('score', score);
    fixture.detectChanges();
  }

  function displayedScore() {
    return host.querySelector('.h4')?.textContent?.trim();
  }

  function displayedSentiment() {
    return host.querySelector('.h4 + div')?.textContent?.trim();
  }

  function needleAngle() {
    const needle = host.querySelector<SVGGElement>('.needle');
    const transform = needle?.style.transform ?? '';

    expect(transform).toMatch(/^rotate\(-?[\d.]+deg\)$/);

    return Number(transform.replace('rotate(', '').replace('deg)', ''));
  }

  it.each([
    [0, -90],
    [25, -45],
    [25.1, -44.82],
    [45, -9],
    [45.1, -8.82],
    [50, 0],
    [54.3, 7.74],
    [55, 9],
    [55.1, 9.18],
    [70, 36],
    [74.9, 44.82],
    [75, 45],
    [100, 90]
  ])(
    'renders the correct needle position for score %s',
    async (score, expectedAngle) => {
      await create();

      updateScore(score);

      expect(needleAngle()).toBeCloseTo(expectedAngle, 8);
    }
  );

  it.each([
    [0, 0],
    [25, 0],
    [25.1, 35],
    [45, 35],
    [45.1, 50],
    [55, 50],
    [55.1, 65],
    [74.9, 65],
    [75, 100],
    [100, 100]
  ])(
    'preserves the official classification for score %s',
    async (score, representativeScore) => {
      await create();

      updateScore(score);

      const expected = translate(
        resolveFearAndGreedIndex(representativeScore).key
      );

      expect(expected).toBeTruthy();
      expect(displayedSentiment()).toBe(expected);
    }
  );

  it('distinguishes all five sentiment categories', async () => {
    await create();

    const labels = [0, 35, 50, 65, 100].map((score) => {
      updateScore(score);
      return displayedSentiment();
    });

    expect(labels.every(Boolean)).toBe(true);
    expect(new Set(labels).size).toBe(5);
  });

  it.each([
    [0, '0/100'],
    [54.3, '54.3/100'],
    [55.1, '55.1/100'],
    [70, '70/100'],
    [74.94, '74.9/100'],
    [100, '100/100']
  ])('renders score %s with at most one decimal', async (score, expected) => {
    await create();

    updateScore(score);

    expect(displayedScore()).toBe(expected);
  });

  it('uses the Italian decimal separator', async () => {
    await create('it');

    updateScore(54.3);

    expect(displayedScore()).toBe('54,3/100');
  });

  it('uses the user locale independently of the Angular locale', async () => {
    await create('it-IT', 'en-US');

    updateScore(54.3);

    expect(displayedScore()).toBe('54,3/100');
  });

  it('preserves English formatting with an Italian Angular locale', async () => {
    await create('en-US', 'it');

    updateScore(54.3);

    expect(displayedScore()).toBe('54.3/100');
  });

  it('updates numeric formatting when the user locale changes', async () => {
    await create('en-US');

    updateScore(54.3);

    expect(displayedScore()).toBe('54.3/100');

    fixture.componentRef.setInput('locale', 'it-IT');
    fixture.detectChanges();

    expect(displayedScore()).toBe('54,3/100');
    expect(needleAngle()).toBeCloseTo(7.74, 8);
  });

  it('renders five distinct SVG sectors', async () => {
    await create();

    updateScore(54.3);

    const sectors = Array.from(host.querySelectorAll('svg > path'));

    expect(sectors).toHaveLength(5);

    expect(
      new Set(sectors.map((sector) => sector.getAttribute('stroke'))).size
    ).toBe(5);

    expect(
      new Set(sectors.map((sector) => sector.getAttribute('d'))).size
    ).toBe(5);
  });

  it('updates the score and needle when the signal input changes', async () => {
    await create();

    updateScore(0);

    expect(displayedScore()).toBe('0/100');
    expect(needleAngle()).toBe(-90);

    updateScore(54.3);

    expect(displayedScore()).toBe('54.3/100');
    expect(needleAngle()).toBeCloseTo(7.74, 8);

    updateScore(100);

    expect(displayedScore()).toBe('100/100');
    expect(needleAngle()).toBe(90);
  });

  it('keeps the decorative SVG hidden from assistive technology', async () => {
    await create();

    updateScore(54.3);

    expect(host.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');

    expect(displayedScore()).toBe('54.3/100');
    expect(displayedSentiment()).toBeTruthy();
  });
});
