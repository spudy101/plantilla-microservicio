// services/notification-service/src/modules/notifications/controllers/notification.controller.ts

import type { RequestHandler } from 'express';
import ApiResponse from '@plantilla/shared/utils/app-response.util';
import ErrorMiddleware from '@plantilla/shared/middlewares/error.middleware';
import { requireAuthUser } from '@plantilla/shared/http/auth-user.util';
import NotificationService from '../services/notification.service';
import NotificationInboxService from '../services/notification-inbox.service';

const { asyncHandler } = ErrorMiddleware;

class NotificationController {
  /** GET /notifications */
  list: RequestHandler = asyncHandler(async (req, res) => {
    const result = await NotificationInboxService.list(requireAuthUser(req).userId, req.query);
    return ApiResponse.success(res, 'Notificaciones obtenidas', result);
  });

  /** GET /notifications/unread-count */
  unreadCount: RequestHandler = asyncHandler(async (req, res) => {
    const result = await NotificationInboxService.unreadCount(requireAuthUser(req).userId);
    return ApiResponse.success(res, 'Contador obtenido', result);
  });

  /** PATCH /notifications/:notificationId/read */
  markRead: RequestHandler = asyncHandler(async (req, res) => {
    const result = await NotificationInboxService.markRead(String(req.params.notificationId), requireAuthUser(req).userId);
    return ApiResponse.success(res, 'Notificación marcada como leída', result);
  });

  /** PATCH /notifications/read-all */
  markAllRead: RequestHandler = asyncHandler(async (req, res) => {
    const result = await NotificationInboxService.markAllRead(requireAuthUser(req).userId);
    return ApiResponse.success(res, 'Notificaciones marcadas como leídas', result);
  });

  /** POST /admin/notifications */
  adminSend: RequestHandler = asyncHandler(async (req, res) => {
    const result = await NotificationService.adminSend(
      req.body as Parameters<typeof NotificationService.adminSend>[0],
      requireAuthUser(req).userId
    );
    return ApiResponse.created(res, 'Notificación enviada', result);
  });
}

const notificationController = new NotificationController();

export = notificationController;
