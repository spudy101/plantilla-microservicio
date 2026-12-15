// services/iam-service/src/app.ts

import './config';
import BaseApp from '@plantilla/shared/base/base.app';
import db from '#schemas';
import authRoutes from '#modules/auth/routes/auth.routes';
import adminUserRoutes from '#modules/admin-users/routes/admin-user.routes';
import internalUserRoutes from '#modules/internal/routes/internal-user.routes';
import openApiSpec from './docs/openapi';

// `require` y no `import`: con rootDir en src/, un import de ../package.json metería un archivo de
// fuera del rootDir al programa y rompería el build.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { version } = require('../package.json') as { version: string };

class IamApp extends BaseApp {
  constructor() {
    super('iam-service', { database: db, version });
  }

  override setupRoutes(): void {
    this.app.use('/api/v1/auth', authRoutes);
    this.app.use('/api/v1/admin', adminUserRoutes);
    this.app.use('/internal/v1', internalUserRoutes);
  }

  // eslint-disable-next-line class-methods-use-this
  override getOpenApiSpec(): object {
    return openApiSpec;
  }
}

export = IamApp;
