// services/notification-service/src/events/index.ts
//
// Eventos que CONSUME este servicio. El eventId del sobre se pasa como
// sourceEventId para que una reentrega no duplique notificaciones.

import { EVENT_TYPES } from '@plantilla/shared/constants/events';
import type { EventBus } from '@plantilla/shared/events/event-bus';
import NotificationService from '#modules/notifications/services/notification.service';
import NotificationTemplates from '#modules/notifications/templates/notification.templates';
import { CHANNELS } from '#constants/domain-enums';

const BOTH = [CHANNELS.IN_APP, CHANNELS.EMAIL];

/** Lo que estos handlers leen del payload. Llega de otro servicio: nada está garantizado. */
interface Payload {
  userId?: string;
  email?: string | null;
  firstName?: string | null;
  status?: string;
  reason?: string;
  category?: string;
  title?: string;
  body?: string;
  channels?: string[];
  data?: unknown;
}

export const registerNotificationEventHandlers = (bus: EventBus): void => {
  // Bienvenida: el evento ya trae el email → no hace falta llamar a iam.
  bus.subscribe(EVENT_TYPES.USER_REGISTERED, async (raw, event) => {
    const payload = raw as Payload;
    await NotificationService.notify({
      userId: String(payload.userId),
      content: NotificationTemplates.welcome(payload),
      channels: BOTH,
      email: payload.email ?? null,
      sourceEventId: event.eventId
    });
  });

  // Alerta de seguridad solo cuando la sesión se revocó por reutilización del refresh.
  bus.subscribe(EVENT_TYPES.SESSION_REVOKED, async (raw, event) => {
    const payload = raw as Payload;
    if (payload.reason !== 'REFRESH_TOKEN_REUSE') {
      return;
    }
    await NotificationService.notify({
      userId: String(payload.userId),
      content: NotificationTemplates.refreshTokenReuse(),
      channels: BOTH, // el email se resuelve vía iam-service (/internal)
      sourceEventId: event.eventId
    });
  });

  bus.subscribe(EVENT_TYPES.USER_STATUS_CHANGED, async (raw, event) => {
    const payload = raw as Payload;
    await NotificationService.notify({
      userId: String(payload.userId),
      content: NotificationTemplates.accountStatusChanged(payload),
      channels: [CHANNELS.IN_APP],
      sourceEventId: event.eventId
    });
  });

  // Cualquier servicio puede pedir una notificación publicando este evento.
  bus.subscribe(EVENT_TYPES.NOTIFICATION_REQUESTED, async (raw, event) => {
    const payload = raw as Payload;
    await NotificationService.notify({
      userId: String(payload.userId),
      content: { category: payload.category ?? 'GENERAL', title: String(payload.title), body: String(payload.body) },
      channels: payload.channels ?? [CHANNELS.IN_APP],
      data: payload.data ?? null,
      sourceEventId: event.eventId
    });
  });
};
