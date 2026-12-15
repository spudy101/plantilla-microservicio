// packages/shared/src/utils/jwt.util.ts
//
// JWT RS256 propios. Asimétrico a propósito:
//   - iam-service es el ÚNICO que tiene JWT_PRIVATE_KEY y emite tokens.
//   - api-gateway y el resto de servicios solo tienen JWT_PUBLIC_KEY y verifican.
// Así un servicio comprometido no puede fabricar tokens.
//
// Claves (PEM, saltos de línea como \n literal en .env):
//   pnpm keys:generate   (o)
//   openssl genpkey -algorithm RSA -out private.pem -pkeyopt rsa_keygen_bits:2048
//   openssl rsa -pubout -in private.pem -out public.pem

import { createPrivateKey, createPublicKey, type KeyObject } from 'node:crypto';
import { SignJWT, jwtVerify, errors as joseErrors, type JWTPayload } from 'jose';
import AppError from './app-error.util';
import env from '../config/env';
import { ERROR_CODES, ERROR_MESSAGES } from '../constants/http';

const { jwt: jwtConfig } = env;

const ALGORITHM = 'RS256';
const REFRESH_TOKEN_TYPE = 'refresh';
const ACCESS_TOKEN_TYPE = 'access';

let privateKey: KeyObject | null = null;
let publicKey: KeyObject | null = null;

const getPrivateKey = (): KeyObject => {
  if (!privateKey) {
    if (!jwtConfig.privateKey) {
      throw new Error('JWT_PRIVATE_KEY no configurada (solo iam-service debe emitir tokens)');
    }
    privateKey = createPrivateKey(jwtConfig.privateKey);
  }
  return privateKey;
};

const getPublicKey = (): KeyObject => {
  if (!publicKey) {
    if (!jwtConfig.publicKey) {
      throw new Error('JWT_PUBLIC_KEY no configurada');
    }
    publicKey = createPublicKey(jwtConfig.publicKey);
  }
  return publicKey;
};

const nowSeconds = (): number => Math.floor(Date.now() / 1000);

/** Un claim que debe venir como string: si no está, el token no es uno nuestro → 401. */
const requireStringClaim = (payload: JWTPayload, claim: string): string => {
  const value = payload[claim];
  if (typeof value !== 'string' || value === '') {
    throw AppError.unauthorized(ERROR_MESSAGES.TOKEN_INVALID, null, ERROR_CODES.TOKEN_INVALID);
  }
  return value;
};

class JwtUtil {
  /**
   * Access token con los claims mínimos que necesitan los demás servicios para
   * autorizar sin llamar a iam: userId, sessionId, role.
   * NO incluir PII (email, documento): el token viaja por todos los servicios.
   */
  static signAccessToken({ userId, sessionId, role }: JwtUtil.AccessClaims): Promise<string> {
    const iat = nowSeconds();
    return new SignJWT({ sid: sessionId, role, typ: ACCESS_TOKEN_TYPE })
      .setProtectedHeader({ alg: ALGORITHM })
      .setSubject(userId)
      .setIssuer(jwtConfig.issuer)
      .setAudience(jwtConfig.audience)
      .setIssuedAt(iat)
      .setExpirationTime(iat + jwtConfig.accessTokenTtl)
      .sign(getPrivateKey());
  }

  /**
   * Refresh token con jti para rotación. El jti vigente se guarda (hasheado) en la sesión.
   */
  static signRefreshToken({ userId, sessionId, jti, ttlSeconds }: JwtUtil.RefreshParams): Promise<string> {
    const iat = nowSeconds();
    return new SignJWT({ sid: sessionId, typ: REFRESH_TOKEN_TYPE })
      .setProtectedHeader({ alg: ALGORITHM })
      .setSubject(userId)
      .setJti(jti)
      .setIssuer(jwtConfig.issuer)
      .setAudience(jwtConfig.audience)
      .setIssuedAt(iat)
      .setExpirationTime(iat + ttlSeconds)
      .sign(getPrivateKey());
  }

  /** @throws AppError 401 */
  static async verifyAccessToken(token: string): Promise<JwtUtil.VerifiedAccess> {
    const payload = await JwtUtil.#verify(token, ACCESS_TOKEN_TYPE);
    return {
      userId: requireStringClaim(payload, 'sub'),
      sessionId: requireStringClaim(payload, 'sid'),
      role: requireStringClaim(payload, 'role'),
      exp: payload.exp ?? 0
    };
  }

  /** @throws AppError 401 */
  static async verifyRefreshToken(token: string): Promise<JwtUtil.VerifiedRefresh> {
    const payload = await JwtUtil.#verify(token, REFRESH_TOKEN_TYPE);
    return {
      userId: requireStringClaim(payload, 'sub'),
      sessionId: requireStringClaim(payload, 'sid'),
      jti: requireStringClaim(payload, 'jti'),
      exp: payload.exp ?? 0
    };
  }

  static async #verify(token: string, expectedType: string): Promise<JWTPayload> {
    try {
      const { payload } = await jwtVerify(token, getPublicKey(), {
        algorithms: [ALGORITHM],
        issuer: jwtConfig.issuer,
        audience: jwtConfig.audience
      });
      if (payload.typ !== expectedType) {
        throw AppError.unauthorized(ERROR_MESSAGES.TOKEN_INVALID, null, ERROR_CODES.TOKEN_INVALID);
      }
      return payload;
    } catch (error: unknown) {
      if (error instanceof AppError) {
        throw error;
      }
      if (error instanceof joseErrors.JWTExpired) {
        throw AppError.unauthorized(ERROR_MESSAGES.TOKEN_EXPIRED, null, ERROR_CODES.TOKEN_EXPIRED);
      }
      throw AppError.unauthorized(ERROR_MESSAGES.TOKEN_INVALID, null, ERROR_CODES.TOKEN_INVALID);
    }
  }
}

// eslint-disable-next-line @typescript-eslint/no-namespace
namespace JwtUtil {
  export interface AccessClaims {
    userId: string;
    sessionId: string;
    role: string;
  }

  export interface RefreshParams {
    userId: string;
    sessionId: string;
    jti: string;
    ttlSeconds: number;
  }

  export interface VerifiedAccess {
    userId: string;
    sessionId: string;
    role: string;
    exp: number;
  }

  export interface VerifiedRefresh {
    userId: string;
    sessionId: string;
    jti: string;
    exp: number;
  }
}

export = JwtUtil;
