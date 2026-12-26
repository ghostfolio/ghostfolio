import { ConfigurationService } from './configuration.service';

describe('ConfigurationService market sentiment', () => {
  const keys = [
    'ACCESS_TOKEN_SALT',
    'JWT_SECRET_KEY',
    'ENABLE_FEATURE_FEAR_AND_GREED_INDEX'
  ] as const;

  const originalEnvironment = Object.fromEntries(
    keys.map((key) => [key, process.env[key]])
  );

  beforeEach(() => {
    process.env.ACCESS_TOKEN_SALT = 'test-access-token-salt';
    process.env.JWT_SECRET_KEY = 'test-jwt-secret-key';

    delete process.env.ENABLE_FEATURE_FEAR_AND_GREED_INDEX;
  });

  afterEach(() => {
    for (const key of keys) {
      const value = originalEnvironment[key];

      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });

  it('preserves the disabled feature flag by default', () => {
    const configuration = new ConfigurationService();

    expect(configuration.get('ENABLE_FEATURE_FEAR_AND_GREED_INDEX')).toBe(
      false
    );
    expect(configuration.getFearAndGreedMode()).toBe('OFF');
  });

  it('preserves explicit feature deactivation', () => {
    process.env.ENABLE_FEATURE_FEAR_AND_GREED_INDEX = 'false';

    const configuration = new ConfigurationService();

    expect(configuration.getFearAndGreedMode()).toBe('OFF');
  });

  it('selects the new index when the feature is enabled', () => {
    process.env.ENABLE_FEATURE_FEAR_AND_GREED_INDEX = 'true';

    const configuration = new ConfigurationService();

    expect(configuration.get('ENABLE_FEATURE_FEAR_AND_GREED_INDEX')).toBe(true);
    expect(configuration.getFearAndGreedMode()).toBe('CNN');
  });

  it('selects FearGreedFlow as the default provider', () => {
    const configuration = new ConfigurationService();

    expect(configuration.getFearAndGreedSource()).toBe('FEAR_GREED_FLOW');
  });
});
