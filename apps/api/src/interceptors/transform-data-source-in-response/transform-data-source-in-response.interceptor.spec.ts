import { encodeDataSource } from '@ghostfolio/api/helper/data-source.helper';
import type { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { getAssetProfileIdentifier } from '@ghostfolio/common/helper';
import type { UserSettings } from '@ghostfolio/common/interfaces';

import type { ExecutionContext } from '@nestjs/common';
import { DataSource, Role } from '@prisma/client';
import { firstValueFrom, of } from 'rxjs';

import { TransformDataSourceInResponseInterceptor } from './transform-data-source-in-response.interceptor';

describe('TransformDataSourceInResponseInterceptor target allocations', () => {
  const savedTargets = Object.freeze({
    'COINGECKO-BRK-B': 0.1,
    'GHOSTFOLIO-BRK-B': 0.2,
    'MANUAL-BRK-B': 0.3,
    'YAHOO-BRK-B': 0,
    'YAHOO-BND': 0.4
  });
  const settings = Object.freeze({
    'filters.dataSource': DataSource.YAHOO,
    targetAllocations: savedTargets
  });

  function createSerializer(subscriptionEnabled: boolean, role: Role) {
    const config = {
      DATA_SOURCES_GHOSTFOLIO_DATA_PROVIDER: [DataSource.YAHOO],
      ENABLE_FEATURE_SUBSCRIPTION: subscriptionEnabled
    };
    const interceptor = new TransformDataSourceInResponseInterceptor({
      get: (key: keyof typeof config) => config[key]
    } as ConfigurationService);

    return <T>(controller: string, handler: string, data: T): Promise<T> => {
      const context = {
        getClass: () => ({ name: controller }),
        getHandler: () => ({ name: handler }),
        switchToHttp: () => ({ getRequest: () => ({ user: { role } }) })
      } as unknown as ExecutionContext;

      return firstValueFrom(
        interceptor.intercept(context, { handle: () => of(data) })
      );
    };
  }

  describe.each(['getUser', 'updateUserSetting'])('%s', (handler) => {
    async function serializeSettings(
      serialize: ReturnType<typeof createSerializer>,
      source: UserSettings
    ) {
      return handler === 'getUser'
        ? (
            await serialize(
              'UserController',
              handler,
              Object.freeze({ settings: source })
            )
          ).settings
        : serialize('UserController', handler, source);
    }

    it.each([
      { subscriptionEnabled: false, role: Role.USER },
      { subscriptionEnabled: true, role: Role.ADMIN }
    ])(
      'returns canonical keys for $role with subscription=$subscriptionEnabled',
      async ({ role, subscriptionEnabled }) => {
        expect(
          await serializeSettings(
            createSerializer(subscriptionEnabled, role),
            settings
          )
        ).toEqual(settings);
      }
    );

    it('uses the holdings provider mapping and preserves canonical source settings', async () => {
      const serialize = createSerializer(true, Role.USER);
      const holdings = [
        DataSource.COINGECKO,
        DataSource.GHOSTFOLIO,
        DataSource.MANUAL,
        DataSource.YAHOO
      ].map((dataSource) => ({
        assetProfile: { dataSource, symbol: 'BRK-B' }
      }));
      const holdingsResponse = await serialize(
        'PortfolioController',
        'getHoldings',
        { holdings }
      );
      const clientIdentifiers = holdingsResponse.holdings.map(
        ({ assetProfile }) => getAssetProfileIdentifier(assetProfile)
      );
      const encodedYahoo = encodeDataSource(DataSource.YAHOO);

      const result = await serializeSettings(serialize, settings);

      expect(result.targetAllocations).toEqual({
        [`${encodeDataSource(DataSource.COINGECKO)}-BRK-B`]: 0.1,
        'GHOSTFOLIO-BRK-B': 0.2,
        'MANUAL-BRK-B': 0.3,
        [`${encodedYahoo}-BRK-B`]: 0,
        [`${encodedYahoo}-BND`]: 0.4
      });
      expect(Object.keys(result.targetAllocations)).toEqual(
        expect.arrayContaining(clientIdentifiers)
      );
      expect(result['filters.dataSource']).toBe(encodedYahoo);
      expect(settings['filters.dataSource']).toBe(DataSource.YAHOO);
      expect(settings.targetAllocations).toBe(savedTargets);
      expect(Object.keys(savedTargets)).toContain('YAHOO-BRK-B');
    });

    it.each([{}, { targetAllocations: {} }])(
      'preserves missing and empty maps (%j)',
      async (source) => {
        const result = await serializeSettings(
          createSerializer(true, Role.USER),
          Object.freeze(source)
        );

        expect(result).toStrictEqual(source);
      }
    );
  });

  it('leaves target keys on other controllers alone', async () => {
    const serialize = createSerializer(true, Role.USER);
    const result = await serialize('ExportController', 'getExport', {
      targetAllocations: savedTargets
    });

    expect(result.targetAllocations).toEqual(savedTargets);
  });
});
