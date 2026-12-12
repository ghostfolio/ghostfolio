import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import 'reflect-metadata';

import { UpdateAssetProfileDto } from './update-asset-profile.dto';

describe('UpdateAssetProfileDto', () => {
  const getInvalidProperties = (assetProfileData: object) => {
    return validateSync(
      plainToInstance(UpdateAssetProfileDto, assetProfileData),
      {
        forbidNonWhitelisted: true,
        whitelist: true
      }
    ).map(({ property }) => {
      return property;
    });
  };

  it('accepts a holding with weight', () => {
    expect(
      getInvalidProperties({ holdings: [{ name: 'Apple', weight: 0.5 }] })
    ).toEqual([]);
  });

  it('accepts a holding with allocationInPercentage', () => {
    expect(
      getInvalidProperties({
        holdings: [{ allocationInPercentage: 0.5, name: 'Apple' }]
      })
    ).toEqual([]);
  });

  it('refuses a holding without an allocation', () => {
    expect(getInvalidProperties({ holdings: [{ name: 'Apple' }] })).toEqual([
      'holdings'
    ]);
  });

  it('refuses a holding which is null', () => {
    expect(getInvalidProperties({ holdings: [null] })).toEqual(['holdings']);
  });

  it('refuses a holding which is an array', () => {
    expect(getInvalidProperties({ holdings: [[]] })).toEqual(['holdings']);
    expect(
      getInvalidProperties({ holdings: [[{ name: 'Apple', weight: 0.5 }]] })
    ).toEqual(['holdings']);
  });

  it('accepts a country with code and weight', () => {
    expect(
      getInvalidProperties({ countries: [{ code: 'US', weight: 1 }] })
    ).toEqual([]);
  });

  it('refuses a country with a code which is not ISO 3166-1 alpha-2', () => {
    expect(
      getInvalidProperties({ countries: [{ code: 'USA', weight: 1 }] })
    ).toEqual(['countries']);
  });

  it('refuses a country with a weight above 1', () => {
    expect(
      getInvalidProperties({ countries: [{ code: 'US', weight: 100 }] })
    ).toEqual(['countries']);
  });

  it('refuses a country with an unknown field', () => {
    expect(
      getInvalidProperties({
        countries: [{ code: 'US', name: 'United States', weight: 1 }]
      })
    ).toEqual(['countries']);
  });

  it('refuses a country which is null', () => {
    expect(getInvalidProperties({ countries: [null] })).toEqual(['countries']);
  });

  it('refuses a country which is an array', () => {
    expect(getInvalidProperties({ countries: [[]] })).toEqual(['countries']);
    expect(
      getInvalidProperties({ countries: [[{ code: 'US', weight: 1 }]] })
    ).toEqual(['countries']);
  });

  it('accepts a sector with name and weight', () => {
    expect(
      getInvalidProperties({ sectors: [{ name: 'Technology', weight: 1 }] })
    ).toEqual([]);
  });

  it('refuses a sector without a name', () => {
    expect(getInvalidProperties({ sectors: [{ weight: 1 }] })).toEqual([
      'sectors'
    ]);
  });

  it('refuses a sector which is null', () => {
    expect(getInvalidProperties({ sectors: [null] })).toEqual(['sectors']);
  });

  it('refuses a sector which is an array', () => {
    expect(getInvalidProperties({ sectors: [[]] })).toEqual(['sectors']);
    expect(
      getInvalidProperties({ sectors: [[{ name: 'Technology', weight: 1 }]] })
    ).toEqual(['sectors']);
  });
});
