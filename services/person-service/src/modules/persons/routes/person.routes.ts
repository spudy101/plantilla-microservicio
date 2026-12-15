// services/person-service/src/modules/persons/routes/person.routes.ts
// Montado en /api/v1/persons (cliente: solo su propio perfil)

import express, { type Router } from 'express';
import AuthMiddleware from '@plantilla/shared/middlewares/auth.middleware';
import RateLimitMiddleware from '@plantilla/shared/middlewares/rate-limit.middleware';
import AuditAction from '@plantilla/shared/middlewares/audit-action.middleware';
import ValidatorUtil from '@plantilla/shared/utils/validators.util';
import PersonController from '../controllers/person.controller';
import PersonValidator from '../validators/person.validator';

// Anotado a propósito: con el layout aislado de pnpm, el tipo inferido de Router referencia un
// paquete transitivo y la emisión de .d.ts no lo puede nombrar.
const router: Router = express.Router();
const ENTITY = { entityType: 'Person' };

router.use(AuthMiddleware.authenticate, RateLimitMiddleware.apiLimiter());

router.get('/me', AuditAction.declare('PERSON_PROFILE_VIEWED', ENTITY), PersonController.getMe);

router.put(
  '/me',
  PersonValidator.updateMe(),
  ValidatorUtil.handleValidationErrors,
  AuditAction.declare('PERSON_PROFILE_UPDATED', ENTITY),
  PersonController.updateMe
);

export = router;
