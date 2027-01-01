import { AccountService } from '@ghostfolio/api/services/account/account.service';
import { ActivitiesService } from '@ghostfolio/api/services/activities/activities.service';
import { MarketDataService } from '@ghostfolio/api/services/market-data/market-data.service';
import { TagService } from '@ghostfolio/api/services/tag/tag.service';

import { Type as ActivityType } from '@prisma/client';

import { ExportService } from './export.service';

describe('ExportService', () => {
  const accountId = 'account-with-cash';
  const userId = 'user-id';
  const date = new Date('2026-01-01T00:00:00.000Z');
  const account = {
    balances: [{ date, value: 100 }],
    currency: 'USD',
    id: accountId,
    name: 'Cash account'
  };
  const accounts = jest.fn().mockResolvedValue([account]);
  const getActivities = jest.fn().mockResolvedValue({ activities: [] });
  const service = new ExportService(
    { accounts } as unknown as AccountService,
    { getActivities } as unknown as ActivitiesService,
    {} as MarketDataService,
    { getTagsForUser: jest.fn().mockResolvedValue([]) } as unknown as TagService
  );

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('includes the requested account and its balance history even without activities', async () => {
    const filters = [{ id: accountId, type: 'ACCOUNT' as const }];
    const result = await service.export({ filters, userId, userSettings: {} });

    expect(accounts).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: [accountId] }, userId }
      })
    );
    expect(result.accounts).toEqual([
      expect.objectContaining({
        id: accountId,
        balances: [{ date: date.toISOString(), value: 100 }]
      })
    ]);
    expect(result.activities).toEqual([]);
  });

  it('does not include an unrelated balance when filtering by activity type', async () => {
    const result = await service.export({
      activityTypes: [ActivityType.BUY],
      filters: [{ id: accountId, type: 'ACCOUNT' }],
      userId,
      userSettings: {}
    });

    expect(result.accounts).toEqual([]);
  });

  it('still excludes accounts when explicit activity IDs match no activity', async () => {
    const result = await service.export({
      activityIds: ['missing-activity'],
      userId,
      userSettings: {}
    });

    expect(result.accounts).toEqual([]);
  });

  it('preserves account balances on an unfiltered full export', async () => {
    const result = await service.export({ userId, userSettings: {} });

    expect(result.accounts).toEqual([
      expect.objectContaining({ id: accountId })
    ]);
  });
});
