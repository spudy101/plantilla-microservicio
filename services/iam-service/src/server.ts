// services/iam-service/src/server.ts

import config from './config';
import BaseServer from '@plantilla/shared/base/base.server';
import db from '#schemas';
import SessionCleanupWorker from '#workers/session-cleanup.worker';
import IamApp from './app';

void new BaseServer({
  serviceName: 'iam-service',
  port: config.server.port,
  database: db,
  createApp: () => new IamApp().getApp(),
  startWorkers: () => Promise.resolve(SessionCleanupWorker.start()),
  stopWorkers: () => Promise.resolve(SessionCleanupWorker.stop())
}).start();
