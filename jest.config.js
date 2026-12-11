/** @type {import('jest').Config} */
// Solo las guardas de arquitectura del monorepo. Los tests de cada paquete corren con el
// jest de ese paquete (pnpm -r test).
//
// ts-jest solo transpila (`isolatedModules` en el tsconfig): los tipos los revisa `pnpm typecheck`.
module.exports = {
  testEnvironment: 'node',
  testMatch: ['<rootDir>/tests/**/*.test.ts'],
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: { isolatedModules: true } }]
  },
  moduleFileExtensions: ['ts', 'js', 'json', 'node'],
  clearMocks: true
};
