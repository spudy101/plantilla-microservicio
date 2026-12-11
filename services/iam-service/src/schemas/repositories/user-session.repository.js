// services/iam-service/src/schemas/repositories/user-session.repository.js
//
// Sesiones: alta, rotación atómica del refresh, revocación y expiración. Las reglas de
// cuándo revocar viven en los services; acá está solo el cómo se escribe en la tabla.

const { Op } = require('sequelize');
const BaseRepository = require('@plantilla/shared/repositories/base.repository');
const { models } = require('#schemas');
const { SESSION_STATUS, REVOKE_REASONS } = require('#constants/domain-enums');

class UserSessionRepository extends BaseRepository {
  constructor() {
    super(models.UserSession);
  }

  findById(sessionId) {
    return this._findByPk(sessionId);
  }

  /**
   * @param {{ userId: string, refreshTokenHash: string, ip: string|null,
   *           userAgent: string|null, expiresAt: Date }} session
   */
  open({ userId, refreshTokenHash, ip, userAgent, expiresAt }) {
    return this._create({
      user_id: userId,
      refresh_token_hash: refreshTokenHash,
      ip_address: ip,
      user_agent: userAgent,
      expires_at: expiresAt
    });
  }

  /**
   * Rotación ATÓMICA del refresh: solo actualiza si el hash vigente es el esperado.
   * Si dos refresh llegan a la vez, solo uno gana; el otro ve 0 filas → reuse.
   * @returns {Promise<boolean>} true si rotó
   */
  async rotateRefreshHash(sessionId, currentHash, newHash) {
    const affected = await this._updateWhere(
      { refresh_token_hash: newHash, last_activity_at: new Date() },
      { session_id: sessionId, refresh_token_hash: currentHash, status: SESSION_STATUS.ACTIVE }
    );
    return affected === 1;
  }

  /** @returns {Promise<number>} 1 si la cerró, 0 si ya no estaba activa */
  revoke(sessionId, reason) {
    return this._updateWhere(
      { status: SESSION_STATUS.REVOKED, revoked_at: new Date(), revoked_reason: reason },
      { session_id: sessionId, status: SESSION_STATUS.ACTIVE }
    );
  }

  /** @returns {Promise<string[]>} ids de las sesiones revocadas */
  async revokeAllForUser(userId, reason) {
    const active = await this._findAll(
      { user_id: userId, status: SESSION_STATUS.ACTIVE },
      { attributes: ['session_id'] }
    );
    const ids = active.map(session => session.session_id);
    if (ids.length) {
      await this._updateWhere(
        { status: SESSION_STATUS.REVOKED, revoked_at: new Date(), revoked_reason: reason },
        { session_id: { [Op.in]: ids } }
      );
    }
    return ids;
  }

  /**
   * Marca como EXPIRED las sesiones vencidas por tope absoluto o por inactividad.
   * @returns {Promise<string[]>} ids expiradas
   */
  async expireStale(idleCutoff) {
    const now = new Date();
    const stale = await this._findAll(
      {
        status: SESSION_STATUS.ACTIVE,
        [Op.or]: [{ expires_at: { [Op.lt]: now } }, { last_activity_at: { [Op.lt]: idleCutoff } }]
      },
      { attributes: ['session_id'] }
    );
    const ids = stale.map(session => session.session_id);
    if (ids.length) {
      await this._updateWhere(
        { status: SESSION_STATUS.EXPIRED, revoked_at: now, revoked_reason: REVOKE_REASONS.EXPIRED },
        { session_id: { [Op.in]: ids } }
      );
    }
    return ids;
  }
}

module.exports = new UserSessionRepository();
