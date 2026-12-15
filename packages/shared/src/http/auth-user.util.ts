// packages/shared/src/http/auth-user.util.ts
//
// El usuario autenticado, garantizado. `req.user` lo deja AuthMiddleware.authenticate, así que en un
// controller detrás de esa ruta siempre está — pero el tipo no lo sabe, y una ruta a la que se le
// olvidó el middleware terminaba en `TypeError: cannot read 'userId' of undefined` → 500.
// Acá responde 401, que es lo que corresponde.
//
// Es una función pura sobre `req`: no se inyecta ni se abstrae (ver .claude/CLAUDE.md).

import type { Request } from 'express';
import AppError from '../utils/app-error.util';

export const requireAuthUser = (req: Request): Express.AuthUser => {
  if (!req.user) {
    throw AppError.unauthorized();
  }
  return req.user;
};
