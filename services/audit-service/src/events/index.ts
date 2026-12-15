// services/audit-service/src/events/index.ts

import { EVENT_TYPES } from '@plantilla/shared/constants/events';
import type { EventBus } from '@plantilla/shared/events/event-bus';
import AuditLogService from '#modules/audit-logs/services/audit-log.service';

/** El sobre trae el registro de auditoría que armó logAudit en el servicio de origen. */
type RegistroDeAuditoria = Parameters<typeof AuditLogService.record>[0];

export const registerAuditEventHandlers = (bus: EventBus): void => {
  bus.subscribe(EVENT_TYPES.AUDIT_RECORDED, async (payload, event) => {
    // El payload llega como datos sin forma garantizada (viene de otro servicio); el service
    // descarta los que no traen `action`.
    await AuditLogService.record(payload as unknown as RegistroDeAuditoria, event.eventId);
  });
};
