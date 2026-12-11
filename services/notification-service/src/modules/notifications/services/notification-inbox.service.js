// services/notification-service/src/modules/notifications/services/notification-inbox.service.js
//
// La bandeja del usuario: listar, contar no leídas y marcar leídas. Cambia por razones de
// producto (qué ve el usuario), no por razones de entrega ni de proveedor (SOLID: S).

const AppError = require('@plantilla/shared/utils/app-error.util');
const PaginationHelper = require('@plantilla/shared/utils/pagination.util');
const { logAudit } = require('@plantilla/shared/utils/logger.util');
const notificationRepository = require('#schemas/repositories/notification.repository');
const { NotificationComponent, NotificationListDTO } = require('../dtos/notification.dto');

const ENTITY = { entityType: 'Notification' };

class NotificationInboxService {
  /**
   * @param {Object} [deps]
   * @param {Object} [deps.notificationRepository] - findInboxPaginated, countUnread, findOwnInApp,
   *                                                 markRead, markAllRead
   */
  constructor(deps = {}) {
    this.notifications = deps.notificationRepository ?? notificationRepository;
  }

  async list(userId, query) {
    const paginationParams = PaginationHelper.getPaginationParams(query);
    const unreadOnly = query.unreadOnly === true || query.unreadOnly === 'true';
    const { rows, count } = await this.notifications.findInboxPaginated(userId, { unreadOnly }, paginationParams);
    return NotificationListDTO(rows, PaginationHelper.buildListMetadata(count, paginationParams, { unreadOnly }));
  }

  async unreadCount(userId) {
    return { unread: await this.notifications.countUnread(userId) };
  }

  async markRead(notificationId, userId) {
    const notification = await this.notifications.findOwnInApp(notificationId, userId);
    if (!notification) {
      throw AppError.notFound('Notificación no encontrada');
    }
    // Ya leída: no se vuelve a escribir (marcar dos veces no debería mover la fecha).
    const updated = notification.read_at ? notification : await this.notifications.markRead(notificationId);
    return NotificationComponent(updated);
  }

  async markAllRead(userId) {
    const updated = await this.notifications.markAllRead(userId);
    logAudit('NOTIFICATIONS_MARKED_ALL_READ', userId, { updated }, ENTITY);
    return { updated };
  }
}

module.exports = Object.assign(new NotificationInboxService(), { NotificationInboxService });
