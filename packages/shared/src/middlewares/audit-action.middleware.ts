// packages/shared/src/middlewares/audit-action.middleware.ts
//
// La route DECLARA qué acción de negocio representa. Si el handler falla, el
// error handler global audita ESA acción con outcome=failure (en vez de un
// genérico SYSTEM_ERROR). Va siempre justo antes del controller.

import type { RequestHandler } from 'express';

class AuditAction {
  /** @param action Ej: 'PERSON_PROFILE_UPDATED' */
  static declare(action: string, meta: AuditAction.Meta = {}): RequestHandler {
    return (_req, res, next) => {
      res.locals.auditAction = { action, entityType: meta.entityType ?? null };
      next();
    };
  }
}

// eslint-disable-next-line @typescript-eslint/no-namespace
namespace AuditAction {
  export interface Meta {
    entityType?: string;
  }
}

export = AuditAction;
