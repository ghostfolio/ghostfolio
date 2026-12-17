import { getTooltipOptions, transformTickToAbbreviation } from './chart-helper';

describe('getTooltipOptions', () => {
  const getLabel = ({
    currency,
    locale,
    unit,
    y
  }: {
    currency?: string;
    locale: string;
    unit?: string;
    y: number;
  }) => {
    const { callbacks } = getTooltipOptions({
      currency,
      locale,
      unit,
      colorScheme: 'LIGHT'
    });

    return (callbacks?.label as (context: unknown) => string)({
      dataset: { label: 'Performance' },
      parsed: { y, x: 0 }
    });
  };

  it('formats the value with the locale for a currency', () => {
    expect(getLabel({ currency: 'EUR', locale: 'en-US', y: 1234.5 })).toBe(
      'Performance: 1,234.50 EUR'
    );
  });

  it('formats the value with the locale for a unit', () => {
    expect(getLabel({ locale: 'fr', unit: '%', y: 0.86 })).toBe(
      'Performance: 0,86 %'
    );
  });

  it('formats the value with the locale and grouping for a unit', () => {
    expect(getLabel({ locale: 'de', unit: '%', y: 1234.5 })).toBe(
      'Performance: 1.234,50 %'
    );
  });

  it('formats the value with the locale without a unit', () => {
    expect(getLabel({ locale: 'de', y: 1234.5 })).toBe('Performance: 1.234,50');
  });
});

describe('transformTickToAbbreviation', () => {
  it('should return 0 for zero', () => {
    expect(transformTickToAbbreviation({ locale: 'en-US', value: 0 })).toBe(
      '0'
    );
  });

  it('should format small values with two decimals', () => {
    expect(transformTickToAbbreviation({ locale: 'de', value: 0.1 })).toBe(
      '0,10'
    );
    expect(transformTickToAbbreviation({ locale: 'de', value: -999 })).toBe(
      '-999,00'
    );
    expect(transformTickToAbbreviation({ locale: 'en-US', value: 0.1 })).toBe(
      '0.10'
    );
  });

  it('should abbreviate thousands', () => {
    expect(transformTickToAbbreviation({ locale: 'de', value: 1500 })).toBe(
      '1,5K'
    );
    expect(transformTickToAbbreviation({ locale: 'de', value: 250000 })).toBe(
      '250K'
    );
    expect(transformTickToAbbreviation({ locale: 'de', value: 5000.5 })).toBe(
      '5,0005K'
    );
    expect(transformTickToAbbreviation({ locale: 'en-US', value: 1500 })).toBe(
      '1.5K'
    );
  });

  it('should abbreviate millions', () => {
    expect(transformTickToAbbreviation({ locale: 'de', value: 2500000 })).toBe(
      '2,5M'
    );
    expect(
      transformTickToAbbreviation({ locale: 'de', value: 1500000000 })
    ).toBe('1500M');
    expect(
      transformTickToAbbreviation({ locale: 'en-US', value: 2500000 })
    ).toBe('2.5M');
    expect(
      transformTickToAbbreviation({ locale: 'en-US', value: 1200500 })
    ).toBe('1.2005M');
  });
});
