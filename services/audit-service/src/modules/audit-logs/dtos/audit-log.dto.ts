// services/audit-service/src/modules/audit-logs/dtos/audit-log.dto.ts

import { ListResponseDTO, type Metadata, type MetadataInput } from '@plantilla/shared/dtos/metadata.dto';
import type defineAuditLog from '#schemas/models/audit-log.model';

/** Una fila de auditoría, campo por campo (nunca un spread de la instancia del ORM). */
export interface AuditLogDTO {
  auditId: string;
  action: string;
  actorId: string | null;
  sessionId: string | null;
  service: string;
  outcome: string;
  entityType: string | null;
  entityId: string | null;
  httpStatus: number | null;
  errorCode: string | null;
  errorMessage: string | null;
  details: unknown;
  correlationId: string | null;
  ip: string | null;
  userAgent: string | null;
  method: string | null;
  path: string | null;
  source: string | null;
  occurredAt: Date;
}

export const AuditLogComponent = (log: defineAuditLog.Attributes): AuditLogDTO => ({
  auditId: log.audit_id,
  action: log.action,
  actorId: log.actor_id,
  sessionId: log.session_id,
  service: log.service,
  outcome: log.outcome,
  entityType: log.entity_type,
  entityId: log.entity_id,
  httpStatus: log.http_status,
  errorCode: log.error_code,
  errorMessage: log.error_message,
  details: log.details ?? null, // ya viene sanitizado desde logAudit
  correlationId: log.correlation_id,
  ip: log.ip,
  userAgent: log.user_agent,
  method: log.method,
  path: log.path,
  source: log.source,
  occurredAt: log.occurred_at
});

export const AuditLogListDTO = (
  rows: defineAuditLog.Attributes[],
  metadata: MetadataInput
): { data: AuditLogDTO[]; metadata: Metadata } => ListResponseDTO(rows, metadata, AuditLogComponent);
