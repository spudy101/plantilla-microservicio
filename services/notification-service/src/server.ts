// services/notification-service/src/server.ts

import config from './config';
import BaseServer from '@plantilla/shared/base/base.server';
import db from '#schemas';
import { registerNotificationEventHandlers } from '#events/index';
import NotificationApp from './app';

void new BaseServer({
  serviceName: 'notification-service',
  port: config.server.port,
  database: db,
  createApp: () => new NotificationApp().getApp(),
  registerEventHandlers: registerNotificationEventHandlers
}).start();
