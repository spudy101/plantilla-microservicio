// services/notification-service/src/modules/notifications/services/notification-inbox.service.ts
//
// La bandeja del usuario: listar, contar no leídas y marcar leídas. Cambia por razones de
// producto (qué ve el usuario), no por razones de entrega ni de proveedor (SOLID: S).

import AppError from '@plantilla/shared/utils/app-error.util';
import PaginationHelper from '@plantilla/shared/utils/pagination.util';
import { logAudit } from '@plantilla/shared/utils/logger.util';
import notificationRepository from '#schemas/repositories/notification.repository';
import { NotificationComponent, NotificationListDTO, type NotificationDTO } from '../dtos/notification.dto';
import type { Metadata } from '@plantilla/shared/dtos/metadata.dto';

const ENTITY = { entityType: 'Notification' };

class NotificationInboxService {
  private readonly notifications: NotificationInboxService.NotificationRepositoryPort;

  constructor(deps: NotificationInboxService.Deps = {}) {
    this.notifications = deps.notificationRepository ?? notificationRepository;
  }

  async list(
    userId: string,
    query: PaginationHelper.QueryLike
  ): Promise<{ data: NotificationDTO[]; metadata: Metadata }> {
    const paginationParams = PaginationHelper.getPaginationParams(query);
    const unreadOnly = query.unreadOnly === true || query.unreadOnly === 'true';
    const { rows, count } = await this.notifications.findInboxPaginated(userId, { unreadOnly }, paginationParams);
    return NotificationListDTO(rows, PaginationHelper.buildListMetadata(count, paginationParams, { unreadOnly }));
  }

  async unreadCount(userId: string): Promise<{ unread: number }> {
    return { unread: await this.notifications.countUnread(userId) };
  }

  async markRead(notificationId: string, userId: string): Promise<NotificationDTO> {
    const notification = await this.notifications.findOwnInApp(notificationId, userId);
    if (!notification) {
      throw AppError.notFound('Notificación no encontrada');
    }
    // Ya leída: no se vuelve a escribir (marcar dos veces no debería mover la fecha).
    const updated = notification.read_at ? notification : await this.notifications.markRead(notificationId);
    return NotificationComponent(updated ?? notification);
  }

  async markAllRead(userId: string): Promise<{ updated: number }> {
    const updated = await this.notifications.markAllRead(userId);
    logAudit('NOTIFICATIONS_MARKED_ALL_READ', userId, { updated }, ENTITY);
    return { updated };
  }
}

// eslint-disable-next-line @typescript-eslint/no-namespace
namespace NotificationInboxService {
  /** Contrato mínimo: solo lo que la bandeja usa del repositorio (SOLID: I). */
  export type NotificationRepositoryPort = Pick<
    typeof notificationRepository,
    'findInboxPaginated' | 'countUnread' | 'findOwnInApp' | 'markRead' | 'markAllRead'
  >;

  export interface Deps {
    notificationRepository?: NotificationRepositoryPort;
  }
}

const notificationInboxService = Object.assign(new NotificationInboxService(), { NotificationInboxService });

export = notificationInboxService;
