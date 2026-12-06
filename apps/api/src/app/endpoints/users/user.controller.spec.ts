import { CustomThrottlerGuard } from '@ghostfolio/api/guards/custom-throttler.guard';
import { ImpersonationGuard } from '@ghostfolio/api/guards/impersonation.guard';
import { encodeDataSource } from '@ghostfolio/api/helper/data-source.helper';
import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { PropertyService } from '@ghostfolio/api/services/property/property.service';
import { UserService } from '@ghostfolio/api/services/user/user.service';
import type { UserSettings } from '@ghostfolio/common/interfaces';
import { permissions } from '@ghostfolio/common/permissions';
import { getScopesOfOwnAccess } from '@ghostfolio/common/scopes';

import {
  ExecutionContext,
  INestApplication,
  ValidationPipe,
  VersioningType
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuthGuard } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import { DataSource } from '@prisma/client';
import { StatusCodes } from 'http-status-codes';

import { UserController } from './user.controller';

describe('PUT /api/v1/user/setting', () => {
  const initialSettings = Object.freeze({
    colorScheme: 'DARK',
    targetAllocations: Object.freeze({ 'YAHOO-BND': 0.4, 'YAHOO-VTI': 0.5 })
  });
  const configuration = {
    DATA_SOURCES_GHOSTFOLIO_DATA_PROVIDER: [DataSource.YAHOO],
    ENABLE_FEATURE_SUBSCRIPTION: true
  };
  const updateUserSetting = jest.fn(
    async ({ userSettings }: { userSettings: UserSettings }) => {
      savedSettings = Object.freeze(userSettings);

      return savedSettings;
    }
  );
  let savedSettings: UserSettings;
  let isDemo: boolean;
  let app: INestApplication;
  let url: string;

  function put(body: string, impersonate = false) {
    return fetch(`${url}/setting`, {
      body,
      headers: {
        'content-type': 'application/json',
        ...(impersonate ? { 'x-test-impersonation': 'true' } : {})
      },
      method: 'PUT'
    });
  }

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [UserController],
      providers: [
        {
          provide: ConfigurationService,
          useValue: {
            get: (key: keyof typeof configuration) => configuration[key]
          }
        },
        { provide: JwtService, useValue: {} },
        { provide: PropertyService, useValue: {} },
        {
          provide: UserService,
          useValue: {
            getUser: () => ({ settings: savedSettings }),
            updateUserSetting
          }
        }
      ]
    })
      .overrideGuard(CustomThrottlerGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(AuthGuard('jwt'))
      .useValue({
        canActivate(context: ExecutionContext) {
          context.switchToHttp().getRequest().user = {
            id: 'authenticated-user',
            permissions: isDemo ? [] : [permissions.updateUserSettings],
            role: isDemo ? 'DEMO' : 'USER',
            settings: { settings: savedSettings }
          };

          return true;
        }
      })
      .overrideGuard(ImpersonationGuard)
      .useValue({
        canActivate(context: ExecutionContext) {
          const request = context.switchToHttp().getRequest();
          const isActive = request.headers['x-test-impersonation'] === 'true';
          request.impersonation = {
            isActive,
            scopes: getScopesOfOwnAccess(),
            userId: isActive ? 'viewed-user' : request.user.id
          };

          return true;
        }
      })
      .compile();

    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    app.enableVersioning({ defaultVersion: '1', type: VersioningType.URI });
    app.useGlobalPipes(
      new ValidationPipe({
        forbidNonWhitelisted: true,
        transform: true,
        whitelist: true
      })
    );
    await app.listen(0, '127.0.0.1');
    url = `${await app.getUrl()}/api/v1/user`;
  });

  beforeEach(() => {
    isDemo = false;
    savedSettings = initialSettings;
    updateUserSetting.mockClear();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('writes the canonical patch for the authenticated user and preserves unrelated settings', async () => {
    const response = await put(
      '{"targetAllocations":{"4534c002-VTI":null,"YAHOO-BRK-B":0}}'
    );

    expect(response.status).toBe(StatusCodes.OK);
    expect(updateUserSetting).toHaveBeenCalledWith({
      emitPortfolioChangedEvent: false,
      userId: 'authenticated-user',
      userSettings: {
        colorScheme: 'DARK',
        targetAllocations: { 'YAHOO-BND': 0.4, 'YAHOO-BRK-B': 0 }
      }
    });
  });

  it.each(['"__proto__":0', '"constructor":0', '"prototype":0'])(
    'rejects unsafe keys before Nest strips them (%s)',
    async (entry) => {
      const response = await put(
        `{"targetAllocations":{${entry},"YAHOO-VTI":0.2}}`
      );

      expect(response.status).toBe(StatusCodes.BAD_REQUEST);
      expect(await response.json()).toMatchObject({
        message: 'Invalid target allocation identifier'
      });
      expect(updateUserSetting).not.toHaveBeenCalled();
    }
  );

  it.each([
    'null',
    '[]',
    '0',
    'true',
    '"YAHOO-VTI"',
    '{"YAHOO-VTI":"0.2"}',
    '{"YAHOO-VTI":{"weight":0.2}}',
    '{"YAHOO-VTI":0.7}'
  ])(
    'rejects invalid target allocations without saving other settings (%s)',
    async (targets) => {
      const response = await put(
        `{"targetAllocations":${targets},"colorScheme":"LIGHT"}`
      );

      expect(response.status).toBe(StatusCodes.BAD_REQUEST);
      expect(updateUserSetting).not.toHaveBeenCalled();
    }
  );

  it('rejects target updates during impersonation', async () => {
    const response = await put(
      '{"targetAllocations":{"YAHOO-VTI":null}}',
      true
    );

    expect(response.status).toBe(StatusCodes.FORBIDDEN);
    expect(updateUserSetting).not.toHaveBeenCalled();
  });

  it('keeps the map absent on legacy users and preserves X-Ray preferences when the first target is saved', async () => {
    const xRayRules = {
      AllocationDriftRule: { isActive: true, thresholdMax: 0.1 },
      BuyingPower: { isActive: false }
    };
    savedSettings = { colorScheme: 'DARK', xRayRules };

    const preferenceUpdate = await put('{"colorScheme":"LIGHT"}');

    expect(preferenceUpdate.status).toBe(StatusCodes.OK);
    expect(savedSettings).toEqual({ colorScheme: 'LIGHT', xRayRules });

    const firstTarget = await put('{"targetAllocations":{"YAHOO-VTI":0.2}}');

    expect(firstTarget.status).toBe(StatusCodes.OK);
    expect(savedSettings).toEqual({
      colorScheme: 'LIGHT',
      targetAllocations: { 'YAHOO-VTI': 0.2 },
      xRayRules
    });
  });

  it('keeps the demo exception limited to a standalone benchmark change', async () => {
    isDemo = true;

    const rejected = await put(
      '{"benchmark":"VTI","targetAllocations":{"YAHOO-VTI":0.2}}'
    );

    expect(rejected.status).toBe(StatusCodes.FORBIDDEN);
    expect(updateUserSetting).not.toHaveBeenCalled();

    expect((await put('{"benchmark":"VTI"}')).status).toBe(StatusCodes.OK);
    expect(savedSettings.benchmark).toBe('VTI');
  });

  it('rejects a payload that tries to supply a different settings owner', async () => {
    const response = await put(
      '{"userId":"another-user","targetAllocations":{"YAHOO-VTI":0.2}}'
    );

    expect(response.status).toBe(StatusCodes.BAD_REQUEST);
    expect(updateUserSetting).not.toHaveBeenCalled();
  });

  const yahooProvider = encodeDataSource(DataSource.YAHOO);
  const holdingIdentifier = `${yahooProvider}-BRK-B`;

  it.each([holdingIdentifier, 'GHOSTFOLIO-BRK-B'])(
    'saves %s canonically and returns the holdings key on update and reload',
    async (identifier) => {
      const update = await put(
        JSON.stringify({ targetAllocations: { [identifier]: 0 } })
      );

      expect(update.status).toBe(StatusCodes.OK);
      expect(updateUserSetting).toHaveBeenCalledWith(
        expect.objectContaining({
          userSettings: {
            ...initialSettings,
            targetAllocations: {
              ...initialSettings.targetAllocations,
              'YAHOO-BRK-B': 0
            }
          }
        })
      );
      const expected = {
        [`${yahooProvider}-BND`]: 0.4,
        [`${yahooProvider}-VTI`]: 0.5,
        [holdingIdentifier]: 0
      };
      expect(await update.json()).toMatchObject({
        targetAllocations: expected
      });

      const reload = await fetch(url);

      expect(reload.status).toBe(StatusCodes.OK);
      expect(await reload.json()).toMatchObject({
        settings: { targetAllocations: expected }
      });
      expect(savedSettings.targetAllocations).toEqual({
        ...initialSettings.targetAllocations,
        'YAHOO-BRK-B': 0
      });
    }
  );

  it('clears one encoded target and keeps the other on update and reload', async () => {
    const update = await put(
      JSON.stringify({ targetAllocations: { [`${yahooProvider}-VTI`]: null } })
    );

    expect(update.status).toBe(StatusCodes.OK);
    expect((await update.json()).targetAllocations).toEqual({
      [`${yahooProvider}-BND`]: 0.4
    });

    const reload = await fetch(url);

    expect(reload.status).toBe(StatusCodes.OK);
    expect((await reload.json()).settings.targetAllocations).toEqual({
      [`${yahooProvider}-BND`]: 0.4
    });
    expect(savedSettings.targetAllocations).toEqual({ 'YAHOO-BND': 0.4 });
  });
});
