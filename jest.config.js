/** @type {import('jest').Config} */
// Solo las guardas de arquitectura del monorepo. Los tests de cada paquete corren con el
// jest de ese paquete (pnpm -r test).
module.exports = {
  testEnvironment: 'node',
  testMatch: ['<rootDir>/tests/**/*.test.js'],
  clearMocks: true
};
