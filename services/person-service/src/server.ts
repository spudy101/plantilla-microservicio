// services/person-service/src/server.ts

import config from './config';
import BaseServer from '@plantilla/shared/base/base.server';
import db from '#schemas';
import { registerPersonEventHandlers } from '#events/index';
import PersonApp from './app';

void new BaseServer({
  serviceName: 'person-service',
  port: config.server.port,
  database: db,
  createApp: () => new PersonApp().getApp(),
  registerEventHandlers: registerPersonEventHandlers
}).start();
