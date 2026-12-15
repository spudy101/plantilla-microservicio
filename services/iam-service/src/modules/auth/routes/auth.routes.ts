// services/iam-service/src/modules/auth/routes/auth.routes.ts
// Montado en /api/v1/auth

import express, { type Router } from 'express';
import AuthMiddleware from '@plantilla/shared/middlewares/auth.middleware';
import RateLimitMiddleware from '@plantilla/shared/middlewares/rate-limit.middleware';
import AuditAction from '@plantilla/shared/middlewares/audit-action.middleware';
import ValidatorUtil from '@plantilla/shared/utils/validators.util';
import AuthController from '../controllers/auth.controller';
import AuthValidator from '../validators/auth.validator';

// Anotado a propósito: con el layout aislado de pnpm, el tipo inferido de Router referencia un
// paquete transitivo y la emisión de .d.ts no lo puede nombrar.
const router: Router = express.Router();
const ENTITY = { entityType: 'User' };

// ─── Públicas (el gateway las deja pasar sin token) ───────────────────────────

router.post(
  '/register',
  RateLimitMiddleware.authLimiter(),
  AuthValidator.register(),
  ValidatorUtil.handleValidationErrors,
  AuditAction.declare('USER_REGISTERED', ENTITY),
  AuthController.register
);

router.post(
  '/login',
  RateLimitMiddleware.authLimiter(),
  AuthValidator.login(),
  ValidatorUtil.handleValidationErrors,
  AuditAction.declare('USER_LOGGED_IN', ENTITY),
  AuthController.login
);

router.post(
  '/refresh',
  RateLimitMiddleware.authLimiter(),
  AuthValidator.refresh(),
  ValidatorUtil.handleValidationErrors,
  AuditAction.declare('SESSION_REFRESHED', { entityType: 'UserSession' }),
  AuthController.refresh
);

// ─── Autenticadas ─────────────────────────────────────────────────────────────

router.post(
  '/logout',
  AuthMiddleware.authenticate,
  RateLimitMiddleware.apiLimiter(),
  AuditAction.declare('USER_LOGGED_OUT', { entityType: 'UserSession' }),
  AuthController.logout
);

router.get(
  '/me',
  AuthMiddleware.authenticate,
  RateLimitMiddleware.apiLimiter(),
  AuditAction.declare('USER_ME_VIEWED', ENTITY),
  AuthController.me
);

export = router;
