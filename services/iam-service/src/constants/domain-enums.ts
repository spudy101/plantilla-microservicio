// services/iam-service/src/constants/domain-enums.ts
//
// Única puerta a los valores de dominio del servicio. Los models de Sequelize los importan
// desde acá: así la lógica de negocio puede leer `USER_STATUS.BLOCKED` sin cargar el ORM
// (SOLID: D). Los roles son transversales y viven en @plantilla/shared/constants/rbac.

export const USER_STATUS = Object.freeze({ ACTIVE: 'ACTIVE', BLOCKED: 'BLOCKED' } as const);
export const SESSION_STATUS = Object.freeze({ ACTIVE: 'ACTIVE', REVOKED: 'REVOKED', EXPIRED: 'EXPIRED' } as const);

/** Motivos de cierre de sesión (quedan en user_sessions.revoked_reason y en auditoría). */
export const REVOKE_REASONS = Object.freeze({
  LOGOUT: 'LOGOUT',
  EXPIRED: 'EXPIRED',
  USER_BLOCKED: 'USER_BLOCKED',
  USER_INACTIVE: 'USER_INACTIVE',
  REFRESH_TOKEN_REUSE: 'REFRESH_TOKEN_REUSE'
} as const);

export type UserStatus = (typeof USER_STATUS)[keyof typeof USER_STATUS];
export type SessionStatus = (typeof SESSION_STATUS)[keyof typeof SESSION_STATUS];
export type RevokeReason = (typeof REVOKE_REASONS)[keyof typeof REVOKE_REASONS];
