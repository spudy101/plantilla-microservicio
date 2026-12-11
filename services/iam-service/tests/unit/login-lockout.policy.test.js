// La política de bloqueo es pura: se testea sin base de datos, sin app y sin mocks.
//
// Este archivo también documenta el bug que el refactor destapó: la regla vivía dentro del
// repositorio y leía `maxAttempts` de una configuración que expone `maxFailedAttempts`, así
// que `attempts >= undefined` era siempre falso y la cuenta NUNCA se bloqueaba.

const { LOGIN_DENIAL, evaluateLoginEligibility, nextStateAfterFailure } = require('#modules/auth/policies/login-lockout.policy');

const ACTIVE = 'ACTIVE';
const POLICY = { maxFailedAttempts: 3, lockMinutes: 15 };

describe('evaluateLoginEligibility', () => {
  it('deja pasar una cuenta activa sin bloqueo', () => {
    expect(evaluateLoginEligibility({ status: ACTIVE, locked_until: null }, { activeStatus: ACTIVE })).toEqual({
      allowed: true
    });
  });

  it('rechaza una cuenta que no está activa', () => {
    expect(evaluateLoginEligibility({ status: 'BLOCKED', locked_until: null }, { activeStatus: ACTIVE })).toEqual({
      allowed: false,
      reason: LOGIN_DENIAL.ACCOUNT_BLOCKED
    });
  });

  it('rechaza mientras el bloqueo temporal esté vigente, con los segundos que faltan', () => {
    const now = new Date('2026-01-01T10:00:00Z');
    const verdict = evaluateLoginEligibility(
      { status: ACTIVE, locked_until: new Date('2026-01-01T10:02:00Z') },
      { activeStatus: ACTIVE, now }
    );

    expect(verdict).toEqual({ allowed: false, reason: LOGIN_DENIAL.TEMPORARY_LOCK, retryAfterSeconds: 120 });
  });

  it('un bloqueo ya vencido no impide entrar', () => {
    const verdict = evaluateLoginEligibility(
      { status: ACTIVE, locked_until: new Date('2026-01-01T09:00:00Z') },
      { activeStatus: ACTIVE, now: new Date('2026-01-01T10:00:00Z') }
    );

    expect(verdict.allowed).toBe(true);
  });
});

describe('nextStateAfterFailure', () => {
  it('suma el intento y no bloquea antes del máximo', () => {
    expect(nextStateAfterFailure({ failed_login_attempts: 0, locked_until: null }, POLICY)).toEqual({
      attempts: 1,
      lockedUntil: null
    });
  });

  it('bloquea al llegar al máximo, por la ventana configurada', () => {
    const now = new Date('2026-01-01T10:00:00Z');

    const state = nextStateAfterFailure({ failed_login_attempts: 2, locked_until: null }, POLICY, now);

    expect(state.attempts).toBe(3);
    expect(state.lockedUntil).toEqual(new Date('2026-01-01T10:15:00Z'));
  });
});
