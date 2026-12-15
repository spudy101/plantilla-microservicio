// packages/shared/src/middlewares/security.middleware.ts

import type { NextFunction, Request, RequestHandler, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import env from '../config/env';

const { server } = env;

const CORS_MAX_AGE_SECONDS = 600;

class SecurityMiddleware {
  static helmet(): RequestHandler {
    return helmet({
      contentSecurityPolicy: server.isProduction ? undefined : false,
      crossOriginResourcePolicy: { policy: 'same-site' }
    });
  }

  static cors(): RequestHandler {
    const allowAll = server.corsOrigins.includes('*');
    return cors({
      origin: allowAll ? true : server.corsOrigins,
      credentials: !allowAll,
      exposedHeaders: ['X-Correlation-Id', 'Retry-After'],
      maxAge: CORS_MAX_AGE_SECONDS
    });
  }

  /** Headers extra que helmet no setea por defecto. */
  static addSecurityHeaders(_req: Request, res: Response, next: NextFunction): void {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Permissions-Policy', 'geolocation=(), camera=(), microphone=()');
    res.removeHeader('X-Powered-By');
    next();
  }
}

export = SecurityMiddleware;
