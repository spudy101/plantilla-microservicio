// services/iam-service/src/modules/auth/services/auth.service.js
//
// Registro, login, refresh, logout y /me. Orquesta: aplica las reglas, delega la mecánica
// de sesiones en session.service, la política de bloqueo en login-lockout.policy y el hash
// de contraseñas en el puerto PasswordHasher.
//
// Lo que NO hay en este archivo: Sequelize, bcrypt y nombres de columna. Cambiar el ORM, el
// algoritmo de hash o el esquema de la tabla no toca estas reglas (SOLID: D).

const crypto = require('node:crypto');
const AppError = require('@plantilla/shared/utils/app-error.util');
const JwtUtil = require('@plantilla/shared/utils/jwt.util');
const HashUtil = require('@plantilla/shared/utils/hash.util');
const EncryptionUtil = require('@plantilla/shared/utils/encryption.util');
const EventBus = require('@plantilla/shared/events/event-bus');
const { logAudit } = require('@plantilla/shared/utils/logger.util');
const { EVENT_TYPES } = require('@plantilla/shared/constants/events');
const { ROLES } = require('@plantilla/shared/constants/rbac');
const config = require('#config/index');
const userRepository = require('#schemas/repositories/user.repository');
const roleRepository = require('#schemas/repositories/role.repository');
const sessionRepository = require('#schemas/repositories/user-session.repository');
const passwordHasher = require('#infra/password-hasher');
const { USER_STATUS, SESSION_STATUS, REVOKE_REASONS } = require('#constants/domain-enums');
const SessionService = require('./session.service');
const { LOGIN_DENIAL, evaluateLoginEligibility, nextStateAfterFailure } = require('../policies/login-lockout.policy');
const { AuthUserDTO, TokenPairDTO } = require('../dtos/auth.dto');

const ENTITY = { entityType: 'User' };
const INVALID_CREDENTIALS = 'Credenciales inválidas';

class AuthService {
  /**
   * @param {Object} [deps]
   * @param {Object} [deps.userRepository]    - existsByEmailHash, createWithCredentials,
   *                                            findByEmailHashWithPassword, findByIdWithRole,
   *                                            applyLoginFailure, registerSuccessfulLogin
   * @param {Object} [deps.roleRepository]    - findActiveByCode
   * @param {Object} [deps.sessionRepository] - findById, rotateRefreshHash, revoke
   * @param {Object} [deps.passwordHasher]    - puerto PasswordHasher
   * @param {Object} [deps.sessionService]    - create, issueTokens, revoke
   * @param {Object} [deps.eventBus]          - publishSafe
   */
  constructor(deps = {}) {
    this.users = deps.userRepository ?? userRepository;
    this.roles = deps.roleRepository ?? roleRepository;
    this.sessions = deps.sessionRepository ?? sessionRepository;
    this.passwordHasher = deps.passwordHasher ?? passwordHasher;
    this.sessionService = deps.sessionService ?? SessionService;
    this._eventBus = deps.eventBus ?? null;
  }

  /** @private */
  get events() {
    return this._eventBus ?? EventBus.get();
  }

  /**
   * Registro público (rol CLIENT). Los datos personales viajan en el evento
   * `iam.user.registered` y los persiste person-service.
   */
  async register({ email, password, firstName, lastName }) {
    const emailHash = HashUtil.hashForSearch(email);
    if (await this.users.existsByEmailHash(emailHash)) {
      throw AppError.conflict('Ya existe una cuenta con ese correo electrónico');
    }

    const role = await this.roles.findActiveByCode(ROLES.CLIENT);
    if (!role) {
      throw AppError.internal('Rol CLIENT no configurado (¿corriste los seeders?)');
    }

    const user = await this.users.createWithCredentials({
      emailEncrypted: EncryptionUtil.encrypt(email),
      emailHash,
      passwordHash: await this.passwordHasher.hash(password),
      roleId: role.role_id
    });

    await this.events.publishSafe(
      EVENT_TYPES.USER_REGISTERED,
      { userId: user.user_id, email, firstName, lastName, role: role.code },
      { actorId: user.user_id }
    );
    logAudit('USER_REGISTERED', user.user_id, { role: role.code }, { ...ENTITY, entityId: user.user_id });

    user.role = role;
    return AuthUserDTO(user);
  }

  async login({ email, password }, client) {
    const user = await this.users.findByEmailHashWithPassword(HashUtil.hashForSearch(email));

    if (!user) {
      // Mismo costo en tiempo que un email existente: no se puede enumerar usuarios.
      await this.passwordHasher.verifyDummy(password);
      logAudit('LOGIN_FAILED', null, { reason: 'UNKNOWN_EMAIL' }, { ...ENTITY, outcome: 'failure' });
      throw AppError.unauthorized(INVALID_CREDENTIALS);
    }

    this.#assertCanLogin(user);

    if (!(await this.passwordHasher.verify(password, user.password_hash))) {
      await this.#registerFailedAttempt(user);
      throw AppError.unauthorized(INVALID_CREDENTIALS);
    }

    await this.users.registerSuccessfulLogin(user.user_id);
    const { session, ...tokens } = await this.sessionService.create(user, client);

    await this.events.publishSafe(
      EVENT_TYPES.USER_LOGGED_IN,
      { userId: user.user_id, sessionId: session.session_id, ip: client?.ip ?? null },
      { actorId: user.user_id }
    );
    logAudit('USER_LOGGED_IN', user.user_id, { sessionId: session.session_id }, { ...ENTITY, entityId: user.user_id });

    return TokenPairDTO({ ...tokens, sessionId: session.session_id, user });
  }

  /**
   * Rotación de refresh con detección de reutilización:
   * si llega un refresh cuyo jti ya no es el vigente, alguien lo copió →
   * se revoca la sesión completa.
   */
  async refresh(refreshToken) {
    const { userId, sessionId, jti } = await JwtUtil.verifyRefreshToken(refreshToken);

    const session = await this.sessions.findById(sessionId);
    if (!session || session.user_id !== userId || session.status !== SESSION_STATUS.ACTIVE) {
      throw AppError.unauthorized('Sesión inválida o cerrada');
    }
    if (new Date(session.expires_at) < new Date()) {
      await this.sessions.revoke(sessionId, REVOKE_REASONS.EXPIRED);
      throw AppError.unauthorized('La sesión expiró. Inicia sesión nuevamente');
    }

    const user = await this.users.findByIdWithRole(userId);
    if (!user || user.status !== USER_STATUS.ACTIVE) {
      await this.sessionService.revoke(sessionId, userId, REVOKE_REASONS.USER_INACTIVE);
      throw AppError.unauthorized('La cuenta no está activa');
    }

    const newJti = crypto.randomUUID();
    const rotated = await this.sessions.rotateRefreshHash(sessionId, HashUtil.sha256(jti), HashUtil.sha256(newJti));
    if (!rotated) {
      await this.sessionService.revoke(sessionId, userId, REVOKE_REASONS.REFRESH_TOKEN_REUSE);
      logAudit(
        'REFRESH_TOKEN_REUSE_DETECTED',
        userId,
        { sessionId },
        { entityType: 'UserSession', entityId: sessionId, outcome: 'failure' }
      );
      throw AppError.unauthorized('Sesión revocada por seguridad. Inicia sesión nuevamente');
    }

    const tokens = await this.sessionService.issueTokens(user, session, newJti);
    logAudit('SESSION_REFRESHED', userId, { sessionId }, { entityType: 'UserSession', entityId: sessionId });
    return TokenPairDTO({ ...tokens, sessionId });
  }

  async logout({ userId, sessionId }) {
    await this.sessionService.revoke(sessionId, userId, REVOKE_REASONS.LOGOUT);
    logAudit('USER_LOGGED_OUT', userId, { sessionId }, { entityType: 'UserSession', entityId: sessionId });
  }

  async me({ userId }) {
    const user = await this.users.findByIdWithRole(userId);
    if (!user) {
      throw AppError.notFound('Usuario no encontrado');
    }
    return AuthUserDTO(user);
  }

  /**
   * Traduce el veredicto de la política a auditoría + error HTTP. La regla en sí es pura
   * y vive en login-lockout.policy.js.
   * @private
   */
  // eslint-disable-next-line class-methods-use-this
  #assertCanLogin(user) {
    const verdict = evaluateLoginEligibility(user, { activeStatus: USER_STATUS.ACTIVE });
    if (verdict.allowed) {
      return;
    }

    logAudit(
      'LOGIN_BLOCKED',
      user.user_id,
      { reason: verdict.reason },
      { ...ENTITY, entityId: user.user_id, outcome: 'failure' }
    );
    if (verdict.reason === LOGIN_DENIAL.TEMPORARY_LOCK) {
      throw AppError.tooManyRequests('Demasiados intentos fallidos. Intenta más tarde', null, verdict.retryAfterSeconds);
    }
    throw AppError.forbidden('La cuenta está bloqueada. Contacta a soporte');
  }

  /** @private */
  async #registerFailedAttempt(user) {
    const { attempts, lockedUntil } = nextStateAfterFailure(user, config.auth);
    await this.users.applyLoginFailure(user.user_id, { attempts, lockedUntil });
    logAudit(
      'LOGIN_FAILED',
      user.user_id,
      { reason: 'BAD_PASSWORD', attempts, locked: Boolean(lockedUntil) },
      { ...ENTITY, entityId: user.user_id, outcome: 'failure' }
    );
  }
}

module.exports = Object.assign(new AuthService(), { AuthService });
