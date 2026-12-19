import { BrokerImportDto } from '@ghostfolio/api/services/import/broker/broker-import.dto';

import { BrokerImportController } from './broker-import.controller';

jest.mock(
  '@ghostfolio/api/services/import/broker/broker-import.service',
  () => ({ BrokerImportService: class BrokerImportService {} })
);
jest.mock('@ghostfolio/api/services/import/import.service', () => ({
  ImportService: class ImportService {}
}));

describe('Broker endpoint ownership and restrictions', () => {
  const input = {
    format: 'DIRECTA',
    csv: 'synthetic',
    accountId: 'own',
    useOperationDate: true
  } as BrokerImportDto;
  function context(impersonated = false, restricted = false) {
    const run = jest.fn();
    const user = {
      id: 'owner',
      settings: { settings: { isRestrictedView: restricted } }
    };
    return {
      run,
      user,
      controller: new BrokerImportController(
        { run } as never,
        { getMaxActivitiesToImport: () => 123 } as never,
        { user, impersonation: { isActive: impersonated } } as never
      )
    };
  }
  it('binds both calls to the authenticated user and upstream activity limit', () => {
    const { controller, run, user } = context();
    controller.preview(input);
    controller.import(input);
    expect(run.mock.calls).toEqual([
      [input, user, true, 123],
      [input, user, false, 123]
    ]);
  });
  it.each([
    [true, false],
    [false, true]
  ])(
    'blocks impersonated and restricted imports',
    (impersonated, restricted) => {
      const { controller, run } = context(impersonated, restricted);
      expect(() => controller.preview(input)).toThrow();
      expect(() => controller.import(input)).toThrow();
      expect(run).not.toHaveBeenCalled();
    }
  );
});
