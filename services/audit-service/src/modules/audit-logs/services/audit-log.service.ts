// services/audit-service/src/modules/audit-logs/services/audit-log.service.ts

import AppError from '@plantilla/shared/utils/app-error.util';
import PaginationHelper from '@plantilla/shared/utils/pagination.util';
import { logger, logAudit } from '@plantilla/shared/utils/logger.util';
import auditLogRepository from '#schemas/repositories/audit-log.repository';
import { AuditLogComponent, AuditLogListDTO, type AuditLogDTO } from '../dtos/audit-log.dto';
import type { Metadata } from '@plantilla/shared/dtos/metadata.dto';

const FILTERS = ['actorId', 'action', 'service', 'outcome', 'entityType', 'entityId', 'correlationId', 'dateFrom', 'dateTo'];
const ENTITY = { entityType: 'AuditLog' };

class AuditLogService {
  private readonly auditLogs: AuditLogService.AuditLogRepositoryPort;

  constructor(deps: AuditLogService.Deps = {}) {
    this.auditLogs = deps.auditLogRepository ?? auditLogRepository;
  }

  /** Persiste un registro venido del bus (idempotente por eventId). */
  record(record: AuditLogService.IncomingRecord, eventId: string | null): Promise<boolean> {
    if (!record?.action) {
      logger.warn('Registro de auditoría sin action descartado', { eventId });
      return Promise.resolve(false);
    }
    return this.auditLogs.append(record, eventId);
  }

  async list(query: PaginationHelper.QueryLike, adminUserId: string): Promise<{ data: AuditLogDTO[]; metadata: Metadata }> {
    const paginationParams = PaginationHelper.getPaginationParams(query);
    const filters = PaginationHelper.buildFilters(query, FILTERS);
    const { rows, count } = await this.auditLogs.searchPaginated(filters, paginationParams);

    // Consultar la auditoría también se audita (quién miró qué).
    logAudit('AUDIT_LOGS_QUERIED', adminUserId, { filters, totalItems: count }, ENTITY);
    const metadata = PaginationHelper.buildListMetadata(count, { ...paginationParams, sortBy: 'occurred_at' }, filters);
    return AuditLogListDTO(rows, metadata);
  }

  async getById(auditId: string, adminUserId: string): Promise<AuditLogDTO> {
    const log = await this.auditLogs.findById(auditId);
    if (!log) {
      throw AppError.notFound('Registro de auditoría no encontrado');
    }
    logAudit('AUDIT_LOG_VIEWED', adminUserId, {}, { ...ENTITY, entityId: auditId });
    return AuditLogComponent(log);
  }
}

// eslint-disable-next-line @typescript-eslint/no-namespace
namespace AuditLogService {
  /** El contrato mínimo: solo los métodos que este service usa del repositorio (SOLID: I). */
  export type AuditLogRepositoryPort = Pick<typeof auditLogRepository, 'append' | 'findById' | 'searchPaginated'>;

  export interface Deps {
    auditLogRepository?: AuditLogRepositoryPort;
  }

  /** Lo que llega por el bus: un registro de auditoría que puede venir incompleto. */
  export type IncomingRecord = Parameters<AuditLogRepositoryPort['append']>[0];
}

// instancia para los controllers + clase para los tests y la composición
const auditLogService = Object.assign(new AuditLogService(), { AuditLogService });

export = auditLogService;
