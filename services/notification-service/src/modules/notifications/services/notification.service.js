// services/notification-service/src/modules/notifications/services/notification.service.js
//
// QUÉ se notifica y a quién: punto de entrada ÚNICO para crear notificaciones (handlers de
// eventos y endpoints de admin). La mecánica de cada canal la hace notification-delivery;
// la bandeja del usuario, notification-inbox (SOLID: S — esta fachada solo orquesta).

const { logAudit } = require('@plantilla/shared/utils/logger.util');
const notificationDeliveryService = require('./notification-delivery.service');
const { NotificationComponent } = require('../dtos/notification.dto');
const { CHANNELS, CATEGORIES } = require('#constants/domain-enums');

const ENTITY = { entityType: 'Notification' };

class NotificationService {
  /**
   * @param {Object} [deps]
   * @param {Object} [deps.delivery] - NotificationDeliveryService (deliver)
   */
  constructor(deps = {}) {
    this.delivery = deps.delivery ?? notificationDeliveryService;
  }

  /**
   * @param {Object} params
   * @param {string} params.userId
   * @param {{ category: string, title: string, body: string }} params.content
   * @param {string[]} [params.channels]      - CHANNELS.* (por defecto solo in-app)
   * @param {string|null} [params.email]      - si no viene y se pide EMAIL, se resuelve en la entrega
   * @param {Object|null} [params.data]
   * @param {string|null} [params.sourceEventId]
   * @returns {Promise<Object|null>} la in-app creada, si hubo
   */
  notify({ userId, content, channels = [CHANNELS.IN_APP], email = null, data = null, sourceEventId = null }) {
    return this.delivery.deliver({ userId, ...content, data, sourceEventId }, channels, email);
  }

  /** POST /admin/notifications — envío manual de un administrador (queda auditado). */
  async adminSend({ userId, title, body, channels }, adminUserId) {
    const notification = await this.notify({
      userId,
      content: { category: CATEGORIES.GENERAL, title, body },
      channels
    });
    logAudit(
      'ADMIN_NOTIFICATION_SENT',
      adminUserId,
      { userId, channels },
      { ...ENTITY, entityId: notification?.notification_id ?? null }
    );
    return notification ? NotificationComponent(notification) : null;
  }
}

module.exports = Object.assign(new NotificationService(), { NotificationService });
