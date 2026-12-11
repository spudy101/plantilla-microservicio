// services/notification-service/src/modules/notifications/services/notification-delivery.service.js
//
// CÓMO se entrega una notificación por cada canal: idempotencia por evento, registro del
// intento, llamada al proveedor y resultado. Una sola razón de cambio: la mecánica de
// entrega (SOLID: S). Qué se notifica y a quién lo decide notification.service.
//
// No conoce a SES, ni a Sequelize, ni a iam-service: habla con tres colaboradores que
// recibe por constructor (SOLID: D). Cambiar SES por SendGrid, Sequelize por Prisma o la
// llamada HTTP a iam por un cache no toca una línea de este archivo.

const { logger, logAudit } = require('@plantilla/shared/utils/logger.util');
const notificationRepository = require('#schemas/repositories/notification.repository');
const emailSender = require('#infra/email-sender');
const userDirectory = require('#infra/user-directory');
const { CHANNELS, STATUS } = require('#constants/domain-enums');

const ENTITY = { entityType: 'Notification' };
const MAX_ERROR_LENGTH = 500;

class NotificationDeliveryService {
  /**
   * @param {Object} [deps]
   * @param {Object} [deps.notificationRepository] - createInAppOnce, createPendingEmail,
   *                                                 findEmailBySourceEvent, markSent, markFailed
   * @param {Object} [deps.emailSender]            - puerto EmailSender (send)
   * @param {Object} [deps.userDirectory]          - puerto UserDirectory (findContact)
   */
  constructor(deps = {}) {
    this.notifications = deps.notificationRepository ?? notificationRepository;
    this.emailSender = deps.emailSender ?? emailSender;
    this.userDirectory = deps.userDirectory ?? userDirectory;
  }

  /**
   * Entrega la misma notificación por los canales pedidos.
   *
   * Idempotente por (sourceEventId, canal): si el bus reentrega el evento, la in-app no se
   * duplica y el email solo se reintenta si antes falló. Si el email falla LANZA, para que
   * el bus reintente el evento.
   *
   * @param {Object} notification
   * @param {string} notification.userId
   * @param {string} notification.category
   * @param {string} notification.title
   * @param {string} notification.body
   * @param {Object} [notification.data]
   * @param {string} [notification.sourceEventId]
   * @param {string[]} channels                    - CHANNELS.*
   * @param {string|null} [email]                  - si no viene y hay canal EMAIL, se consulta al directorio
   * @returns {Promise<Object|null>} la fila in-app creada (null si no hubo ese canal o ya existía)
   */
  async deliver(notification, channels, email = null) {
    const inApp = channels.includes(CHANNELS.IN_APP) ? await this.notifications.createInAppOnce(notification) : null;

    if (channels.includes(CHANNELS.EMAIL)) {
      await this.#deliverEmail(notification, email);
    }
    return inApp;
  }

  /** @private */
  async #deliverEmail(notification, email) {
    const existing = notification.sourceEventId
      ? await this.notifications.findEmailBySourceEvent(notification.sourceEventId)
      : null;
    if (existing?.status === STATUS.SENT) {
      return; // ya se envió para este evento: una reentrega no lo manda dos veces
    }

    const row = existing ?? (await this.notifications.createPendingEmail(notification));
    const notificationId = row.notification_id;

    try {
      const to = email ?? (await this.userDirectory.findContact(notification.userId)).email;
      await this.emailSender.send(
        { to, subject: notification.title, body: notification.body },
        { ref: notificationId }
      );
      await this.notifications.markSent(notificationId);
      logAudit('EMAIL_NOTIFICATION_SENT', 'system', { category: notification.category }, { ...ENTITY, entityId: notificationId });
    } catch (error) {
      await this.notifications.markFailed(notificationId, String(error.message).slice(0, MAX_ERROR_LENGTH));
      logger.error('Falló el envío de email', { notificationId, error: error.message });
      throw error;
    }
  }
}

module.exports = Object.assign(new NotificationDeliveryService(), { NotificationDeliveryService });
