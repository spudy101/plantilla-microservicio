// services/iam-service/src/config/index.ts
//
// SIEMPRE el primer import del servicio (server.ts / app.ts / tests):
// carga el .env del servicio antes de que @plantilla/shared lea process.env.

import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(__dirname, '../../.env'), quiet: true });
process.env.SERVICE_NAME = process.env.SERVICE_NAME || 'iam-service';

// `require` a propósito y NO `import`: TypeScript iza todos los `import` al principio del archivo,
// así que un import de shared/config/env se evaluaría ANTES de dotenv.config() y leería un
// process.env vacío. Ver docs/typescript.md.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const env = require('@plantilla/shared/config/env') as typeof import('@plantilla/shared/config/env');

const { optional, toInt } = env.helpers;
const DEFAULT_PORT = 4001;

const config = {
  ...env,
  server: { ...env.server, port: toInt(optional('PORT'), DEFAULT_PORT) },
  auth: {
    bcryptRounds: toInt(optional('BCRYPT_ROUNDS'), env.server.isTest ? 4 : 12),
    maxFailedAttempts: toInt(optional('AUTH_MAX_FAILED_ATTEMPTS'), 5),
    lockMinutes: toInt(optional('AUTH_LOCK_MINUTES'), 15),
    // Tope ABSOLUTO de una sesión: el refresh rota pero nunca supera este límite.
    sessionMaxHours: toInt(optional('SESSION_MAX_HOURS'), 8),
    // Inactividad: si no se refresca en esta ventana, la sesión expira.
    sessionIdleMinutes: toInt(optional('SESSION_IDLE_MINUTES'), 30)
  },
  workers: {
    enabled: optional('WORKERS_ENABLED', 'true') === 'true',
    sessionCleanupEveryMinutes: toInt(optional('SESSION_CLEANUP_EVERY_MINUTES'), 5)
  }
};

export = config;
