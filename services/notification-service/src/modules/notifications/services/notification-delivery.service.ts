// services/notification-service/src/modules/notifications/services/notification-delivery.service.ts
//
// CÓMO se entrega una notificación por cada canal: idempotencia por evento, registro del
// intento, llamada al proveedor y resultado. Una sola razón de cambio: la mecánica de
// entrega (SOLID: S). Qué se notifica y a quién lo decide notification.service.
//
// No conoce a SES, ni a Sequelize, ni a iam-service: habla con tres colaboradores que
// recibe por constructor (SOLID: D). Cambiar SES por SendGrid, Sequelize por Prisma o la
// llamada HTTP a iam por un cache no toca una línea de este archivo.

import { errorMessage } from '@plantilla/shared/utils/error-message.util';
import { logger, logAudit } from '@plantilla/shared/utils/logger.util';
import notificationRepository from '#schemas/repositories/notification.repository';
import emailSender from '#infra/email-sender';
import userDirectory from '#infra/user-directory';
import { CHANNELS, STATUS } from '#constants/domain-enums';
import type defineNotification from '#schemas/models/notification.model';

const ENTITY = { entityType: 'Notification' };
const MAX_ERROR_LENGTH = 500;

class NotificationDeliveryService {
  private readonly notifications: NotificationDeliveryService.NotificationRepositoryPort;
  private readonly emailSender: NotificationDeliveryService.EmailSenderPort;
  private readonly userDirectory: NotificationDeliveryService.UserDirectoryPort;

  constructor(deps: NotificationDeliveryService.Deps = {}) {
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
   * @param channels CHANNELS.*
   * @param email    si no viene y hay canal EMAIL, se consulta al directorio
   * @returns la fila in-app creada (null si no hubo ese canal o ya existía)
   */
  async deliver(
    notification: NotificationDeliveryService.Notification,
    channels: readonly string[],
    email: string | null = null
  ): Promise<defineNotification.Instance | null> {
    const inApp = channels.includes(CHANNELS.IN_APP) ? await this.notifications.createInAppOnce(notification) : null;

    if (channels.includes(CHANNELS.EMAIL)) {
      await this.#deliverEmail(notification, email);
    }
    return inApp;
  }

  async #deliverEmail(notification: NotificationDeliveryService.Notification, email: string | null): Promise<void> {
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
      await this.emailSender.send({ to: String(to), subject: notification.title, body: notification.body }, { ref: notificationId });
      await this.notifications.markSent(notificationId);
      logAudit('EMAIL_NOTIFICATION_SENT', 'system', { category: notification.category }, { ...ENTITY, entityId: notificationId });
    } catch (error: unknown) {
      await this.notifications.markFailed(notificationId, errorMessage(error).slice(0, MAX_ERROR_LENGTH));
      logger.error('Falló el envío de email', { notificationId, error: errorMessage(error) });
      throw error;
    }
  }
}

// eslint-disable-next-line @typescript-eslint/no-namespace
namespace NotificationDeliveryService {
  export type Notification = Parameters<typeof notificationRepository.createInAppOnce>[0];

  /** Contratos mínimos: solo lo que este service usa de cada colaborador (SOLID: I). */
  export type NotificationRepositoryPort = Pick<
    typeof notificationRepository,
    'createInAppOnce' | 'createPendingEmail' | 'findEmailBySourceEvent' | 'markSent' | 'markFailed'
  >;
  export type EmailSenderPort = Pick<typeof emailSender, 'send'>;
  export type UserDirectoryPort = Pick<typeof userDirectory, 'findContact'>;

  export interface Deps {
    notificationRepository?: NotificationRepositoryPort;
    emailSender?: EmailSenderPort;
    userDirectory?: UserDirectoryPort;
  }
}

const notificationDeliveryService = Object.assign(new NotificationDeliveryService(), { NotificationDeliveryService });

export = notificationDeliveryService;
