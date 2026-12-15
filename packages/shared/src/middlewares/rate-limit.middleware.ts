// packages/shared/src/middlewares/rate-limit.middleware.ts
//
// Rate limiting en memoria por proceso. El límite "global" de verdad lo pone el
// api-gateway (primera línea); estos limiters protegen además endpoints sensibles
// (login, refresh) dentro de cada servicio.
//
// Con varias réplicas, reemplazar el store por uno en Redis (rate-limit-redis).

import type { RequestHandler } from 'express';
import { rateLimit, ipKeyGenerator, type Options as RateLimitOptions } from 'express-rate-limit';
import AppError from '../utils/app-error.util';
import env from '../config/env';
import { ERROR_MESSAGES } from '../constants/http';

const { server } = env;

const MINUTE_MS = 60 * 1000;
const API_WINDOW_MS = 15 * MINUTE_MS;
const API_MAX = 300;
const AUTH_WINDOW_MS = 15 * MINUTE_MS;
const AUTH_MAX = 10;

interface LimiterConfig {
  windowMs: number;
  max: number;
  keyGenerator?: RateLimitOptions['keyGenerator'];
}

const buildLimiter = ({ windowMs, max, keyGenerator }: LimiterConfig): RequestHandler =>
  rateLimit({
    windowMs,
    limit: max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: () => server.isTest,
    ...(keyGenerator && { keyGenerator }),
    handler: (_req, _res, next, options) =>
      next(AppError.tooManyRequests(ERROR_MESSAGES.RATE_LIMIT_EXCEEDED, null, Math.ceil(options.windowMs / 1000)))
  });

class RateLimitMiddleware {
  /** Límite general por IP (o por usuario si está autenticado). */
  static apiLimiter({ windowMs = API_WINDOW_MS, max = API_MAX }: RateLimitMiddleware.Options = {}): RequestHandler {
    return buildLimiter({ windowMs, max, keyGenerator: req => req.user?.userId ?? ipKeyGenerator(String(req.ip)) });
  }

  /** Límite estricto para login / registro / refresh. */
  static authLimiter({ windowMs = AUTH_WINDOW_MS, max = AUTH_MAX }: RateLimitMiddleware.Options = {}): RequestHandler {
    return buildLimiter({ windowMs, max });
  }
}

// eslint-disable-next-line @typescript-eslint/no-namespace
namespace RateLimitMiddleware {
  export interface Options {
    windowMs?: number;
    max?: number;
  }
}

export = RateLimitMiddleware;
