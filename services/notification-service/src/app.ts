// services/notification-service/src/app.ts

import './config';
import BaseApp from '@plantilla/shared/base/base.app';
import db from '#schemas';
import notificationRoutes from '#modules/notifications/routes/notification.routes';
import adminNotificationRoutes from '#modules/notifications/routes/admin-notification.routes';
import openApiSpec from './docs/openapi';

// `require` y no `import`: con rootDir en src/, un import de ../package.json metería un archivo de
// fuera del rootDir al programa y rompería el build.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { version } = require('../package.json') as { version: string };

class NotificationApp extends BaseApp {
  constructor() {
    super('notification-service', { database: db, version });
  }

  override setupRoutes(): void {
    this.app.use('/api/v1/notifications', notificationRoutes);
    this.app.use('/api/v1/admin/notifications', adminNotificationRoutes);
  }

  // eslint-disable-next-line class-methods-use-this
  override getOpenApiSpec(): object {
    return openApiSpec;
  }
}

export = NotificationApp;
