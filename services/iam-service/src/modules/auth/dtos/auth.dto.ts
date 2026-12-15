// services/iam-service/src/modules/auth/dtos/auth.dto.ts
//
// Los DTOs transforman instancias Sequelize a camelCase y deciden qué PII sale.
// Nunca hacer spread de una instancia: cada campo se declara explícitamente.

import EncryptionUtil from '@plantilla/shared/utils/encryption.util';
import type defineUser from '#schemas/models/user.model';

export interface AuthUser {
  userId: string;
  email: string | null;
  role: { code: string; name: string } | null;
  status: string;
  lastLoginAt: Date | null;
  createdAt: Date | null;
}

/** Datos del propio usuario (/me): email completo. */
export const AuthUserDTO = (user: defineUser.Attributes): AuthUser => ({
  userId: user.user_id,
  email: EncryptionUtil.safeDecrypt(user.email_encrypted),
  role: user.role ? { code: user.role.code, name: user.role.name } : null,
  status: user.status,
  lastLoginAt: user.last_login_at ?? null,
  // Con `underscored: true` el atributo es createdAt (la columna es created_at).
  createdAt: user.createdAt ?? null
});

export interface TokenPair {
  tokenType: 'Bearer';
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  sessionId: string;
  user?: AuthUser;
}

/** Respuesta de login / refresh. */
export const TokenPairDTO = ({
  accessToken,
  refreshToken,
  accessTokenTtl,
  sessionId,
  user
}: {
  accessToken: string;
  refreshToken: string;
  accessTokenTtl: number;
  sessionId: string;
  user?: defineUser.Attributes;
}): TokenPair => ({
  tokenType: 'Bearer',
  accessToken,
  refreshToken,
  expiresIn: accessTokenTtl,
  sessionId,
  ...(user && { user: AuthUserDTO(user) })
});
