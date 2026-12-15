// packages/shared/src/utils/logger.util.ts
//
// Logger estructurado (JSON) con winston. Cada línea lleva service + correlationId,
// así en CloudWatch/Loki se puede seguir un request a través de todos los servicios.
//
// logAudit() NO escribe en BD: arma el registro de auditoría y lo entrega al
// "audit sink". Por defecto el sink publica el evento `audit.log.recorded` en el
// event bus (lo configura BaseServer) y audit-service lo persiste. Así ningún
// servicio necesita acceso a la tabla de auditoría.

import type { NextFunction, Request, Response } from 'express';
import winston from 'winston';
import env from '../config/env';
import { errorMessage } from './error-message.util';
import * as RequestContext from './request-context.util';

const { server } = env;

const SENSITIVE_KEYS = new Set([
  'password',
  'newpassword',
  'currentpassword',
  'token',
  'accesstoken',
  'refreshtoken',
  'authorization',
  'secret',
  'otp',
  'code',
  'nationalid',
  'national_id',
  'phone',
  'email'
]);
const MAX_DEPTH = 5;
const REDACTED = '[REDACTED]';
const HTTP_ERROR_THRESHOLD = 500;
const HTTP_WARN_THRESHOLD = 400;

/**
 * Copia profunda con los campos sensibles redactados. Usar SIEMPRE antes de loggear
 * body/query/params o payloads de eventos.
 */
export const sanitizeForLog = (value: unknown, depth = 0): unknown => {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  if (depth > MAX_DEPTH) {
    return '[MAX_DEPTH]';
  }
  if (Array.isArray(value)) {
    return value.map(v => sanitizeForLog(v, depth + 1));
  }
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([k, v]) => [
      k,
      SENSITIVE_KEYS.has(k.toLowerCase()) ? REDACTED : sanitizeForLog(v, depth + 1)
    ])
  );
};

// Inyecta service + correlationId en cada línea.
const contextFormat = winston.format(info => {
  const ctx = RequestContext.get();
  info.service = server.serviceName;
  if (ctx?.correlationId && !info.correlationId) {
    info.correlationId = ctx.correlationId;
  }
  return info;
});

export const logger = winston.createLogger({
  level: server.logLevel,
  format: winston.format.combine(
    contextFormat(),
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json()
  ),
  transports: [
    new winston.transports.Console({
      format: server.isProduction
        ? winston.format.json()
        : winston.format.combine(
            winston.format.colorize(),
            winston.format.printf(({ level, message, timestamp, service, correlationId, ...meta }) => {
              const extra = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
              const correlacion = correlationId ? ` (${String(correlationId)})` : '';
              return `${String(timestamp)} [${String(service)}] ${level}${correlacion}: ${String(message)}${extra}`;
            })
          )
    })
  ],
  silent: server.isTest
});

/**
 * Middleware de log HTTP: una línea por request al terminar la respuesta.
 */
export const httpLogger = (req: Request, res: Response, next: NextFunction): void => {
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
    let level: 'info' | 'warn' | 'error' = 'info';
    if (res.statusCode >= HTTP_ERROR_THRESHOLD) {
      level = 'error';
    } else if (res.statusCode >= HTTP_WARN_THRESHOLD) {
      level = 'warn';
    }
    logger[level](`${req.method} ${req.originalUrl} ${res.statusCode}`, {
      correlationId: req.correlationId,
      durationMs: Math.round(durationMs),
      userId: req.user?.userId
    });
  });
  next();
};

// ─── Auditoría ──────────────────────────────────────────────────────────────

/** Un registro de auditoría, tal como lo arma logAudit y lo recibe el sink. */
export interface AuditRecord {
  action: string;
  actorId: string | null;
  sessionId: string | null;
  service: string;
  outcome: string;
  entityType: string | null;
  entityId: string | null;
  httpStatus: number | null;
  errorCode: string | null;
  errorMessage: string | null;
  details: unknown;
  correlationId: string;
  ip: string | null;
  userAgent: string | null;
  method: string | null;
  path: string | null;
  source: string;
  occurredAt: string;
}

/** Lo que logAudit acepta además de la acción y el actor. */
export interface AuditMeta {
  outcome?: string;
  entityType?: string | null;
  entityId?: string | null;
  httpStatus?: number | null;
  errorCode?: string | null;
  errorMessage?: string | null;
}

export type AuditSink = (record: AuditRecord) => unknown;

let auditSink: AuditSink | null = null;

/** Configura a dónde van los registros de auditoría (lo llama BaseServer / audit-service). */
export const setAuditSink = (fn: AuditSink | null): void => {
  auditSink = fn;
};

/**
 * Registra una acción auditable. Fire-and-forget: un fallo del sink se loggea pero
 * NUNCA rompe el request de negocio.
 *
 * @param action   Ej: 'USER_LOGGED_IN'
 * @param actorId  userId que ejecuta la acción ('system' en procesos internos)
 * @param details  Datos de la acción (se sanitizan)
 * @param meta     { entityType, entityId, outcome, httpStatus, errorCode, errorMessage }
 */
export const logAudit = (
  action: string,
  actorId: string | null,
  details: Record<string, unknown> = {},
  meta: AuditMeta = {}
): void => {
  const ctx = RequestContext.getSafe();
  const record: AuditRecord = {
    action,
    actorId: actorId ?? ctx.userId ?? null,
    sessionId: ctx.sessionId ?? null,
    service: server.serviceName,
    outcome: meta.outcome ?? 'success',
    entityType: meta.entityType ?? null,
    entityId: meta.entityId ?? null,
    httpStatus: meta.httpStatus ?? null,
    errorCode: meta.errorCode ?? null,
    errorMessage: meta.errorMessage ?? null,
    details: sanitizeForLog(details),
    correlationId: ctx.correlationId,
    ip: ctx.ip ?? null,
    userAgent: ctx.userAgent ?? null,
    method: ctx.method ?? null,
    path: ctx.path ?? null,
    source: ctx.source ?? 'http',
    occurredAt: new Date().toISOString()
  };

  logger.debug(`AUDIT ${action}`, { actorId: record.actorId, outcome: record.outcome });

  if (!auditSink) {
    return;
  }
  Promise.resolve()
    .then(() => auditSink?.(record))
    .catch((error: unknown) =>
      logger.error('No se pudo entregar el registro de auditoría', { action, error: errorMessage(error) })
    );
};
