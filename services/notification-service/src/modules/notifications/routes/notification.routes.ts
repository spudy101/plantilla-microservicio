// services/notification-service/src/modules/notifications/routes/notification.routes.ts
// Montado en /api/v1/notifications (bandeja del propio usuario)

import express, { type Router } from 'express';
import AuthMiddleware from '@plantilla/shared/middlewares/auth.middleware';
import RateLimitMiddleware from '@plantilla/shared/middlewares/rate-limit.middleware';
import AuditAction from '@plantilla/shared/middlewares/audit-action.middleware';
import ValidatorUtil from '@plantilla/shared/utils/validators.util';
import NotificationController from '../controllers/notification.controller';
import NotificationValidator from '../validators/notification.validator';

// Anotado a propósito: con el layout aislado de pnpm, el tipo inferido de Router referencia un
// paquete transitivo y la emisión de .d.ts no lo puede nombrar.
const router: Router = express.Router();
const ENTITY = { entityType: 'Notification' };

router.use(AuthMiddleware.authenticate, RateLimitMiddleware.apiLimiter());

router.get(
  '/',
  NotificationValidator.listQuery(),
  ValidatorUtil.handleValidationErrors,
  AuditAction.declare('NOTIFICATIONS_LISTED', ENTITY),
  NotificationController.list
);

router.get('/unread-count', AuditAction.declare('NOTIFICATIONS_UNREAD_COUNT', ENTITY), NotificationController.unreadCount);

// read-all ANTES de /:notificationId para que no lo capture el parámetro
router.patch('/read-all', AuditAction.declare('NOTIFICATIONS_MARKED_ALL_READ', ENTITY), NotificationController.markAllRead);

router.patch(
  '/:notificationId/read',
  NotificationValidator.markRead(),
  ValidatorUtil.handleValidationErrors,
  AuditAction.declare('NOTIFICATION_MARKED_READ', ENTITY),
  NotificationController.markRead
);

export = router;
