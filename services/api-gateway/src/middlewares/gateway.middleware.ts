// services/api-gateway/src/middlewares/gateway.middleware.ts

import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { rateLimit, ipKeyGenerator, type Options as RateLimitOptions } from 'express-rate-limit';
import AppError from '@plantilla/shared/utils/app-error.util';
import AuthMiddleware from '@plantilla/shared/middlewares/auth.middleware';
import { ERROR_MESSAGES } from '@plantilla/shared/constants/http';
import config from '#config/index';
import { resolveRoute } from '#routing/route-table';

const MS_PER_MINUTE = 60000;
const windowMs = config.rateLimit.windowMinutes * MS_PER_MINUTE;

const limiter = (max: number, keyGenerator?: RateLimitOptions['keyGenerator']): RequestHandler =>
  rateLimit({
    windowMs,
    limit: max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: () => config.server.isTest,
    ...(keyGenerator && { keyGenerator }),
    handler: (_req, _res, next) =>
      next(AppError.tooManyRequests(ERROR_MESSAGES.RATE_LIMIT_EXCEEDED, null, Math.ceil(windowMs / 1000)))
  });

// Público (login/registro): por IP y más estricto. Autenticado: por usuario.
const publicLimiter = limiter(config.rateLimit.authMax);
const userLimiter = limiter(config.rateLimit.max, req => req.user?.userId ?? ipKeyGenerator(String(req.ip)));

class GatewayMiddleware {
  /** Las rutas /internal jamás se exponen hacia afuera. */
  static blockInternal(req: Request, _res: Response, next: NextFunction): void {
    if (req.path === '/internal' || req.path.startsWith('/internal/')) {
      return next(AppError.notFound(`Ruta no encontrada: ${req.method} ${req.path}`));
    }
    return next();
  }

  /** Resuelve el servicio destino; si no hay ruta sigue al 404 del BaseApp. */
  static resolve(req: Request, _res: Response, next: NextFunction): void {
    req.gatewayRoute = resolveRoute(req.method, req.path);
    return next(req.gatewayRoute ? undefined : 'router');
  }

  /**
   * Corta temprano los requests sin token válido (ahorra un salto de red).
   * El servicio destino vuelve a verificar: el gateway NO es la única barrera.
   */
  static authenticate(req: Request, res: Response, next: NextFunction): void {
    if (req.gatewayRoute?.isPublic) {
      publicLimiter(req, res, next);
      return;
    }
    void AuthMiddleware.authenticate(req, res, err => (err ? next(err) : userLimiter(req, res, next)));
  }
}

export = GatewayMiddleware;
