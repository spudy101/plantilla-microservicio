// services/iam-service/src/modules/admin-users/routes/admin-user.routes.ts
// Montado en /api/v1/admin

import express, { type Router } from 'express';
import AuthMiddleware from '@plantilla/shared/middlewares/auth.middleware';
import RbacMiddleware from '@plantilla/shared/middlewares/rbac.middleware';
import RateLimitMiddleware from '@plantilla/shared/middlewares/rate-limit.middleware';
import AuditAction from '@plantilla/shared/middlewares/audit-action.middleware';
import ValidatorUtil from '@plantilla/shared/utils/validators.util';
import { RBAC_MODULES, RBAC_ACTIONS } from '@plantilla/shared/constants/rbac';
import AdminUserController from '../controllers/admin-user.controller';
import AdminUserValidator from '../validators/admin-user.validator';

// Anotado a propósito: con el layout aislado de pnpm, el tipo inferido de Router referencia un
// paquete transitivo y la emisión de .d.ts no lo puede nombrar.
const router: Router = express.Router();
const ENTITY = { entityType: 'User' };

router.use(AuthMiddleware.authenticate, RateLimitMiddleware.apiLimiter());

router.get(
  '/users',
  RbacMiddleware.requirePermission(RBAC_MODULES.USERS, RBAC_ACTIONS.READ),
  AdminUserValidator.listQuery(),
  ValidatorUtil.handleValidationErrors,
  AuditAction.declare('ADMIN_USERS_LISTED', ENTITY),
  AdminUserController.list
);

router.get(
  '/users/:userId',
  RbacMiddleware.requirePermission(RBAC_MODULES.USERS, RBAC_ACTIONS.READ),
  AdminUserValidator.getById(),
  ValidatorUtil.handleValidationErrors,
  AuditAction.declare('ADMIN_USER_VIEWED', ENTITY),
  AdminUserController.getById
);

router.patch(
  '/users/:userId/status',
  RbacMiddleware.requirePermission(RBAC_MODULES.USERS, RBAC_ACTIONS.UPDATE),
  AdminUserValidator.updateStatus(),
  ValidatorUtil.handleValidationErrors,
  AuditAction.declare('ADMIN_USER_STATUS_CHANGED', ENTITY),
  AdminUserController.updateStatus
);

router.get(
  '/roles',
  RbacMiddleware.requirePermission(RBAC_MODULES.ROLES, RBAC_ACTIONS.READ),
  AuditAction.declare('ADMIN_ROLES_LISTED', { entityType: 'Role' }),
  AdminUserController.listRoles
);

export = router;
