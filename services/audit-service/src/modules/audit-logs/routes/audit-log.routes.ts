// services/audit-service/src/modules/audit-logs/routes/audit-log.routes.ts
// Montado en /api/v1/admin/audit-logs

import express, { type Router } from 'express';
import AuthMiddleware from '@plantilla/shared/middlewares/auth.middleware';
import RbacMiddleware from '@plantilla/shared/middlewares/rbac.middleware';
import RateLimitMiddleware from '@plantilla/shared/middlewares/rate-limit.middleware';
import AuditAction from '@plantilla/shared/middlewares/audit-action.middleware';
import ValidatorUtil from '@plantilla/shared/utils/validators.util';
import { RBAC_MODULES, RBAC_ACTIONS } from '@plantilla/shared/constants/rbac';
import AuditLogController from '../controllers/audit-log.controller';
import AuditLogValidator from '../validators/audit-log.validator';

// Anotado a propósito: con el layout aislado de pnpm, el tipo inferido de Router referencia un
// paquete transitivo y la emisión de .d.ts no lo puede nombrar.
const router: Router = express.Router();
const ENTITY = { entityType: 'AuditLog' };

router.use(
  AuthMiddleware.authenticate,
  RbacMiddleware.requirePermission(RBAC_MODULES.AUDIT, RBAC_ACTIONS.READ),
  RateLimitMiddleware.apiLimiter()
);

router.get(
  '/',
  AuditLogValidator.listQuery(),
  ValidatorUtil.handleValidationErrors,
  AuditAction.declare('AUDIT_LOGS_QUERIED', ENTITY),
  AuditLogController.list
);

router.get(
  '/:auditId',
  AuditLogValidator.getById(),
  ValidatorUtil.handleValidationErrors,
  AuditAction.declare('AUDIT_LOG_VIEWED', ENTITY),
  AuditLogController.getById
);

export = router;
