// services/notification-service/src/schemas/repositories/notification.repository.ts
//
// Único lugar del servicio que habla Sequelize. Hacia afuera expone métodos con NOMBRE DE
// NEGOCIO ("marcar enviada", "buscar el email de este evento") y recibe/devuelve datos en
// camelCase: los nombres de columna no salen de este archivo.
//
// Así, renombrar una columna o cambiar de ORM se resuelve acá y ningún service se entera
// (SOLID: D). Y como no hereda un CRUD genérico, nadie puede hacer `repo.update(...)` con
// un WHERE arbitrario desde la lógica de negocio (SOLID: I + L).

import BaseRepository from '@plantilla/shared/repositories/base.repository';
import type PaginationHelper from '@plantilla/shared/utils/pagination.util';
import db from '#schemas';
import type defineNotification from '#schemas/models/notification.model';
import { CHANNELS, STATUS } from '#constants/domain-enums';

/** Dominio (camelCase) → columnas (snake_case). El único mapeo del servicio. */
const toColumns = ({ userId, category, title, body, data = null, sourceEventId = null }: NotificationRepository.New) => ({
  user_id: userId,
  category,
  title,
  body,
  data,
  source_event_id: sourceEventId
});

class NotificationRepository extends BaseRepository<defineNotification.Instance> {
  constructor() {
    super(db.models.Notification);
  }

  // ─── Bandeja in-app ───────────────────────────────────────────────────────

  findInboxPaginated(
    userId: string,
    { unreadOnly = false }: { unreadOnly?: boolean } = {},
    paginationParams: PaginationHelper.Params
  ): Promise<BaseRepository.Page<defineNotification.Instance>> {
    return this._paginate(
      { user_id: userId, channel: CHANNELS.IN_APP, ...(unreadOnly && { read_at: null }) },
      paginationParams
    );
  }

  countUnread(userId: string): Promise<number> {
    return this._count({ user_id: userId, channel: CHANNELS.IN_APP, read_at: null });
  }

  /** Una in-app del propio usuario (el filtro por dueño es parte de la consulta, no del service). */
  findOwnInApp(notificationId: string, userId: string): Promise<defineNotification.Instance | null> {
    return this._findOne({ notification_id: notificationId, user_id: userId, channel: CHANNELS.IN_APP });
  }

  /** @returns la fila ya marcada */
  markRead(notificationId: string): Promise<defineNotification.Instance | null> {
    return this._updateByPk(notificationId, { read_at: new Date() });
  }

  /** @returns cuántas se marcaron */
  markAllRead(userId: string): Promise<number> {
    return this._updateWhere({ read_at: new Date() }, { user_id: userId, channel: CHANNELS.IN_APP, read_at: null });
  }

  // ─── Altas por canal ──────────────────────────────────────────────────────

  /**
   * Crea la in-app salvo que el mismo evento ya la haya creado (reentrega del bus).
   * @returns la fila creada, o null si ya existía
   */
  async createInAppOnce(notification: NotificationRepository.New): Promise<defineNotification.Instance | null> {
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
  createPendingEmail(notification: NotificationRepository.New): Promise<defineNotification.Instance> {
    return this._create({ ...toColumns(notification), channel: CHANNELS.EMAIL, status: STATUS.PENDING });
  }

  /** El intento de email de un evento concreto, si ya existe (para no reenviar). */
  findEmailBySourceEvent(sourceEventId: string): Promise<defineNotification.Instance | null> {
    return this._findOne({ source_event_id: sourceEventId, channel: CHANNELS.EMAIL });
  }

  // ─── Resultado del envío ──────────────────────────────────────────────────

  markSent(notificationId: string): Promise<defineNotification.Instance | null> {
    return this._updateByPk(notificationId, { status: STATUS.SENT, sent_at: new Date(), error_message: null });
  }

  markFailed(notificationId: string, errorMessage: string): Promise<defineNotification.Instance | null> {
    return this._updateByPk(notificationId, { status: STATUS.FAILED, error_message: errorMessage });
  }
}

// eslint-disable-next-line @typescript-eslint/no-namespace
namespace NotificationRepository {
  /** Una notificación nueva, en el lenguaje del dominio (camelCase, sin canal ni estado). */
  export interface New {
    userId: string;
    category: string;
    title: string;
    body: string;
    data?: unknown;
    sourceEventId?: string | null;
  }
}

const notificationRepository = new NotificationRepository();

export = notificationRepository;
