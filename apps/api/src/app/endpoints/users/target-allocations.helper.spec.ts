import { encodeDataSource } from '@ghostfolio/api/helper/data-source.helper';
import type { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';

import { BadRequestException } from '@nestjs/common';
import { DataSource } from '@prisma/client';

import { applyTargetAllocationsPatch } from './target-allocations.helper';

describe('applyTargetAllocationsPatch', () => {
  const configurationService = {
    get: jest.fn((key: string) => {
      return {
        DATA_SOURCES_GHOSTFOLIO_DATA_PROVIDER: [DataSource.YAHOO],
        ENABLE_FEATURE_SUBSCRIPTION: true
      }[key];
    })
  } as unknown as ConfigurationService;
  const savedTargets = Object.freeze({ 'YAHOO-BND': 0.4, 'YAHOO-VTI': 0.5 });

  function applyPatch(patch?: Record<string, number | null>) {
    return applyTargetAllocationsPatch({
      configurationService,
      patch,
      savedTargets
    });
  }

  it('sets new targets and updates existing targets without mutating settings', () => {
    expect(applyPatch({ 'YAHOO-VTI': 0.3, 'YAHOO-VXUS': 0.2 })).toEqual({
      'YAHOO-BND': 0.4,
      'YAHOO-VTI': 0.3,
      'YAHOO-VXUS': 0.2
    });
    expect(savedTargets['YAHOO-VTI']).toBe(0.5);
  });

  it('clears one target, preserves another, and can save zero', () => {
    expect(applyPatch({ 'YAHOO-VTI': null, 'YAHOO-VXUS': 0 })).toEqual({
      'YAHOO-BND': 0.4,
      'YAHOO-VXUS': 0
    });
  });

  it('preserves saved targets for omitted, empty, and absent-key clears', () => {
    expect(applyPatch()).toEqual(savedTargets);
    expect(applyPatch({})).toEqual(savedTargets);
    expect(applyPatch({ 'YAHOO-VXUS': null })).toEqual(savedTargets);
    expect(
      applyTargetAllocationsPatch({
        configurationService,
        patch: { 'YAHOO-VXUS': null }
      })
    ).toBeUndefined();
  });

  it('clears all targets with explicit null entries', () => {
    expect(applyPatch({ 'YAHOO-BND': null, 'YAHOO-VTI': null })).toEqual({});
  });

  it('decodes hashes, resolves aliases, and preserves hyphenated symbols', () => {
    const encodedYahoo = encodeDataSource(DataSource.YAHOO);

    expect(
      applyPatch({ [`${encodedYahoo}-BRK-B`]: 0.1, 'GHOSTFOLIO-VTI': 0.2 })
    ).toEqual({
      'YAHOO-BND': 0.4,
      'YAHOO-BRK-B': 0.1,
      'YAHOO-VTI': 0.2
    });
  });

  it('rejects multiple incoming keys with the same canonical identifier', () => {
    expect(() => {
      applyPatch({ 'GHOSTFOLIO-VTI': null, 'YAHOO-VTI': 0.1 });
    }).toThrow(BadRequestException);
  });

  it.each([
    'UNKNOWN-VTI',
    '-VTI',
    'YAHOO',
    'YAHOO-',
    'YAHOO- ',
    'YAHOO-B\u0000ND',
    'constructor'
  ])('rejects the invalid identifier %s', (identifier) => {
    expect(() => {
      applyPatch({ [identifier]: null });
    }).toThrow(BadRequestException);
  });

  it.each([-0.1, 1.01, Infinity, NaN])(
    'rejects invalid weight %s',
    (weight) => {
      expect(() => {
        applyPatch({ 'YAHOO-VTI': weight });
      }).toThrow(BadRequestException);
    }
  );

  it('validates all surviving weights and the merged total', () => {
    expect(() => {
      applyPatch({ 'YAHOO-VTI': 0.7 });
    }).toThrow(BadRequestException);
    expect(() => {
      applyTargetAllocationsPatch({
        configurationService,
        patch: { 'YAHOO-VTI': 0.2 },
        savedTargets: { 'YAHOO-BND': -0.1 }
      });
    }).toThrow(BadRequestException);
    expect(applyPatch({ 'YAHOO-VTI': 0.6 + 5e-10 })).toEqual({
      'YAHOO-BND': 0.4,
      'YAHOO-VTI': 0.6 + 5e-10
    });
    expect(() => {
      applyPatch({ 'YAHOO-VTI': 0.6 + 2e-9 });
    }).toThrow(BadRequestException);
  });
});
