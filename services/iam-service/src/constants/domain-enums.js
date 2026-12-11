// services/iam-service/src/constants/domain-enums.js
//
// Única puerta a los valores de dominio del servicio. Los models de Sequelize los importan
// desde acá: así la lógica de negocio puede leer `USER_STATUS.BLOCKED` sin cargar el ORM
// (SOLID: D). Los roles son transversales y viven en @plantilla/shared/constants/rbac.

const USER_STATUS = Object.freeze({ ACTIVE: 'ACTIVE', BLOCKED: 'BLOCKED' });
const SESSION_STATUS = Object.freeze({ ACTIVE: 'ACTIVE', REVOKED: 'REVOKED', EXPIRED: 'EXPIRED' });

/** Motivos de cierre de sesión (quedan en user_sessions.revoked_reason y en auditoría). */
const REVOKE_REASONS = Object.freeze({
  LOGOUT: 'LOGOUT',
  EXPIRED: 'EXPIRED',
  USER_BLOCKED: 'USER_BLOCKED',
  USER_INACTIVE: 'USER_INACTIVE',
  REFRESH_TOKEN_REUSE: 'REFRESH_TOKEN_REUSE'
});

module.exports = { USER_STATUS, SESSION_STATUS, REVOKE_REASONS };
