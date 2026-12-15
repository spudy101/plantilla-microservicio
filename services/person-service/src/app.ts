// services/person-service/src/app.ts

import './config';
import BaseApp from '@plantilla/shared/base/base.app';
import db from '#schemas';
import personRoutes from '#modules/persons/routes/person.routes';
import adminPersonRoutes from '#modules/persons/routes/admin-person.routes';
import openApiSpec from './docs/openapi';

// `require` y no `import`: con rootDir en src/, un import de ../package.json metería un archivo de
// fuera del rootDir al programa y rompería el build.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { version } = require('../package.json') as { version: string };

class PersonApp extends BaseApp {
  constructor() {
    super('person-service', { database: db, version });
  }

  override setupRoutes(): void {
    this.app.use('/api/v1/persons', personRoutes);
    this.app.use('/api/v1/admin/persons', adminPersonRoutes);
  }

  // eslint-disable-next-line class-methods-use-this
  override getOpenApiSpec(): object {
    return openApiSpec;
  }
}

export = PersonApp;
