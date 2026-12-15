// Firma access tokens de prueba con la clave efímera del setup (simula a iam-service).
import crypto from 'node:crypto';
import JwtUtil from '@plantilla/shared/utils/jwt.util';
import { ROLES } from '@plantilla/shared/constants/rbac';

export const tokenFor = async (
  role: string = ROLES.CLIENT,
  userId: string = crypto.randomUUID()
): Promise<{ userId: string; token: string }> => ({
  userId,
  token: await JwtUtil.signAccessToken({ userId, sessionId: crypto.randomUUID(), role })
});
