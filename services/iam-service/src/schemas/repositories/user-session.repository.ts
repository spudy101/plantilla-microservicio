// services/iam-service/src/schemas/repositories/user-session.repository.ts
//
// Sesiones: alta, rotación atómica del refresh, revocación y expiración. Las reglas de
// cuándo revocar viven en los services; acá está solo el cómo se escribe en la tabla.

import { Op } from 'sequelize';
import BaseRepository from '@plantilla/shared/repositories/base.repository';
import db from '#schemas';
import type defineUserSession from '#schemas/models/user-session.model';
import { SESSION_STATUS, REVOKE_REASONS, type RevokeReason } from '#constants/domain-enums';

class UserSessionRepository extends BaseRepository<defineUserSession.Instance> {
  constructor() {
    super(db.models.UserSession);
  }

  findById(sessionId: string): Promise<defineUserSession.Instance | null> {
    return this._findByPk(sessionId);
  }

  open({
    userId,
    refreshTokenHash,
    ip,
    userAgent,
    expiresAt
  }: UserSessionRepository.NewSession): Promise<defineUserSession.Instance> {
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
   * @returns true si rotó
   */
  async rotateRefreshHash(sessionId: string, currentHash: string, newHash: string): Promise<boolean> {
    const affected = await this._updateWhere(
      { refresh_token_hash: newHash, last_activity_at: new Date() },
      { session_id: sessionId, refresh_token_hash: currentHash, status: SESSION_STATUS.ACTIVE }
    );
    return affected === 1;
  }

  /** @returns 1 si la cerró, 0 si ya no estaba activa */
  revoke(sessionId: string, reason: RevokeReason): Promise<number> {
    return this._updateWhere(
      { status: SESSION_STATUS.REVOKED, revoked_at: new Date(), revoked_reason: reason },
      { session_id: sessionId, status: SESSION_STATUS.ACTIVE }
    );
  }

  /** @returns ids de las sesiones revocadas */
  async revokeAllForUser(userId: string, reason: RevokeReason): Promise<string[]> {
    const active = await this._findAll({ user_id: userId, status: SESSION_STATUS.ACTIVE }, { attributes: ['session_id'] });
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
   * @returns ids expiradas
   */
  async expireStale(idleCutoff: Date): Promise<string[]> {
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

// eslint-disable-next-line @typescript-eslint/no-namespace
namespace UserSessionRepository {
  export interface NewSession {
    userId: string;
    refreshTokenHash: string;
    ip: string | null;
    userAgent: string | null;
    expiresAt: Date;
  }
}

const userSessionRepository = new UserSessionRepository();

export = userSessionRepository;
