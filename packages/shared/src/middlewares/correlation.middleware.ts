// packages/shared/src/middlewares/correlation.middleware.ts

import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { HEADERS } from '../constants/http';

const SUFFIX_LENGTH = 8;
const MAX_INCOMING_LENGTH = 128;
const SAFE_ID = /^[\w.:-]+$/;

/**
 * Correlation ID por request. Si llega X-Correlation-Id (del gateway o de otro
 * servicio) se respeta, así el mismo ID recorre gateway → servicio → eventos.
 * Se devuelve en el header de respuesta para que el front lo reporte.
 */
class CorrelationMiddleware {
  static addCorrelationId(req: Request, res: Response, next: NextFunction): void {
    const incoming = req.headers[HEADERS.CORRELATION_ID] ?? req.headers[HEADERS.REQUEST_ID];
    const isSafe = typeof incoming === 'string' && incoming.length <= MAX_INCOMING_LENGTH && SAFE_ID.test(incoming);
    const correlationId = isSafe ? incoming : CorrelationMiddleware.generateId();

    req.correlationId = correlationId;
    res.setHeader('X-Correlation-Id', correlationId);
    next();
  }

  /** @returns req-{timestamp}-{uuid-corto} */
  static generateId(): string {
    return `req-${Date.now()}-${crypto.randomUUID().slice(0, SUFFIX_LENGTH)}`;
  }
}

export = CorrelationMiddleware;
