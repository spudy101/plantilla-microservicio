// services/iam-service/src/modules/auth/services/auth.service.ts
//
// Registro, login, refresh, logout y /me. Orquesta: aplica las reglas, delega la mecánica
// de sesiones en session.service, la política de bloqueo en login-lockout.policy y el hash
// de contraseñas en el puerto PasswordHasher.
//
// Lo que NO hay en este archivo: Sequelize, bcrypt y nombres de columna. Cambiar el ORM, el
// algoritmo de hash o el esquema de la tabla no toca estas reglas (SOLID: D).

import crypto from 'node:crypto';
import AppError from '@plantilla/shared/utils/app-error.util';
import JwtUtil from '@plantilla/shared/utils/jwt.util';
import HashUtil from '@plantilla/shared/utils/hash.util';
import EncryptionUtil from '@plantilla/shared/utils/encryption.util';
import * as EventBus from '@plantilla/shared/events/event-bus';
import { logAudit } from '@plantilla/shared/utils/logger.util';
import { EVENT_TYPES } from '@plantilla/shared/constants/events';
import { ROLES } from '@plantilla/shared/constants/rbac';
import config from '#config/index';
import userRepository from '#schemas/repositories/user.repository';
import roleRepository from '#schemas/repositories/role.repository';
import sessionRepository from '#schemas/repositories/user-session.repository';
import passwordHasher from '#infra/password-hasher';
import { USER_STATUS, SESSION_STATUS, REVOKE_REASONS } from '#constants/domain-enums';
import SessionService from './session.service';
import { LOGIN_DENIAL, evaluateLoginEligibility, nextStateAfterFailure } from '../policies/login-lockout.policy';
import { AuthUserDTO, TokenPairDTO, type AuthUser, type TokenPair } from '../dtos/auth.dto';
import type defineUser from '#schemas/models/user.model';

const ENTITY = { entityType: 'User' };
const INVALID_CREDENTIALS = 'Credenciales inválidas';

class AuthService {
  private readonly users: AuthService.UserRepositoryPort;
  private readonly roles: AuthService.RoleRepositoryPort;
  private readonly sessions: AuthService.SessionRepositoryPort;
  private readonly passwordHasher: AuthService.PasswordHasherPort;
  private readonly sessionService: AuthService.SessionServicePort;
  private readonly _eventBus: AuthService.EventBusPort | null;

  constructor(deps: AuthService.Deps = {}) {
    this.users = deps.userRepository ?? userRepository;
    this.roles = deps.roleRepository ?? roleRepository;
    this.sessions = deps.sessionRepository ?? sessionRepository;
    this.passwordHasher = deps.passwordHasher ?? passwordHasher;
    this.sessionService = deps.sessionService ?? SessionService;
    this._eventBus = deps.eventBus ?? null;
  }

  private get events(): AuthService.EventBusPort {
    return this._eventBus ?? EventBus.get();
  }

  /**
   * Registro público (rol CLIENT). Los datos personales viajan en el evento
   * `iam.user.registered` y los persiste person-service.
   */
  async register({ email, password, firstName, lastName }: AuthService.RegisterInput): Promise<AuthUser> {
    const emailHash = HashUtil.hashForSearch(email);
    if (emailHash === null) {
      throw AppError.badRequest('El correo electrónico es requerido');
    }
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

    user.role = { role_id: role.role_id, code: role.code, name: role.name };
    return AuthUserDTO(user);
  }

  async login({ email, password }: AuthService.LoginInput, client?: AuthService.Client): Promise<TokenPair> {
    const emailHash = HashUtil.hashForSearch(email);
    const user = emailHash === null ? null : await this.users.findByEmailHashWithPassword(emailHash);

    if (!user) {
      // Mismo costo en tiempo que un email existente: no se puede enumerar usuarios.
      await this.passwordHasher.verifyDummy(password);
      logAudit('LOGIN_FAILED', null, { reason: 'UNKNOWN_EMAIL' }, { ...ENTITY, outcome: 'failure' });
      throw AppError.unauthorized(INVALID_CREDENTIALS);
    }

    AuthService.#assertCanLogin(user);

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
  async refresh(refreshToken: string): Promise<TokenPair> {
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

  async logout({ userId, sessionId }: { userId: string; sessionId: string }): Promise<void> {
    await this.sessionService.revoke(sessionId, userId, REVOKE_REASONS.LOGOUT);
    logAudit('USER_LOGGED_OUT', userId, { sessionId }, { entityType: 'UserSession', entityId: sessionId });
  }

  async me({ userId }: { userId: string }): Promise<AuthUser> {
    const user = await this.users.findByIdWithRole(userId);
    if (!user) {
      throw AppError.notFound('Usuario no encontrado');
    }
    return AuthUserDTO(user);
  }

  /**
   * Traduce el veredicto de la política a auditoría + error HTTP. La regla en sí es pura
   * y vive en login-lockout.policy.ts.
   */
  static #assertCanLogin(user: defineUser.Attributes): void {
    const verdict = evaluateLoginEligibility(user, { activeStatus: USER_STATUS.ACTIVE });
    if (verdict.allowed) {
      return;
    }

    logAudit('LOGIN_BLOCKED', user.user_id, { reason: verdict.reason }, { ...ENTITY, entityId: user.user_id, outcome: 'failure' });
    if (verdict.reason === LOGIN_DENIAL.TEMPORARY_LOCK) {
      throw AppError.tooManyRequests('Demasiados intentos fallidos. Intenta más tarde', null, verdict.retryAfterSeconds ?? null);
    }
    throw AppError.forbidden('La cuenta está bloqueada. Contacta a soporte');
  }

  async #registerFailedAttempt(user: defineUser.Attributes): Promise<void> {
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

// eslint-disable-next-line @typescript-eslint/no-namespace
namespace AuthService {
  /** Contratos mínimos: solo los métodos que este service usa de cada colaborador (SOLID: I). */
  export type UserRepositoryPort = Pick<
    typeof userRepository,
    | 'existsByEmailHash'
    | 'createWithCredentials'
    | 'findByEmailHashWithPassword'
    | 'findByIdWithRole'
    | 'applyLoginFailure'
    | 'registerSuccessfulLogin'
  >;
  export type RoleRepositoryPort = Pick<typeof roleRepository, 'findActiveByCode'>;
  export type SessionRepositoryPort = Pick<typeof sessionRepository, 'findById' | 'rotateRefreshHash' | 'revoke'>;
  export type PasswordHasherPort = Pick<typeof passwordHasher, 'hash' | 'verify' | 'verifyDummy'>;
  export type SessionServicePort = Pick<typeof SessionService, 'create' | 'issueTokens' | 'revoke'>;
  export type EventBusPort = Pick<ReturnType<typeof EventBus.get>, 'publishSafe'>;

  export interface Deps {
    userRepository?: UserRepositoryPort;
    roleRepository?: RoleRepositoryPort;
    sessionRepository?: SessionRepositoryPort;
    passwordHasher?: PasswordHasherPort;
    sessionService?: SessionServicePort;
    eventBus?: EventBusPort;
  }

  export interface RegisterInput {
    email: string;
    password: string;
    firstName?: string;
    lastName?: string;
  }

  export interface LoginInput {
    email: string;
    password: string;
  }

  export interface Client {
    ip?: string | null;
    userAgent?: string | null;
  }
}

const authService = Object.assign(new AuthService(), { AuthService });

export = authService;
