// packages/shared/src/middlewares/audit-context.middleware.ts
//
// Abre el contexto (AsyncLocalStorage) del request: todo logger/logAudit/evento
// publicado dentro del request hereda correlationId, ip, userAgent, etc.
// AuthMiddleware lo completa con userId/sessionId cuando autentica.

import type { NextFunction, Request, Response } from 'express';
import * as RequestContext from '../utils/request-context.util';

const auditContextMiddleware = (req: Request, res: Response, next: NextFunction): void => {
  const context: RequestContext.Context = {
    correlationId: req.correlationId ?? '',
    userId: null,
    sessionId: null,
    ip: req.ip,
    userAgent: req.headers['user-agent'] ?? null,
    method: req.method,
    path: req.originalUrl,
    source: 'http'
  };
  res.locals.auditContext = context;
  RequestContext.run(context, next);
};

export = auditContextMiddleware;
