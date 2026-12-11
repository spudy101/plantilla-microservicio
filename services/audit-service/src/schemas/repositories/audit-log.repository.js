// services/audit-service/src/schemas/repositories/audit-log.repository.js
//
// Rastro APPEND-ONLY: este repositorio expone `append` y lecturas, y nada más.
//
// Puede extender BaseRepository sin romper Liskov justamente porque esa base no trae un
// CRUD genérico: no hereda `update` ni `delete` públicos que después tendría que
// sobreescribir lanzando "no soportado" (SOLID: L).

const { Op } = require('sequelize');
const BaseRepository = require('@plantilla/shared/repositories/base.repository');
const { models } = require('#schemas');

const MAX_TEXT = 500;
const truncate = value => (value == null ? null : String(value).slice(0, MAX_TEXT));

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

class AuditLogRepository extends BaseRepository {
  constructor() {
    super(models.AuditLog);
  }

  /**
   * Inserta un registro (idempotente por event_id).
   * @param {Object} record - formato de logAudit (camelCase)
   * @param {string|null} eventId
   * @returns {Promise<boolean>} true si se insertó
   */
  async append(record, eventId = null) {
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

  findById(auditId) {
    return this._findByPk(auditId);
  }

  /**
   * Búsqueda paginada por los filtros de la API. El rango de fechas y los operadores de
   * Sequelize viven acá: el service solo pasa los filtros ya validados.
   *
   * @param {{ actorId?, action?, service?, outcome?, entityType?, entityId?, correlationId?,
   *           dateFrom?, dateTo? }} filters
   * @returns {Promise<{ rows: Object[], count: number }>}
   */
  searchPaginated(filters, paginationParams) {
    const criteria = {};
    for (const [key, column] of Object.entries(FILTER_COLUMNS)) {
      if (filters[key]) {
        criteria[column] = filters[key];
      }
    }
    if (filters.dateFrom || filters.dateTo) {
      criteria.occurred_at = {
        ...(filters.dateFrom && { [Op.gte]: new Date(filters.dateFrom) }),
        ...(filters.dateTo && { [Op.lte]: new Date(filters.dateTo) })
      };
    }
    return this._paginate(criteria, paginationParams, { sortField: 'occurred_at' });
  }
}

module.exports = new AuditLogRepository();
