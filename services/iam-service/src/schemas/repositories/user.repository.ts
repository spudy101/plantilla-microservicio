// services/iam-service/src/schemas/repositories/user.repository.ts
//
// Único lugar del servicio donde se consulta la tabla `users`. Hacia afuera: métodos con
// nombre de negocio y datos en camelCase; los nombres de columna, los `include` y los
// scopes de Sequelize no salen de este archivo (SOLID: D + I).

import BaseRepository from '@plantilla/shared/repositories/base.repository';
import type PaginationHelper from '@plantilla/shared/utils/pagination.util';
import db from '#schemas';
import type defineUser from '#schemas/models/user.model';
import { USER_STATUS, type UserStatus } from '#constants/domain-enums';

const ROLE_INCLUDE = { model: db.models.Role, as: 'role', attributes: ['role_id', 'code', 'name'] };

class UserRepository extends BaseRepository<defineUser.Instance> {
  constructor() {
    super(db.models.User);
  }

  // ─── Lecturas ─────────────────────────────────────────────────────────────

  /** Para login: incluye password_hash (que el defaultScope esconde) y el rol. */
  findByEmailHashWithPassword(emailHash: string): Promise<defineUser.Instance | null> {
    return this.model.scope('withPassword').findOne({ where: { email_hash: emailHash }, include: [ROLE_INCLUDE] });
  }

  existsByEmailHash(emailHash: string): Promise<boolean> {
    return this._exists({ email_hash: emailHash });
  }

  findByIdWithRole(userId: string): Promise<defineUser.Instance | null> {
    return this._findByPk(userId, { include: [ROLE_INCLUDE] });
  }

  /** Listado de administración, con el rol incluido. */
  findPaginatedWithRole(
    filters: UserRepository.Filters,
    paginationParams: PaginationHelper.Params
  ): Promise<BaseRepository.Page<defineUser.Instance>> {
    return this._paginate(
      { ...(filters.status && { status: filters.status }), ...(filters.roleId && { role_id: filters.roleId }) },
      paginationParams,
      { include: [ROLE_INCLUDE] }
    );
  }

  // ─── Escrituras ───────────────────────────────────────────────────────────

  createWithCredentials({
    emailEncrypted,
    emailHash,
    passwordHash,
    roleId
  }: UserRepository.Credentials): Promise<defineUser.Instance> {
    return this._create({
      email_encrypted: emailEncrypted,
      email_hash: emailHash,
      password_hash: passwordHash,
      role_id: roleId
    });
  }

  /**
   * Guarda el resultado de un intento fallido. El cuánto y el hasta cuándo los decide la
   * política de negocio (modules/auth/policies/login-lockout.policy.ts); acá solo se persiste.
   */
  applyLoginFailure(userId: string, { attempts, lockedUntil }: UserRepository.LoginFailure): Promise<number> {
    return this._updateWhere({ failed_login_attempts: attempts, locked_until: lockedUntil }, { user_id: userId });
  }

  registerSuccessfulLogin(userId: string): Promise<number> {
    return this._updateWhere({ failed_login_attempts: 0, locked_until: null, last_login_at: new Date() }, { user_id: userId });
  }

  /**
   * Cambia el estado de la cuenta. Reactivar también limpia el bloqueo por intentos:
   * son el mismo hecho ("la cuenta vuelve a poder usarse") y conviene en un solo UPDATE.
   * @returns la fila actualizada, con su rol
   */
  async changeStatus(userId: string, status: UserStatus): Promise<defineUser.Instance | null> {
    const updated = await this._updateWhere(
      { status, ...(status === USER_STATUS.ACTIVE && { failed_login_attempts: 0, locked_until: null }) },
      { user_id: userId }
    );
    return updated === 0 ? null : this.findByIdWithRole(userId);
  }
}

// eslint-disable-next-line @typescript-eslint/no-namespace
namespace UserRepository {
  export interface Filters {
    status?: string;
    roleId?: string;
    [key: string]: unknown;
  }

  export interface Credentials {
    emailEncrypted: string;
    emailHash: string;
    passwordHash: string;
    roleId: string;
  }

  export interface LoginFailure {
    attempts: number;
    lockedUntil: Date | null;
  }
}

const userRepository = new UserRepository();

export = userRepository;
