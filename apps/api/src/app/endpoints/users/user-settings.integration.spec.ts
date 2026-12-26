import { JwtStrategy } from '@ghostfolio/api/app/endpoints/auth/jwt.strategy';
import { PortfolioChangedEvent } from '@ghostfolio/api/events/portfolio-changed.event';
import { ImpersonationWriteGuard } from '@ghostfolio/api/guards/impersonation-write.guard';
import { AccessService } from '@ghostfolio/api/services/access/access.service';
import { ActivitiesService } from '@ghostfolio/api/services/activities/activities.service';
import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { I18nService } from '@ghostfolio/api/services/i18n/i18n.service';
import { ImpersonationService } from '@ghostfolio/api/services/impersonation/impersonation.service';
import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import { PropertyService } from '@ghostfolio/api/services/property/property.service';
import { SubscriptionService } from '@ghostfolio/api/services/subscription/subscription.service';
import { TagService } from '@ghostfolio/api/services/tag/tag.service';
import { UserService } from '@ghostfolio/api/services/user/user.service';
import { HEADER_KEY_IMPERSONATION } from '@ghostfolio/common/config';
import { SubscriptionType } from '@ghostfolio/common/enums';
import { UserSettings } from '@ghostfolio/common/interfaces';

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import { randomBytes, randomUUID } from 'node:crypto';

import { UserController } from './user.controller';

// Run against an isolated database with the application's Prisma migrations applied.
const databaseUrl = process.env.USER_SETTINGS_TEST_DATABASE_URL;
const describeDatabase = databaseUrl ? describe : describe.skip;

describeDatabase('User settings updates with PostgreSQL', () => {
  const secret = randomBytes(32).toString('hex');
  const jwt = new JwtService({ secret });
  const emitter = new EventEmitter2();
  const userId = randomUUID();
  const otherUserId = randomUUID();
  const demoUserId = randomUUID();
  const accessId = randomUUID();
  const initial = { baseCurrency: 'EUR', language: 'en', locale: 'it-IT' };

  let app: INestApplication;
  let baseUrl: string;
  let prisma: PrismaService;
  let service: UserService;
  let subscriptionType: SubscriptionType | undefined;

  beforeAll(async () => {
    const url = new URL(databaseUrl ?? '');
    if (
      url.protocol !== 'postgresql:' ||
      url.pathname !== '/ghostfolio_user_settings_test' ||
      !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    ) {
      throw new Error(
        'Use an isolated local ghostfolio_user_settings_test database'
      );
    }

    prisma = new PrismaService(
      new ConfigService({ DATABASE_URL: databaseUrl })
    );
    await prisma.user.createMany({
      data: [
        { id: userId },
        { id: otherUserId },
        { id: demoUserId, role: 'DEMO' }
      ]
    });
    await prisma.access.create({
      data: {
        id: accessId,
        expiresAt: new Date(Date.now() + 60_000),
        granteeUserId: userId,
        userId: otherUserId
      }
    });

    const configuration = {
      get: (key: string) => {
        if (key === 'ENABLE_FEATURE_SUBSCRIPTION') {
          return subscriptionType !== undefined;
        }
        if (key === 'JWT_SECRET_KEY') {
          return secret;
        }
        return undefined;
      }
    } as ConfigurationService;
    const properties = {
      getByKey: () => Promise.resolve(undefined)
    } as unknown as PropertyService;
    const module = await Test.createTestingModule({
      imports: [
        PassportModule.register({ defaultStrategy: 'jwt' }),
        ThrottlerModule.forRoot([{ limit: 100, ttl: 60_000 }])
      ],
      controllers: [UserController],
      providers: [
        JwtStrategy,
        ImpersonationService,
        UserService,
        { provide: ActivitiesService, useValue: {} },
        { provide: EventEmitter2, useValue: emitter },
        { provide: I18nService, useValue: {} },
        { provide: TagService, useValue: {} },
        { provide: APP_GUARD, useClass: ImpersonationWriteGuard },
        { provide: ConfigurationService, useValue: configuration },
        { provide: JwtService, useValue: jwt },
        { provide: PrismaService, useValue: prisma },
        { provide: PropertyService, useValue: properties },
        {
          provide: SubscriptionService,
          useValue: {
            getSubscription: () => Promise.resolve({ type: subscriptionType })
          }
        },
        {
          provide: AccessService,
          useValue: {
            isExpired: () => false,
            updateLastUsedAt: () => Promise.resolve()
          }
        }
      ]
    }).compile();

    service = module.get(UserService);
    app = module.createNestApplication({ logger: false });
    app.useGlobalPipes(
      new ValidationPipe({
        forbidNonWhitelisted: true,
        transform: true,
        whitelist: true
      })
    );
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  }, 20_000);

  beforeEach(async () => {
    subscriptionType = undefined;
    await prisma.settings.deleteMany({ where: { userId: otherUserId } });
    await prisma.settings.upsert({
      create: { settings: initial, userId },
      update: { settings: initial },
      where: { userId }
    });
  });

  afterEach(() => {
    emitter.removeAllListeners();
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    try {
      await app?.close();
      await prisma?.user.deleteMany({
        where: { id: { in: [userId, otherUserId, demoUserId] } }
      });
    } finally {
      await prisma?.$disconnect();
    }
  });

  async function put(
    body: object,
    owner: string | null = userId,
    access?: string
  ) {
    const headers = new Headers({ 'Content-Type': 'application/json' });
    if (owner) {
      headers.set('Authorization', `Bearer ${jwt.sign({ id: owner })}`);
    }
    if (access) {
      headers.set(HEADER_KEY_IMPERSONATION, access);
    }
    const response = await fetch(`${baseUrl}/user/setting`, {
      body: JSON.stringify(body),
      headers,
      method: 'PUT',
      signal: AbortSignal.timeout(10_000)
    });
    return {
      status: response.status,
      body: (await response.json()) as UserSettings
    };
  }

  async function readSettings(owner = userId) {
    const row = await prisma.settings.findUniqueOrThrow({
      where: { userId: owner }
    });
    return row.settings as UserSettings;
  }

  // Both controllers reach persistence before either calls the real service.
  // This holds both prepared documents on the original implementation.
  async function concurrentPuts(...bodies: object[]) {
    const update = service.updateUserSetting.bind(
      service
    ) as UserService['updateUserSetting'];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let arrivals = 0;
    const timeout = setTimeout(release, 8_000);
    const spy = jest
      .spyOn(service, 'updateUserSetting')
      .mockImplementation(async (args) => {
        if (++arrivals === bodies.length) {
          release();
        }
        await gate;
        if (arrivals !== bodies.length) {
          throw new Error('Requests did not reach persistence together');
        }
        return update(args);
      });

    try {
      const results = await Promise.all(bodies.map((body) => put(body)));
      expect(arrivals).toBe(bodies.length);
      expect(results.map(({ status }) => status)).toEqual(
        bodies.map(() => 200)
      );
      return results;
    } finally {
      clearTimeout(timeout);
      spy.mockRestore();
    }
  }

  it('preserves both concurrent updates to different settings', async () => {
    await concurrentPuts({ colorScheme: 'DARK' }, { locale: 'de-DE' });
    expect(await readSettings()).toMatchObject({
      colorScheme: 'DARK',
      locale: 'de-DE'
    });
  }, 15_000);

  it('serializes competing writes to the same setting', async () => {
    const results = await concurrentPuts(
      { colorScheme: 'DARK' },
      { colorScheme: 'LIGHT' }
    );

    expect(results.map(({ body }) => body.colorScheme)).toEqual([
      'DARK',
      'LIGHT'
    ]);
    expect(['DARK', 'LIGHT']).toContain((await readSettings()).colorScheme);
  }, 15_000);

  it('initializes one settings document for concurrent first writes', async () => {
    await prisma.settings.delete({ where: { userId } });

    await concurrentPuts({ colorScheme: 'DARK' }, { locale: 'de-DE' });

    expect(await readSettings()).toMatchObject({
      colorScheme: 'DARK',
      locale: 'de-DE'
    });
    expect(await prisma.settings.count({ where: { userId } })).toBe(1);
  }, 15_000);

  it('preserves explicit resets across unrelated concurrent writes', async () => {
    await prisma.settings.update({
      data: {
        settings: {
          ...initial,
          isRestrictedView: true,
          retirementDate: '2035-01-01'
        }
      },
      where: { userId }
    });

    await concurrentPuts(
      { isRestrictedView: false, retirementDate: null },
      { locale: 'de-DE' }
    );

    const settings = await readSettings();
    expect(settings).toMatchObject({ locale: 'de-DE' });
    expect(settings).not.toHaveProperty('isRestrictedView');
    expect(settings).not.toHaveProperty('retirementDate');
  }, 15_000);

  it('preserves a burst of independent settings updates', async () => {
    const changes = [
      { colorScheme: 'DARK' },
      { locale: 'de-DE' },
      { savingsRate: 0.2 },
      { retirementDate: '2035-01-01' },
      { emergencyFund: 1000 },
      { isRestrictedView: true }
    ];

    await concurrentPuts(...changes);

    expect(await readSettings()).toMatchObject(Object.assign({}, ...changes));
  }, 15_000);

  it('keeps the existing Basic and Premium settings projections', async () => {
    const premiumSettings = {
      benchmark: 'benchmark',
      holdingsViewMode: 'CHART',
      isExperimentalFeatures: true,
      isGhostfolioAiEnabled: true
    };
    for (const type of [SubscriptionType.Basic, SubscriptionType.Premium]) {
      await prisma.settings.update({
        data: { settings: { ...initial, ...premiumSettings } },
        where: { userId }
      });
      subscriptionType = type;
      expect((await put({ colorScheme: 'DARK' })).status).toBe(200);
      const settings = await readSettings();

      if (type === SubscriptionType.Basic) {
        expect(settings).not.toHaveProperty('benchmark');
        expect(settings).not.toHaveProperty('holdingsViewMode');
        expect(settings).not.toHaveProperty('isGhostfolioAiEnabled');
      } else {
        expect(settings).toMatchObject(premiumSettings);
      }
    }
  });

  it('enforces permissions and writes allowed impersonated preferences to the authenticated user', async () => {
    expect((await put({ locale: 'de-DE' }, null)).status).toBe(401);
    expect((await put({ locale: 'de-DE' }, demoUserId)).status).toBe(403);
    expect((await put({ dateRange: 'ytd' }, demoUserId)).status).toBe(200);
    expect((await put({ baseCurrency: 'USD' }, userId, accessId)).status).toBe(
      403
    );
    expect((await put({ locale: 'de-DE' }, userId, randomUUID())).status).toBe(
      403
    );
    expect(await readSettings()).toEqual(initial);

    expect((await put({ locale: 'de-DE' }, userId, accessId)).status).toBe(200);
    expect(await readSettings()).toMatchObject({ locale: 'de-DE' });
    expect(
      await prisma.settings.findUnique({ where: { userId: otherUserId } })
    ).toBeNull();
  });

  it('emits the portfolio event after its changes are visible on another connection', async () => {
    const reads: ReturnType<typeof readSettings>[] = [];
    const listener = jest.fn(() => {
      reads.push(readSettings());
    });
    emitter.on(PortfolioChangedEvent.getName(), listener);

    expect((await put({ locale: 'de-DE' })).status).toBe(200);
    expect(listener).not.toHaveBeenCalled();
    expect((await put({ baseCurrency: 'USD' })).status).toBe(200);

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(
      new PortfolioChangedEvent({ userId })
    );
    expect(await Promise.all(reads)).toEqual([
      expect.objectContaining({ baseCurrency: 'USD', locale: 'de-DE' })
    ]);
  });

  it('rolls back a rejected commit and emits no portfolio event', async () => {
    const listener = jest.fn();
    emitter.on(PortfolioChangedEvent.getName(), listener);

    await prisma.$executeRaw`
      CREATE FUNCTION reject_settings_commit() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'Rejected settings commit for test';
      END;
      $$ LANGUAGE plpgsql
    `;
    try {
      await prisma.$executeRaw`
        CREATE CONSTRAINT TRIGGER reject_settings_commit
        AFTER UPDATE ON "Settings" DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW WHEN (NEW."settings"->>'baseCurrency' = 'GBP')
        EXECUTE FUNCTION reject_settings_commit()
      `;
      try {
        expect((await put({ baseCurrency: 'GBP' })).status).toBe(500);
        expect(await readSettings()).toEqual(initial);
        expect(listener).not.toHaveBeenCalled();
      } finally {
        await prisma.$executeRaw`DROP TRIGGER reject_settings_commit ON "Settings"`;
      }
    } finally {
      await prisma.$executeRaw`DROP FUNCTION reject_settings_commit()`;
    }
  });

  it('times out under contention without blocking another user or emitting a change', async () => {
    const listener = jest.fn();
    emitter.on(PortfolioChangedEvent.getName(), listener);

    await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
        const [blocked, independent] = await Promise.all([
          put({ baseCurrency: 'USD' }),
          put({ locale: 'de-DE' }, otherUserId)
        ]);

        expect(blocked.status).toBe(500);
        expect(independent.status).toBe(200);
        expect(await readSettings()).toEqual(initial);
        expect(await readSettings(otherUserId)).toMatchObject({
          locale: 'de-DE'
        });
        expect(listener).not.toHaveBeenCalled();
      },
      { timeout: 8000 }
    );

    expect((await put({ baseCurrency: 'USD' })).status).toBe(200);
    expect(await readSettings()).toMatchObject({ baseCurrency: 'USD' });
    expect(listener).toHaveBeenCalledTimes(1);
  }, 15_000);

  it('does not recreate settings if their owner is deleted after authentication', async () => {
    const deletedUserId = randomUUID();
    await prisma.user.create({
      data: { id: deletedUserId, settings: { create: { settings: initial } } }
    });
    const update = service.updateUserSetting.bind(
      service
    ) as UserService['updateUserSetting'];
    const spy = jest
      .spyOn(service, 'updateUserSetting')
      .mockImplementationOnce(async (args) => {
        await service.deleteUser({ id: deletedUserId });
        return update(args);
      });

    try {
      expect((await put({ locale: 'de-DE' }, deletedUserId)).status).toBe(404);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(
        await prisma.settings.findUnique({
          where: { userId: deletedUserId }
        })
      ).toBeNull();
    } finally {
      await prisma.user.deleteMany({ where: { id: deletedUserId } });
    }
  });
});
