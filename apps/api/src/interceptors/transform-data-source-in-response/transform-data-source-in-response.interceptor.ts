import {
  encodeDataSource,
  getMaskedGhostfolioDataSource,
  isDataSourceEncodedInResponse
} from '@ghostfolio/api/helper/data-source.helper';
import { redactPaths } from '@ghostfolio/api/helper/object.helper';
import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { splitAssetProfileIdentifier } from '@ghostfolio/common/helper';
import type { UserSettings } from '@ghostfolio/common/interfaces';
import { hasRole } from '@ghostfolio/common/permissions';

import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor
} from '@nestjs/common';
import { DataSource } from '@prisma/client';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

@Injectable()
export class TransformDataSourceInResponseInterceptor<
  T
> implements NestInterceptor<T, any> {
  private encodedDataSourceMap: {
    [dataSource: string]: string;
  } = {};

  public constructor(
    private readonly configurationService: ConfigurationService
  ) {
    if (this.configurationService.get('ENABLE_FEATURE_SUBSCRIPTION')) {
      this.encodedDataSourceMap = Object.keys(DataSource).reduce(
        (encodedDataSourceMap, dataSource) => {
          if (isDataSourceEncodedInResponse(DataSource[dataSource])) {
            encodedDataSourceMap[dataSource] = encodeDataSource(
              DataSource[dataSource]
            );
          }

          return encodedDataSourceMap;
        },
        {}
      );
    }
  }

  public intercept(
    context: ExecutionContext,
    next: CallHandler<T>
  ): Observable<any> {
    const controllerName = context.getClass().name;
    const isExportMode = controllerName === 'ExportController';
    const userHandler =
      controllerName === 'UserController'
        ? context.getHandler().name
        : undefined;
    const { user } = context.switchToHttp().getRequest();

    return next.handle().pipe(
      map((data: any) => {
        if (this.configurationService.get('ENABLE_FEATURE_SUBSCRIPTION')) {
          const valueMap = hasRole(user, 'ADMIN')
            ? {}
            : { ...this.encodedDataSourceMap };

          if (isExportMode) {
            const ghostfolioDataSources = this.configurationService.get(
              'DATA_SOURCES_GHOSTFOLIO_DATA_PROVIDER'
            ) as DataSource[];

            for (const dataSource of ghostfolioDataSources) {
              valueMap[dataSource] = getMaskedGhostfolioDataSource({
                dataSource,
                ghostfolioDataSources
              });
            }
          }

          if (userHandler === 'getUser') {
            data = { ...data, settings: data.settings && { ...data.settings } };
          } else if (userHandler === 'updateUserSetting') {
            data = { ...data };
          }

          data.dataProviderInfo = undefined;

          if (Object.keys(valueMap).length === 0) {
            return data;
          }

          data = redactPaths({
            valueMap,
            object: data,
            paths: [
              '["filters.dataSource"]',
              'activities[*].assetProfile.dataSource',
              'activities[*].dataSource',
              'assetProfile.dataSource',
              'benchmarks[*].dataSource',
              'errors[*].dataSource',
              'fearAndGreedIndex.CRYPTOCURRENCIES.dataSource',
              'fearAndGreedIndex.STOCKS.dataSource',
              'holdings[*].assetProfile.dataSource',
              'holdings[*].dataSource',
              'items[*].dataSource',
              'latestActivities[*].assetProfile.dataSource',
              'settings["filters.dataSource"]',
              'watchlist[*].dataSource'
            ]
          });

          const settings: UserSettings | undefined =
            userHandler === 'getUser'
              ? data.settings
              : userHandler === 'updateUserSetting'
                ? data
                : undefined;

          if (settings?.targetAllocations) {
            settings.targetAllocations = Object.fromEntries(
              Object.entries(settings.targetAllocations).map(
                ([key, weight]) => {
                  const assetProfile = splitAssetProfileIdentifier(key);

                  if (
                    assetProfile &&
                    Object.hasOwn(valueMap, assetProfile.dataSource)
                  ) {
                    return [
                      `${valueMap[assetProfile.dataSource]}-${assetProfile.symbol}`,
                      weight
                    ];
                  }

                  return [key, weight];
                }
              )
            );
          }
        }

        return data;
      })
    );
  }
}
