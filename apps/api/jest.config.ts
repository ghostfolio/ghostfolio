/* eslint-disable */

// Run tests in UTC for deterministic date-based calculations. Set TEST_TZ to
// run them with the instance in another time zone.
process.env.TZ = process.env.TEST_TZ ?? 'UTC';

export default {
  displayName: 'api',

  globals: {},
  transform: {
    // NestJS contains only ES modules from version 12
    'node_modules/@nestjs/.+\\.js$': '<rootDir>/jest-esm-transformer.js',
    '^.+\\.[tj]s$': [
      'ts-jest',
      {
        tsconfig: '<rootDir>/tsconfig.spec.json'
      }
    ]
  },
  moduleFileExtensions: ['ts', 'js', 'html'],
  coverageDirectory: '../../coverage/apps/api',
  testEnvironment: 'node',
  preset: '../../jest.preset.js',
  transformIgnorePatterns: ['node_modules/(?!(@nestjs|envalid|lodash-es)/)']
};
