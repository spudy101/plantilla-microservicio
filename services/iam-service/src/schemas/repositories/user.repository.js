// services/iam-service/src/schemas/repositories/user.repository.js
//
// Único lugar del servicio donde se consulta la tabla `users`. Hacia afuera: métodos con
// nombre de negocio y datos en camelCase; los nombres de columna, los `include` y los
// scopes de Sequelize no salen de este archivo (SOLID: D + I).

const BaseRepository = require('@plantilla/shared/repositories/base.repository');
const { models } = require('#schemas');
const { USER_STATUS } = require('#constants/domain-enums');

const ROLE_INCLUDE = { model: models.Role, as: 'role', attributes: ['role_id', 'code', 'name'] };

class UserRepository extends BaseRepository {
  constructor() {
    super(models.User);
  }

  // ─── Lecturas ─────────────────────────────────────────────────────────────

  /** Para login: incluye password_hash (que el defaultScope esconde) y el rol. */
  findByEmailHashWithPassword(emailHash) {
    return this.model.scope('withPassword').findOne({ where: { email_hash: emailHash }, include: [ROLE_INCLUDE] });
  }

  existsByEmailHash(emailHash) {
    return this._exists({ email_hash: emailHash });
  }

  findByIdWithRole(userId) {
    return this._findByPk(userId, { include: [ROLE_INCLUDE] });
  }

  /**
   * Listado de administración, con el rol incluido.
   * @param {{ status?: string, roleId?: string }} filters
   * @returns {Promise<{ rows: Object[], count: number }>}
   */
  findPaginatedWithRole(filters, paginationParams) {
    return this._paginate(
      { ...(filters.status && { status: filters.status }), ...(filters.roleId && { role_id: filters.roleId }) },
      paginationParams,
      { include: [ROLE_INCLUDE] }
    );
  }

  // ─── Escrituras ───────────────────────────────────────────────────────────

  /**
   * @param {{ emailEncrypted: string, emailHash: string, passwordHash: string, roleId: string }} credentials
   */
  createWithCredentials({ emailEncrypted, emailHash, passwordHash, roleId }) {
    return this._create({
      email_encrypted: emailEncrypted,
      email_hash: emailHash,
      password_hash: passwordHash,
      role_id: roleId
    });
  }

  /**
   * Guarda el resultado de un intento fallido. El cuánto y el hasta cuándo los decide la
   * política de negocio (modules/auth/policies/login-lockout.policy.js); acá solo se persiste.
   * @param {{ attempts: number, lockedUntil: Date|null }} state
   */
  applyLoginFailure(userId, { attempts, lockedUntil }) {
    return this._updateWhere({ failed_login_attempts: attempts, locked_until: lockedUntil }, { user_id: userId });
  }

  registerSuccessfulLogin(userId) {
    return this._updateWhere(
      { failed_login_attempts: 0, locked_until: null, last_login_at: new Date() },
      { user_id: userId }
    );
  }

  /**
   * Cambia el estado de la cuenta. Reactivar también limpia el bloqueo por intentos:
   * son el mismo hecho ("la cuenta vuelve a poder usarse") y conviene en un solo UPDATE.
   * @returns {Promise<Object|null>} la fila actualizada, con su rol
   */
  async changeStatus(userId, status) {
    const updated = await this._updateWhere(
      { status, ...(status === USER_STATUS.ACTIVE && { failed_login_attempts: 0, locked_until: null }) },
      { user_id: userId }
    );
    return updated === 0 ? null : this.findByIdWithRole(userId);
  }
}

module.exports = new UserRepository();
