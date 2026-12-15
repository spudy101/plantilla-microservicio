// services/audit-service/src/schemas/repositories/audit-log.repository.ts
//
// Rastro APPEND-ONLY: este repositorio expone `append` y lecturas, y nada más.
//
// Puede extender BaseRepository sin romper Liskov justamente porque esa base no trae un
// CRUD genérico: no hereda `update` ni `delete` públicos que después tendría que
// sobreescribir lanzando "no soportado" (SOLID: L).

import { Op } from 'sequelize';
import BaseRepository from '@plantilla/shared/repositories/base.repository';
import type PaginationHelper from '@plantilla/shared/utils/pagination.util';
import db from '#schemas';
import type defineAuditLog from '#schemas/models/audit-log.model';

const MAX_TEXT = 500;
const truncate = (value: unknown): string | null => (value == null ? null : String(value).slice(0, MAX_TEXT));

/** Filtros de la API (camelCase) → columnas. */
const FILTER_COLUMNS = Object.freeze({
  actorId: 'actor_id',
  action: 'action',
  service: 'service',
  outcome: 'outcome',
  entityType: 'entity_type',
  entityId: 'entity_id',
  correlationId: 'correlation_id'
});

class AuditLogRepository extends BaseRepository<defineAuditLog.Instance> {
  constructor() {
    super(db.models.AuditLog);
  }

  /**
   * Inserta un registro (idempotente por event_id).
   * @param record formato de logAudit (camelCase)
   * @returns true si se insertó
   */
  async append(record: AuditLogRepository.Record, eventId: string | null = null): Promise<boolean> {
    if (eventId && (await this._count({ event_id: eventId }))) {
      return false;
    }
    await this._create({
      event_id: eventId,
      action: record.action,
      actor_id: record.actorId ?? null,
      session_id: record.sessionId ?? null,
      service: record.service ?? 'unknown',
      outcome: record.outcome ?? 'success',
      entity_type: record.entityType ?? null,
      entity_id: record.entityId == null ? null : String(record.entityId),
      http_status: record.httpStatus ?? null,
      error_code: record.errorCode ?? null,
      error_message: truncate(record.errorMessage),
      details: record.details ?? null,
      correlation_id: record.correlationId ?? null,
      ip: record.ip ?? null,
      user_agent: truncate(record.userAgent),
      method: record.method ?? null,
      path: truncate(record.path),
      source: record.source ?? null,
      occurred_at: record.occurredAt ? new Date(record.occurredAt) : new Date()
    });
    return true;
  }

  findById(auditId: string): Promise<defineAuditLog.Instance | null> {
    return this._findByPk(auditId);
  }

  /**
   * Búsqueda paginada por los filtros de la API. El rango de fechas y los operadores de
   * Sequelize viven acá: el service solo pasa los filtros ya validados.
   */
  searchPaginated(
    filters: AuditLogRepository.Filters,
    paginationParams: PaginationHelper.Params
  ): Promise<BaseRepository.Page<defineAuditLog.Instance>> {
    const criteria: Record<string, unknown> = {};
    for (const [key, column] of Object.entries(FILTER_COLUMNS)) {
      const valor = filters[key];
      if (valor) {
        criteria[column] = valor;
      }
    }
    const dateFrom = filters.dateFrom ? new Date(String(filters.dateFrom)) : null;
    const dateTo = filters.dateTo ? new Date(String(filters.dateTo)) : null;
    if (dateFrom || dateTo) {
      criteria.occurred_at = {
        ...(dateFrom ? { [Op.gte]: dateFrom } : {}),
        ...(dateTo ? { [Op.lte]: dateTo } : {})
      };
    }
    return this._paginate(criteria, paginationParams, { sortField: 'occurred_at' });
  }
}

// eslint-disable-next-line @typescript-eslint/no-namespace
namespace AuditLogRepository {
  /** Lo que `append` acepta: el registro que arma logAudit, o el payload de un evento del bus. */
  export interface Record {
    action: string;
    actorId?: string | null;
    sessionId?: string | null;
    service?: string | null;
    outcome?: string | null;
    entityType?: string | null;
    entityId?: string | number | null;
    httpStatus?: number | null;
    errorCode?: string | null;
    errorMessage?: string | null;
    details?: unknown;
    correlationId?: string | null;
    ip?: string | null;
    userAgent?: string | null;
    method?: string | null;
    path?: string | null;
    source?: string | null;
    occurredAt?: string | Date | null;
  }

  /** Los filtros ya validados que llegan del service (`dateFrom`/`dateTo` en ISO 8601). */
  export type Filters = PaginationHelper.Filters;
}

const auditLogRepository = new AuditLogRepository();

export = auditLogRepository;
