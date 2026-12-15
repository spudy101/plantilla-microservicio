// services/iam-service/src/modules/auth/policies/login-lockout.policy.ts
//
// La política de bloqueo por intentos fallidos: FUNCIONES PURAS, sin base de datos, sin
// reloj global inyectado a mano y sin auditoría. Decide, no actúa (SOLID: S).
//
// Antes esta regla estaba repartida entre auth.service (el `if` de cuenta bloqueada) y
// user.repository (el cálculo de `locked_until`, o sea, una regla de negocio dentro del
// repositorio). Junta y pura: se lee de una vez y se testea sin montar nada.

const MS_PER_MINUTE = 60000;
const MS_PER_SECOND = 1000;

/** Por qué no puede entrar. El service traduce esto a auditoría y a un AppError. */
export const LOGIN_DENIAL = Object.freeze({ ACCOUNT_BLOCKED: 'ACCOUNT_BLOCKED', TEMPORARY_LOCK: 'TEMPORARY_LOCK' } as const);

export type LoginDenial = (typeof LOGIN_DENIAL)[keyof typeof LOGIN_DENIAL];

/** Lo MÍNIMO que la política necesita de un usuario: no recibe la fila entera. */
export interface LoginCandidate {
  status: string;
  locked_until: Date | string | null;
}

export interface LoginVerdict {
  allowed: boolean;
  reason?: LoginDenial;
  retryAfterSeconds?: number;
}

/** ¿Puede intentar iniciar sesión esta cuenta? */
export const evaluateLoginEligibility = (
  user: LoginCandidate,
  { activeStatus, now = new Date() }: { activeStatus: string; now?: Date }
): LoginVerdict => {
  if (user.status !== activeStatus) {
    return { allowed: false, reason: LOGIN_DENIAL.ACCOUNT_BLOCKED };
  }
  if (user.locked_until && new Date(user.locked_until) > now) {
    const retryAfterSeconds = Math.ceil((new Date(user.locked_until).getTime() - now.getTime()) / MS_PER_SECOND);
    return { allowed: false, reason: LOGIN_DENIAL.TEMPORARY_LOCK, retryAfterSeconds };
  }
  return { allowed: true };
};

/** Lo mínimo que necesita para calcular el estado siguiente. */
export interface FailureCandidate {
  failed_login_attempts?: number;
  locked_until?: Date | null;
}

export interface LockoutPolicy {
  maxFailedAttempts: number;
  lockMinutes: number;
}

/**
 * Estado de la cuenta después de una contraseña incorrecta: suma el intento y, si llegó al
 * máximo, calcula hasta cuándo queda bloqueada.
 */
export const nextStateAfterFailure = (
  user: FailureCandidate,
  { maxFailedAttempts, lockMinutes }: LockoutPolicy,
  now: Date = new Date()
): { attempts: number; lockedUntil: Date | null } => {
  const attempts = (user.failed_login_attempts ?? 0) + 1;
  const reachedLimit = attempts >= maxFailedAttempts;
  return {
    attempts,
    lockedUntil: reachedLimit ? new Date(now.getTime() + lockMinutes * MS_PER_MINUTE) : (user.locked_until ?? null)
  };
};
