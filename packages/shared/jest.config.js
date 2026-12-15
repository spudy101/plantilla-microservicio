/** @type {import('jest').Config} */
const preset = require('../../jest.preset');

module.exports = {
  ...preset,
  testMatch: ['<rootDir>/tests/**/*.test.ts'],
  setupFiles: ['<rootDir>/tests/jest.setup.env.ts'],
  collectCoverageFrom: ['src/**/*.ts', '!src/index.ts', '!src/types/**']
};
