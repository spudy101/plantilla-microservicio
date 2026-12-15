// services/iam-service/src/modules/admin-users/services/admin-user.service.ts

import AppError from '@plantilla/shared/utils/app-error.util';
import PaginationHelper from '@plantilla/shared/utils/pagination.util';
import * as EventBus from '@plantilla/shared/events/event-bus';
import { logAudit } from '@plantilla/shared/utils/logger.util';
import { EVENT_TYPES } from '@plantilla/shared/constants/events';
import userRepository from '#schemas/repositories/user.repository';
import roleRepository from '#schemas/repositories/role.repository';
import { USER_STATUS, REVOKE_REASONS, type UserStatus } from '#constants/domain-enums';
import SessionService from '#modules/auth/services/session.service';
import { AdminUserListDTO, AdminUserDetailDTO, RoleDTO, type AdminUserDTO, type RoleDTOShape } from '../dtos/admin-user.dto';
import type { Metadata } from '@plantilla/shared/dtos/metadata.dto';

const ENTITY = { entityType: 'User' };

class AdminUserService {
  private readonly users: AdminUserService.UserRepositoryPort;
  private readonly roles: AdminUserService.RoleRepositoryPort;
  private readonly sessionService: AdminUserService.SessionServicePort;
  private readonly _eventBus: AdminUserService.EventBusPort | null;

  constructor(deps: AdminUserService.Deps = {}) {
    this.users = deps.userRepository ?? userRepository;
    this.roles = deps.roleRepository ?? roleRepository;
    this.sessionService = deps.sessionService ?? SessionService;
    this._eventBus = deps.eventBus ?? null;
  }

  private get events(): AdminUserService.EventBusPort {
    return this._eventBus ?? EventBus.get();
  }

  async list(
    query: PaginationHelper.QueryLike,
    adminUserId: string
  ): Promise<{ data: AdminUserDTO[]; metadata: Metadata }> {
    const paginationParams = PaginationHelper.getPaginationParams(query);
    const filters = PaginationHelper.buildFilters(query, ['status', 'roleId']);

    const { rows, count } = await this.users.findPaginatedWithRole(filters, paginationParams);

    logAudit('ADMIN_USERS_LISTED', adminUserId, { totalItems: count, page: paginationParams.page }, ENTITY);
    return AdminUserListDTO(rows, PaginationHelper.buildListMetadata(count, paginationParams, filters));
  }

  async getById(userId: string, adminUserId: string): Promise<AdminUserDTO> {
    const user = await this.users.findByIdWithRole(userId);
    if (!user) {
      throw AppError.notFound('Usuario no encontrado');
    }
    logAudit('ADMIN_USER_VIEWED', adminUserId, {}, { ...ENTITY, entityId: userId });
    return AdminUserDetailDTO(user);
  }

  /**
   * Bloquear revoca TODAS las sesiones activas del usuario (efecto inmediato en
   * gateway y servicios vía lista de revocación).
   */
  async updateStatus(
    userId: string,
    { status, reason }: AdminUserService.StatusChange,
    adminUserId: string
  ): Promise<AdminUserDTO> {
    if (userId === adminUserId) {
      throw AppError.conflict('No puedes cambiar el estado de tu propia cuenta');
    }
    const user = await this.users.findByIdWithRole(userId);
    if (!user) {
      throw AppError.notFound('Usuario no encontrado');
    }
    if (user.status === status) {
      return AdminUserDetailDTO(user);
    }

    const previousStatus = user.status;
    const updated = await this.users.changeStatus(userId, status);

    let revokedSessions = 0;
    if (status === USER_STATUS.BLOCKED) {
      revokedSessions = await this.sessionService.revokeAllForUser(userId, REVOKE_REASONS.USER_BLOCKED);
    }

    await this.events.publishSafe(EVENT_TYPES.USER_STATUS_CHANGED, {
      userId,
      previousStatus,
      status,
      reason: reason ?? null
    });
    logAudit(
      'ADMIN_USER_STATUS_CHANGED',
      adminUserId,
      { previousStatus, status, reason: reason ?? null, revokedSessions },
      { ...ENTITY, entityId: userId }
    );

    return AdminUserDetailDTO(updated ?? user);
  }

  async listRoles(adminUserId: string): Promise<RoleDTOShape[]> {
    const roles = await this.roles.findAllActive();
    logAudit('ADMIN_ROLES_LISTED', adminUserId, { total: roles.length }, { entityType: 'Role' });
    return roles.map(RoleDTO);
  }
}

// eslint-disable-next-line @typescript-eslint/no-namespace
namespace AdminUserService {
  /** Contratos mínimos: solo lo que este service usa de cada colaborador (SOLID: I). */
  export type UserRepositoryPort = Pick<typeof userRepository, 'findPaginatedWithRole' | 'findByIdWithRole' | 'changeStatus'>;
  export type RoleRepositoryPort = Pick<typeof roleRepository, 'findAllActive'>;
  export type SessionServicePort = Pick<typeof SessionService, 'revokeAllForUser'>;
  export type EventBusPort = Pick<ReturnType<typeof EventBus.get>, 'publishSafe'>;

  export interface Deps {
    userRepository?: UserRepositoryPort;
    roleRepository?: RoleRepositoryPort;
    sessionService?: SessionServicePort;
    eventBus?: EventBusPort;
  }

  export interface StatusChange {
    status: UserStatus;
    reason?: string | null;
  }
}

const adminUserService = Object.assign(new AdminUserService(), { AdminUserService });

export = adminUserService;
