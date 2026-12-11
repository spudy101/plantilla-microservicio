// services/iam-service/src/modules/auth/services/session.service.js
//
// Ciclo de vida de sesiones y emisión de tokens. Lo usan auth.service (login, refresh,
// logout) y admin-user.service (bloqueo → revocar sesiones).
//
// Recibe por constructor todo lo volátil: el repositorio, la lista de revocación y el bus
// de eventos (SOLID: D). Así se testea sin BD, sin Redis y sin broker.

const crypto = require('node:crypto');
const JwtUtil = require('@plantilla/shared/utils/jwt.util');
const HashUtil = require('@plantilla/shared/utils/hash.util');
const SessionRevocationUtil = require('@plantilla/shared/utils/session-revocation.util');
const EventBus = require('@plantilla/shared/events/event-bus');
const { EVENT_TYPES } = require('@plantilla/shared/constants/events');
const config = require('#config/index');
const sessionRepository = require('#schemas/repositories/user-session.repository');

const MS_PER_HOUR = 3600 * 1000;
const MS_PER_SECOND = 1000;
const USER_AGENT_MAX = 500;

class SessionService {
  /**
   * @param {Object} [deps]
   * @param {Object} [deps.sessionRepository] - open, revoke, revokeAllForUser
   * @param {Object} [deps.revocationList]    - revoke(sessionId)
   * @param {Object} [deps.eventBus]          - publishSafe(type, payload)
   */
  constructor(deps = {}) {
    this.sessions = deps.sessionRepository ?? sessionRepository;
    this.revocationList = deps.revocationList ?? SessionRevocationUtil;
    // El bus se resuelve al usarlo: lo inicializa BaseServer al arrancar, después de este require.
    this._eventBus = deps.eventBus ?? null;
  }

  /** @private */
  get events() {
    return this._eventBus ?? EventBus.get();
  }

  /**
   * Crea la sesión y emite el par de tokens.
   * @param {Object} user - fila del usuario con su rol
   * @param {{ ip?: string, userAgent?: string }} client
   */
  async create(user, client = {}) {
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
  async issueTokens(user, session, jti) {
    const remainingSeconds = Math.max(
      1,
      Math.floor((new Date(session.expires_at).getTime() - Date.now()) / MS_PER_SECOND)
    );
    const [accessToken, refreshToken] = await Promise.all([
      JwtUtil.signAccessToken({ userId: user.user_id, sessionId: session.session_id, role: user.role?.code }),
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
  async revoke(sessionId, userId, reason) {
    await this.sessions.revoke(sessionId, reason);
    await this.revocationList.revoke(sessionId);
    await this.events.publishSafe(EVENT_TYPES.SESSION_REVOKED, { sessionId, userId, reason });
  }

  /** @returns {Promise<number>} cantidad de sesiones revocadas */
  async revokeAllForUser(userId, reason) {
    const ids = await this.sessions.revokeAllForUser(userId, reason);
    await Promise.all(ids.map(id => this.revocationList.revoke(id)));
    await Promise.all(
      ids.map(sessionId => this.events.publishSafe(EVENT_TYPES.SESSION_REVOKED, { sessionId, userId, reason }))
    );
    return ids.length;
  }
}

module.exports = Object.assign(new SessionService(), { SessionService });
