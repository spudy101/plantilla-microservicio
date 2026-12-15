// services/audit-service/src/server.ts

import config from './config';
import BaseServer from '@plantilla/shared/base/base.server';
import db from '#schemas';
import { registerAuditEventHandlers } from '#events/index';
import AuditLogService from '#modules/audit-logs/services/audit-log.service';
import AuditApp from './app';

void new BaseServer({
  serviceName: 'audit-service',
  port: config.server.port,
  database: db,
  createApp: () => new AuditApp().getApp(),
  registerEventHandlers: registerAuditEventHandlers,
  // Este servicio persiste SUS propios registros directo en BD (no los publica
  // al bus para volver a consumirlos).
  auditSink: record => AuditLogService.record(record, null)
}).start();
