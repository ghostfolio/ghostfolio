import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import 'reflect-metadata';

import { UpdateAssetProfileDataDto } from './update-asset-profile-data.dto';

describe('UpdateAssetProfileDataDto', () => {
  const getInvalidProperties = (assetProfileData: object) => {
    return validateSync(
      plainToInstance(UpdateAssetProfileDataDto, assetProfileData),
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
});
