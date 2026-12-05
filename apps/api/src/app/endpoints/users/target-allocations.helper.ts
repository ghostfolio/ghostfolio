import { transformDataSourceInRequest } from '@ghostfolio/api/helper/data-source.helper';
import type { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import {
  getAssetProfileIdentifier,
  splitAssetProfileIdentifier
} from '@ghostfolio/common/helper';

import { BadRequestException } from '@nestjs/common';
import { DataSource } from '@prisma/client';

const MAXIMUM_TOTAL = 1 + 1e-9;

function splitIdentifier(identifier: string) {
  const assetProfile = splitAssetProfileIdentifier(identifier);

  if (!assetProfile?.symbol.trim() || /\p{Cc}/u.test(assetProfile.symbol)) {
    throw new BadRequestException('Invalid target allocation identifier');
  }

  return assetProfile;
}

function validateWeight(weight: number) {
  if (!Number.isFinite(weight) || weight < 0 || weight > 1) {
    throw new BadRequestException(
      'Target allocation weights must be between 0 and 1'
    );
  }
}

export function applyTargetAllocationsPatch({
  configurationService,
  patch,
  savedTargets
}: {
  configurationService: ConfigurationService;
  patch?: Record<string, number | null>;
  savedTargets?: Record<string, number>;
}): Record<string, number> | undefined {
  if (patch === undefined || Object.keys(patch).length === 0) {
    return savedTargets;
  }

  const targets = { ...savedTargets };
  const updatedIdentifiers = new Set<string>();

  for (const [identifier, weight] of Object.entries(patch)) {
    const { dataSource: incomingDataSource, symbol } =
      splitIdentifier(identifier);
    const dataSource = transformDataSourceInRequest({
      configurationService,
      dataSource: incomingDataSource
    });

    if (!dataSource || !Object.hasOwn(DataSource, dataSource)) {
      throw new BadRequestException('Invalid target allocation data source');
    }

    const canonicalIdentifier = getAssetProfileIdentifier({
      dataSource,
      symbol
    });

    if (updatedIdentifiers.has(canonicalIdentifier)) {
      throw new BadRequestException('Duplicate target allocation identifier');
    }

    updatedIdentifiers.add(canonicalIdentifier);

    if (weight === null) {
      delete targets[canonicalIdentifier];
    } else {
      validateWeight(weight);
      targets[canonicalIdentifier] = weight;
    }
  }

  let total = 0;

  for (const [identifier, weight] of Object.entries(targets)) {
    if (!Object.hasOwn(DataSource, splitIdentifier(identifier).dataSource)) {
      throw new BadRequestException(
        'Invalid saved target allocation data source'
      );
    }

    validateWeight(weight);
    total += weight;
  }

  if (total > MAXIMUM_TOTAL) {
    throw new BadRequestException(
      'Target allocation weights must total at most 1'
    );
  }

  return savedTargets === undefined && Object.keys(targets).length === 0
    ? undefined
    : targets;
}
