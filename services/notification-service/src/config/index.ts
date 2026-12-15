// services/notification-service/src/config/index.ts
//
// SIEMPRE el primer import del servicio: carga el .env antes que @plantilla/shared.

import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(__dirname, '../../.env'), quiet: true });
process.env.SERVICE_NAME = process.env.SERVICE_NAME || 'notification-service';

// `require` a propósito y NO `import`: TypeScript iza todos los `import` al principio del archivo,
// así que un import de shared/config/env se evaluaría ANTES de dotenv.config() y leería un
// process.env vacío. Ver docs/typescript.md.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const env = require('@plantilla/shared/config/env') as typeof import('@plantilla/shared/config/env');

const { optional, toInt } = env.helpers;
const DEFAULT_PORT = 4003;

const config = {
  ...env,
  server: { ...env.server, port: toInt(optional('PORT'), DEFAULT_PORT) },
  email: {
    // console → solo loggea (dev/test) | ses → Amazon SES
    provider: optional('EMAIL_PROVIDER', 'console'),
    from: optional('EMAIL_FROM', 'no-reply@example.com'),
    sesRegion: optional('AWS_REGION', 'us-east-1')
  },
  services: {
    iamUrl: optional('IAM_SERVICE_URL', 'http://localhost:4001')
  }
};

export = config;
