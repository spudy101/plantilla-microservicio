// services/notification-service/src/modules/notifications/routes/admin-notification.routes.ts
// Montado en /api/v1/admin/notifications

import express, { type Router } from 'express';
import AuthMiddleware from '@plantilla/shared/middlewares/auth.middleware';
import RbacMiddleware from '@plantilla/shared/middlewares/rbac.middleware';
import RateLimitMiddleware from '@plantilla/shared/middlewares/rate-limit.middleware';
import AuditAction from '@plantilla/shared/middlewares/audit-action.middleware';
import ValidatorUtil from '@plantilla/shared/utils/validators.util';
import { RBAC_MODULES, RBAC_ACTIONS } from '@plantilla/shared/constants/rbac';
import NotificationController from '../controllers/notification.controller';
import NotificationValidator from '../validators/notification.validator';

// Anotado a propósito: con el layout aislado de pnpm, el tipo inferido de Router referencia un
// paquete transitivo y la emisión de .d.ts no lo puede nombrar.
const router: Router = express.Router();

router.post(
  '/',
  AuthMiddleware.authenticate,
  RbacMiddleware.requirePermission(RBAC_MODULES.NOTIFICATIONS, RBAC_ACTIONS.CREATE),
  RateLimitMiddleware.apiLimiter(),
  NotificationValidator.adminSend(),
  ValidatorUtil.handleValidationErrors,
  AuditAction.declare('ADMIN_NOTIFICATION_SENT', { entityType: 'Notification' }),
  NotificationController.adminSend
);

export = router;
