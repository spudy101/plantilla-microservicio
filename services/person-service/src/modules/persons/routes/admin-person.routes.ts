// services/person-service/src/modules/persons/routes/admin-person.routes.ts
// Montado en /api/v1/admin/persons

import express, { type Router } from 'express';
import AuthMiddleware from '@plantilla/shared/middlewares/auth.middleware';
import RbacMiddleware from '@plantilla/shared/middlewares/rbac.middleware';
import RateLimitMiddleware from '@plantilla/shared/middlewares/rate-limit.middleware';
import AuditAction from '@plantilla/shared/middlewares/audit-action.middleware';
import ValidatorUtil from '@plantilla/shared/utils/validators.util';
import { RBAC_MODULES, RBAC_ACTIONS } from '@plantilla/shared/constants/rbac';
import PersonController from '../controllers/person.controller';
import PersonValidator from '../validators/person.validator';

// Anotado a propósito: con el layout aislado de pnpm, el tipo inferido de Router referencia un
// paquete transitivo y la emisión de .d.ts no lo puede nombrar.
const router: Router = express.Router();
const ENTITY = { entityType: 'Person' };

router.use(AuthMiddleware.authenticate, RateLimitMiddleware.apiLimiter());

router.get(
  '/',
  RbacMiddleware.requirePermission(RBAC_MODULES.PERSONS, RBAC_ACTIONS.READ),
  PersonValidator.listQuery(),
  ValidatorUtil.handleValidationErrors,
  AuditAction.declare('ADMIN_PERSONS_LISTED', ENTITY),
  PersonController.adminList
);

router.get(
  '/:personId',
  RbacMiddleware.requirePermission(RBAC_MODULES.PERSONS, RBAC_ACTIONS.READ),
  PersonValidator.getById(),
  ValidatorUtil.handleValidationErrors,
  AuditAction.declare('ADMIN_PERSON_VIEWED', ENTITY),
  PersonController.adminGetById
);

export = router;
