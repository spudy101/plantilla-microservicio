/** @type {import('jest').Config} */
const preset = require('../../jest.preset');

module.exports = {
  ...preset,
  testMatch: ['<rootDir>/tests/**/*.test.{js,ts}'],
  setupFiles: ['<rootDir>/tests/jest.setup.env.js'],
  collectCoverageFrom: ['src/**/*.{js,ts}', '!src/server.{js,ts}', '!src/docs/**'],
  testTimeout: 15000
};
