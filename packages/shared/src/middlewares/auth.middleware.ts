// packages/shared/src/middlewares/auth.middleware.ts
//
// Zero-trust entre servicios: el gateway valida el JWT para cortar temprano,
// pero CADA servicio lo vuelve a verificar con la clave pública. Así un servicio
// expuesto por error (o llamado desde dentro de la VPC) nunca confía en headers
// que cualquiera podría falsificar.
//
// Llamadas servicio → servicio usan internalOnly (X-Internal-Api-Key).

import type { NextFunction, Request, Response } from 'express';
import AppError from '../utils/app-error.util';
import JwtUtil from '../utils/jwt.util';
import HashUtil from '../utils/hash.util';
import * as RequestContext from '../utils/request-context.util';
import SessionRevocationUtil from '../utils/session-revocation.util';
import env from '../config/env';
import { ERROR_CODES, ERROR_MESSAGES, HEADERS } from '../constants/http';

const { internal } = env;

const BEARER_PREFIX = 'Bearer ';

const extractBearer = (req: Request): string | null => {
  const header = req.headers.authorization;
  if (typeof header !== 'string' || !header.startsWith(BEARER_PREFIX)) {
    return null;
  }
  return header.slice(BEARER_PREFIX.length).trim() || null;
};

class AuthMiddleware {
  /**
   * Antes esto se colgaba del export (`module.exports.extractBearer`), que en CommonJS era
   * exactamente un estático de la clase. Se mantiene por compatibilidad.
   */
  static readonly extractBearer = extractBearer;

  /**
   * Exige un access token válido y no revocado.
   * Deja en req.user: { userId, sessionId, role }.
   */
  static async authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
    try {
      const token = extractBearer(req);
      if (!token) {
        throw AppError.unauthorized(ERROR_MESSAGES.TOKEN_MISSING);
      }

      const claims = await JwtUtil.verifyAccessToken(token);

      if (await SessionRevocationUtil.isRevoked(claims.sessionId)) {
        throw AppError.unauthorized(ERROR_MESSAGES.SESSION_REVOKED, null, ERROR_CODES.SESSION_REVOKED);
      }

      req.user = { userId: claims.userId, sessionId: claims.sessionId, role: claims.role };
      RequestContext.assign({ userId: claims.userId, sessionId: claims.sessionId });
      return next();
    } catch (error: unknown) {
      return next(error);
    }
  }

  /**
   * Solo llamadas internas (otro servicio con la API key compartida).
   * Estos endpoints viven bajo /internal y el gateway NUNCA los enruta.
   */
  static internalOnly(req: Request, _res: Response, next: NextFunction): void {
    const provided = req.headers[HEADERS.INTERNAL_API_KEY];
    if (!HashUtil.safeEqual(provided, internal.apiKey)) {
      return next(AppError.forbidden(ERROR_MESSAGES.INTERNAL_ONLY));
    }
    const source = req.headers[HEADERS.SOURCE_SERVICE];
    req.sourceService = typeof source === 'string' ? source : 'unknown';
    return next();
  }
}

export = AuthMiddleware;
