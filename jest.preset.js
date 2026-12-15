/** @type {import('jest').Config} */
// Config de Jest común a todos los paquetes del monorepo. Cada paquete la extiende y solo declara
// lo propio (testMatch, setupFiles, cobertura). Antes los 5 servicios tenían el mismo archivo
// repetido; con la migración a TypeScript ese bloque pasó a tener parte no trivial.
//
// customExportConditions: resuelve `@plantilla/shared` por la condición `development` (sus fuentes
// .ts), igual que `tsx` en desarrollo — así los tests NO dependen de haber compilado shared a dist.
// Hay que repetir 'node' y 'require' porque la opción reemplaza los valores por defecto.
//
// ts-jest solo transpila (`isolatedModules`): los tipos los revisa `pnpm typecheck`.
module.exports = {
  testEnvironment: 'node',
  testEnvironmentOptions: { customExportConditions: ['development', 'node', 'require'] },
  transform: {
    '^.+\\.ts$': [
      'ts-jest',
      {
        tsconfig: {
          target: 'ES2023',
          module: 'node16',
          moduleResolution: 'node16',
          esModuleInterop: true,
          isolatedModules: true
        }
      }
    ]
  },
  moduleFileExtensions: ['ts', 'js', 'json', 'node'],
  clearMocks: true,
  coverageDirectory: 'coverage'
};
