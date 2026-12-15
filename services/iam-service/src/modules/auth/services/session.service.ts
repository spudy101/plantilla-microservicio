// services/iam-service/src/modules/auth/services/session.service.ts
//
// Ciclo de vida de sesiones y emisión de tokens. Lo usan auth.service (login, refresh,
// logout) y admin-user.service (bloqueo → revocar sesiones).
//
// Recibe por constructor todo lo volátil: el repositorio, la lista de revocación y el bus
// de eventos (SOLID: D). Así se testea sin BD, sin Redis y sin broker.

import crypto from 'node:crypto';
import JwtUtil from '@plantilla/shared/utils/jwt.util';
import HashUtil from '@plantilla/shared/utils/hash.util';
import SessionRevocationUtil from '@plantilla/shared/utils/session-revocation.util';
import * as EventBus from '@plantilla/shared/events/event-bus';
import { EVENT_TYPES } from '@plantilla/shared/constants/events';
import config from '#config/index';
import sessionRepository from '#schemas/repositories/user-session.repository';
import type defineUser from '#schemas/models/user.model';
import type defineUserSession from '#schemas/models/user-session.model';
import type { RevokeReason } from '#constants/domain-enums';

const MS_PER_HOUR = 3600 * 1000;
const MS_PER_SECOND = 1000;
const USER_AGENT_MAX = 500;

class SessionService {
  private readonly sessions: SessionService.SessionRepositoryPort;
  private readonly revocationList: SessionService.RevocationListPort;
  private readonly _eventBus: SessionService.EventBusPort | null;

  constructor(deps: SessionService.Deps = {}) {
    this.sessions = deps.sessionRepository ?? sessionRepository;
    this.revocationList = deps.revocationList ?? SessionRevocationUtil;
    // El bus se resuelve al usarlo: lo inicializa BaseServer al arrancar, después de este import.
    this._eventBus = deps.eventBus ?? null;
  }

  private get events(): SessionService.EventBusPort {
    return this._eventBus ?? EventBus.get();
  }

  /** Crea la sesión y emite el par de tokens. */
  async create(user: SessionService.SessionUser, client: SessionService.Client = {}): Promise<SessionService.CreateResult> {
    const jti = crypto.randomUUID();
    const session = await this.sessions.open({
      userId: user.user_id,
      refreshTokenHash: HashUtil.sha256(jti),
      ip: client.ip ?? null,
      userAgent: client.userAgent?.slice(0, USER_AGENT_MAX) ?? null,
      expiresAt: new Date(Date.now() + config.auth.sessionMaxHours * MS_PER_HOUR)
    });

    const tokens = await this.issueTokens(user, session, jti);
    return { session, ...tokens };
  }

  /** Firma access + refresh. El refresh nunca vive más allá del tope absoluto de la sesión. */
  // eslint-disable-next-line class-methods-use-this
  async issueTokens(
    user: SessionService.SessionUser,
    session: SessionService.SessionRow,
    jti: string
  ): Promise<SessionService.Tokens> {
    const remainingSeconds = Math.max(1, Math.floor((new Date(session.expires_at).getTime() - Date.now()) / MS_PER_SECOND));
    const [accessToken, refreshToken] = await Promise.all([
      JwtUtil.signAccessToken({ userId: user.user_id, sessionId: session.session_id, role: user.role?.code ?? '' }),
      JwtUtil.signRefreshToken({
        userId: user.user_id,
        sessionId: session.session_id,
        jti,
        ttlSeconds: remainingSeconds
      })
    ]);
    return { accessToken, refreshToken, accessTokenTtl: config.jwt.accessTokenTtl };
  }

  /**
   * Revoca una sesión en BD + la marca en la lista compartida (gateway y servicios
   * rechazan su access token de inmediato) + avisa por evento.
   */
  async revoke(sessionId: string, userId: string, reason: RevokeReason): Promise<void> {
    await this.sessions.revoke(sessionId, reason);
    await this.revocationList.revoke(sessionId);
    await this.events.publishSafe(EVENT_TYPES.SESSION_REVOKED, { sessionId, userId, reason });
  }

  /** @returns cantidad de sesiones revocadas */
  async revokeAllForUser(userId: string, reason: RevokeReason): Promise<number> {
    const ids = await this.sessions.revokeAllForUser(userId, reason);
    await Promise.all(ids.map(id => this.revocationList.revoke(id)));
    await Promise.all(ids.map(sessionId => this.events.publishSafe(EVENT_TYPES.SESSION_REVOKED, { sessionId, userId, reason })));
    return ids.length;
  }
}

// eslint-disable-next-line @typescript-eslint/no-namespace
namespace SessionService {
  /** Contratos mínimos: solo lo que este service usa de cada colaborador (SOLID: I). */
  export type SessionRepositoryPort = Pick<typeof sessionRepository, 'open' | 'revoke' | 'revokeAllForUser'>;
  export type RevocationListPort = Pick<typeof SessionRevocationUtil, 'revoke'>;
  export type EventBusPort = Pick<ReturnType<typeof EventBus.get>, 'publishSafe'>;

  export interface Deps {
    sessionRepository?: SessionRepositoryPort;
    revocationList?: RevocationListPort;
    eventBus?: EventBusPort;
  }

  /** Lo que necesita del usuario: su id y el código de su rol (para el claim del token). */
  export type SessionUser = Pick<defineUser.Attributes, 'user_id' | 'role'>;
  /** Lo que necesita de la sesión: su id y hasta cuándo vive. */
  export type SessionRow = Pick<defineUserSession.Attributes, 'session_id' | 'expires_at'>;

  export interface Client {
    ip?: string | null;
    userAgent?: string | null;
  }

  export interface Tokens {
    accessToken: string;
    refreshToken: string;
    accessTokenTtl: number;
  }

  export type CreateResult = Tokens & { session: defineUserSession.Instance };
}

const sessionService = Object.assign(new SessionService(), { SessionService });

export = sessionService;
