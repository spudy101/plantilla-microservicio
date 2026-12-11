// services/notification-service/src/schemas/repositories/notification.repository.js
//
// Único lugar del servicio que habla Sequelize. Hacia afuera expone métodos con NOMBRE DE
// NEGOCIO ("marcar enviada", "buscar el email de este evento") y recibe/devuelve datos en
// camelCase: los nombres de columna no salen de este archivo.
//
// Así, renombrar una columna o cambiar de ORM se resuelve acá y ningún service se entera
// (SOLID: D). Y como no hereda un CRUD genérico, nadie puede hacer `repo.update(...)` con
// un WHERE arbitrario desde la lógica de negocio (SOLID: I + L).

const BaseRepository = require('@plantilla/shared/repositories/base.repository');
const { models } = require('#schemas');
const { CHANNELS, STATUS } = require('#constants/domain-enums');

/** Dominio (camelCase) → columnas (snake_case). El único mapeo del servicio. */
const toColumns = ({ userId, category, title, body, data = null, sourceEventId = null }) => ({
  user_id: userId,
  category,
  title,
  body,
  data,
  source_event_id: sourceEventId
});

class NotificationRepository extends BaseRepository {
  constructor() {
    super(models.Notification);
  }

  // ─── Bandeja in-app ───────────────────────────────────────────────────────

  /** @returns {Promise<{ rows: Object[], count: number }>} */
  findInboxPaginated(userId, { unreadOnly = false } = {}, paginationParams) {
    return this._paginate(
      { user_id: userId, channel: CHANNELS.IN_APP, ...(unreadOnly && { read_at: null }) },
      paginationParams
    );
  }

  countUnread(userId) {
    return this._count({ user_id: userId, channel: CHANNELS.IN_APP, read_at: null });
  }

  /** Una in-app del propio usuario (el filtro por dueño es parte de la consulta, no del service). */
  findOwnInApp(notificationId, userId) {
    return this._findOne({ notification_id: notificationId, user_id: userId, channel: CHANNELS.IN_APP });
  }

  /** @returns {Promise<Object|null>} la fila ya marcada */
  markRead(notificationId) {
    return this._updateByPk(notificationId, { read_at: new Date() });
  }

  /** @returns {Promise<number>} cuántas se marcaron */
  markAllRead(userId) {
    return this._updateWhere(
      { read_at: new Date() },
      { user_id: userId, channel: CHANNELS.IN_APP, read_at: null }
    );
  }

  // ─── Altas por canal ──────────────────────────────────────────────────────

  /**
   * Crea la in-app salvo que el mismo evento ya la haya creado (reentrega del bus).
   * @returns {Promise<Object|null>} la fila creada, o null si ya existía
   */
  async createInAppOnce(notification) {
    if (notification.sourceEventId) {
      const existing = await this._findOne({
        source_event_id: notification.sourceEventId,
        channel: CHANNELS.IN_APP
      });
      if (existing) {
        return null;
      }
    }
    return this._create({
      ...toColumns(notification),
      channel: CHANNELS.IN_APP,
      status: STATUS.SENT,
      sent_at: new Date()
    });
  }

  /** La fila que registra el intento de envío por email, antes de llamar al proveedor. */
  createPendingEmail(notification) {
    return this._create({ ...toColumns(notification), channel: CHANNELS.EMAIL, status: STATUS.PENDING });
  }

  /** El intento de email de un evento concreto, si ya existe (para no reenviar). */
  findEmailBySourceEvent(sourceEventId) {
    return this._findOne({ source_event_id: sourceEventId, channel: CHANNELS.EMAIL });
  }

  // ─── Resultado del envío ──────────────────────────────────────────────────

  markSent(notificationId) {
    return this._updateByPk(notificationId, { status: STATUS.SENT, sent_at: new Date(), error_message: null });
  }

  markFailed(notificationId, errorMessage) {
    return this._updateByPk(notificationId, { status: STATUS.FAILED, error_message: errorMessage });
  }
}

module.exports = new NotificationRepository();
