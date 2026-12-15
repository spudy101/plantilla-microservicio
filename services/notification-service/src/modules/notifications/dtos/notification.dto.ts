// services/notification-service/src/modules/notifications/dtos/notification.dto.ts

import { ListResponseDTO, type Metadata, type MetadataInput } from '@plantilla/shared/dtos/metadata.dto';
import type defineNotification from '#schemas/models/notification.model';

/** Una notificación tal como sale por la API, campo por campo. */
export interface NotificationDTO {
  notificationId: string;
  category: string;
  title: string;
  body: string;
  data: unknown;
  isRead: boolean;
  readAt: Date | null;
  createdAt: Date | null;
}

export const NotificationComponent = (n: defineNotification.Attributes): NotificationDTO => ({
  notificationId: n.notification_id,
  category: n.category,
  title: n.title,
  body: n.body,
  data: n.data ?? null,
  isRead: Boolean(n.read_at),
  readAt: n.read_at ?? null,
  createdAt: n.createdAt ?? null
});

export const NotificationListDTO = (
  rows: defineNotification.Attributes[],
  metadata: MetadataInput
): { data: NotificationDTO[]; metadata: Metadata } => ListResponseDTO(rows, metadata, NotificationComponent);
