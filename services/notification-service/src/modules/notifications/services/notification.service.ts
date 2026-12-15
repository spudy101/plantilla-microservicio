// services/notification-service/src/modules/notifications/services/notification.service.ts
//
// QUÉ se notifica y a quién: punto de entrada ÚNICO para crear notificaciones (handlers de
// eventos y endpoints de admin). La mecánica de cada canal la hace notification-delivery;
// la bandeja del usuario, notification-inbox (SOLID: S — esta fachada solo orquesta).

import { logAudit } from '@plantilla/shared/utils/logger.util';
import notificationDeliveryService from './notification-delivery.service';
import { NotificationComponent, type NotificationDTO } from '../dtos/notification.dto';
import { CHANNELS, CATEGORIES } from '#constants/domain-enums';
import type defineNotification from '#schemas/models/notification.model';

const ENTITY = { entityType: 'Notification' };

class NotificationService {
  private readonly delivery: NotificationService.DeliveryPort;

  constructor(deps: NotificationService.Deps = {}) {
    this.delivery = deps.delivery ?? notificationDeliveryService;
  }

  /** @returns la in-app creada, si hubo */
  notify({
    userId,
    content,
    channels = [CHANNELS.IN_APP],
    email = null,
    data = null,
    sourceEventId = null
  }: NotificationService.NotifyParams): Promise<defineNotification.Instance | null> {
    return this.delivery.deliver({ userId, ...content, data, sourceEventId }, channels, email);
  }

  /** POST /admin/notifications — envío manual de un administrador (queda auditado). */
  async adminSend(
    { userId, title, body, channels }: NotificationService.AdminSendParams,
    adminUserId: string
  ): Promise<NotificationDTO | null> {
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

// eslint-disable-next-line @typescript-eslint/no-namespace
namespace NotificationService {
  /** Contrato mínimo: solo `deliver` (SOLID: I). */
  export type DeliveryPort = Pick<typeof notificationDeliveryService, 'deliver'>;

  export interface Deps {
    delivery?: DeliveryPort;
  }

  export interface NotifyParams {
    userId: string;
    content: { category: string; title: string; body: string };
    /** CHANNELS.* (por defecto solo in-app). */
    channels?: readonly string[];
    /** Si no viene y se pide EMAIL, se resuelve en la entrega. */
    email?: string | null;
    data?: unknown;
    sourceEventId?: string | null;
  }

  export interface AdminSendParams {
    userId: string;
    title: string;
    body: string;
    channels?: readonly string[];
  }
}

const notificationService = Object.assign(new NotificationService(), { NotificationService });

export = notificationService;
