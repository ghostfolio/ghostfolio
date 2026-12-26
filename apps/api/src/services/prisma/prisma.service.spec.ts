import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

import { PrismaService } from './prisma.service';

jest.mock('@prisma/adapter-pg', () => ({
  PrismaPg: jest.fn()
}));

jest.mock('@prisma/client', () => ({
  PrismaClient: jest.fn()
}));

describe('PrismaService', () => {
  const databaseUrl = 'postgresql://localhost/test';

  function createService(logLevels?: string) {
    return new PrismaService(
      new ConfigService({
        DATABASE_URL: databaseUrl,
        LOG_LEVELS: logLevels
      })
    );
  }

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('uses minimal error formatting', () => {
    createService();

    expect(PrismaPg).toHaveBeenCalledWith({
      connectionString: databaseUrl
    });

    expect(PrismaClient).toHaveBeenCalledWith({
      adapter: jest.mocked(PrismaPg).mock.instances[0],
      errorFormat: 'minimal',
      log: []
    });
  });

  it.each(['debug', 'verbose'])(
    'preserves query logging at the %s log level',
    (level) => {
      createService(JSON.stringify([level]));

      expect(PrismaClient).toHaveBeenCalledWith({
        adapter: jest.mocked(PrismaPg).mock.instances[0],
        errorFormat: 'minimal',
        log: [{ emit: 'stdout', level: 'query' }]
      });
    }
  );

  it('does not enable query logging at ordinary log levels', () => {
    createService(JSON.stringify(['log', 'error', 'warn']));

    expect(PrismaClient).toHaveBeenCalledWith({
      adapter: jest.mocked(PrismaPg).mock.instances[0],
      errorFormat: 'minimal',
      log: []
    });
  });

  it('handles invalid log level configuration', () => {
    createService('invalid-json');

    expect(PrismaClient).toHaveBeenCalledWith({
      adapter: jest.mocked(PrismaPg).mock.instances[0],
      errorFormat: 'minimal',
      log: []
    });
  });
});
