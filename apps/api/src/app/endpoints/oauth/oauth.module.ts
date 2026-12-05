import { AccessModule } from '@ghostfolio/api/services/access/access.module';
import { ConfigurationModule } from '@ghostfolio/api/services/configuration/configuration.module';
import { RedisCacheModule } from '@ghostfolio/api/services/redis-cache/redis-cache.module';

import { Module } from '@nestjs/common';

import { OAuthAuthorizeController } from './oauth-authorize.controller';
import { OAuthAuthorizeService } from './oauth-authorize.service';
import { OAuthClientService } from './oauth-client.service';
import { OAuthMetadataController } from './oauth-metadata.controller';
import { OAuthStorageService } from './oauth-storage.service';
import { OAuthTokenController } from './oauth-token.controller';
import { OAuthTokenService } from './oauth-token.service';

@Module({
  controllers: [
    OAuthAuthorizeController,
    OAuthMetadataController,
    OAuthTokenController
  ],
  exports: [
    OAuthAuthorizeService,
    OAuthClientService,
    OAuthStorageService,
    OAuthTokenService
  ],
  imports: [AccessModule, ConfigurationModule, RedisCacheModule],
  providers: [
    OAuthAuthorizeService,
    OAuthClientService,
    OAuthStorageService,
    OAuthTokenService
  ]
})
export class OAuthModule {}
