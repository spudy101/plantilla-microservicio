// packages/shared/src/middlewares/rbac.middleware.ts

import type { RequestHandler } from 'express';
import AppError from '../utils/app-error.util';
import { hasPermission } from '../constants/rbac';
import { ERROR_MESSAGES } from '../constants/http';

class RbacMiddleware {
  /**
   * Exige permiso (módulo × acción) según el rol del token. Va después de authenticate.
   * @param rbacModule RBAC_MODULES.*
   * @param action     RBAC_ACTIONS.*
   */
  static requirePermission(rbacModule: string, action: string): RequestHandler {
    return (req, _res, next) => {
      if (!req.user) {
        return next(AppError.unauthorized());
      }
      if (!hasPermission(req.user.role, rbacModule, action)) {
        return next(AppError.forbidden(ERROR_MESSAGES.FORBIDDEN, { module: rbacModule, action }));
      }
      return next();
    };
  }

  /** Exige uno de los roles dados. Preferir requirePermission en endpoints admin. */
  static requireRole(...roles: string[]): RequestHandler {
    return (req, _res, next) => {
      if (!req.user) {
        return next(AppError.unauthorized());
      }
      if (!roles.includes(req.user.role)) {
        return next(AppError.forbidden(ERROR_MESSAGES.FORBIDDEN));
      }
      return next();
    };
  }
}

export = RbacMiddleware;
