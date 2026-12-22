import { ImportActivitiesService } from './import-activities.service';

type ParseAccount = (args: {
  content: Record<string, unknown>[];
  index: number;
  item: Record<string, unknown>;
  userAccounts: Array<{ id: string; name: string }>;
}) => string | undefined;

describe('ImportActivitiesService.parseAccount', () => {
  const accounts = [
    { id: 'account-1', name: 'First' },
    { id: 'account-2', name: 'Second' }
  ];
  const content = [{ Account: 'First' }];
  const service = Object.create(ImportActivitiesService.prototype) as {
    parseAccount: ParseAccount;
  };

  function parse(item: Record<string, unknown>) {
    return service.parseAccount({
      content,
      index: 0,
      item,
      userAccounts: accounts
    });
  }

  it('matches an account id', () => {
    expect(parse({ account: 'account-2' })).toBe('account-2');
  });

  it('matches an account name case-insensitively', () => {
    expect(parse({ Account: 'fIrSt' })).toBe('account-1');
  });

  it('treats an empty account value as no account', () => {
    expect(parse({ account: '' })).toBeUndefined();
    expect(parse({})).toBeUndefined();
  });

  it('rejects a non-empty unknown account value', () => {
    let thrown: unknown;

    try {
      parse({ account: 'Original name' });
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toEqual({
      activities: content,
      message: 'activities.0.account ("Original name") is not valid'
    });
  });
});
