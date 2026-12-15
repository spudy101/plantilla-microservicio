// Las reglas del login, probadas sin base de datos, sin bcrypt y sin bus de eventos.
//
// Todo lo volátil entra por el constructor (SOLID: D): repositorios, el puerto de hash de
// contraseñas, el service de sesiones y el bus. Cambiar Sequelize por Prisma, o bcrypt por
// argon2, no cambia una línea de este archivo.

import authService from '#modules/auth/services/auth.service';

const { AuthService } = authService;

/** Los dobles son parciales a propósito: cada caso implementa solo lo que usa. */
type Deps = ConstructorParameters<typeof AuthService>[0];

const A_USER = {
  user_id: 'user-1',
  password_hash: 'hash-guardado',
  status: 'ACTIVE',
  locked_until: null,
  failed_login_attempts: 0,
  role: { code: 'CLIENT', name: 'Cliente' }
};

const build = (overrides: Record<string, unknown> = {}) => {
  const deps = {
    userRepository: {
      findByEmailHashWithPassword: jest.fn().mockResolvedValue(A_USER),
      registerSuccessfulLogin: jest.fn().mockResolvedValue(1),
      applyLoginFailure: jest.fn().mockResolvedValue(1),
      existsByEmailHash: jest.fn().mockResolvedValue(false),
      createWithCredentials: jest.fn().mockResolvedValue({ user_id: 'user-nuevo' }),
      findByIdWithRole: jest.fn().mockResolvedValue(A_USER)
    },
    roleRepository: { findActiveByCode: jest.fn().mockResolvedValue({ role_id: 'rol-1', code: 'CLIENT' }) },
    sessionRepository: { findById: jest.fn(), rotateRefreshHash: jest.fn(), revoke: jest.fn() },
    passwordHasher: {
      hash: jest.fn().mockResolvedValue('hash-nuevo'),
      verify: jest.fn().mockResolvedValue(true),
      verifyDummy: jest.fn().mockResolvedValue(undefined)
    },
    sessionService: {
      create: jest.fn().mockResolvedValue({
        session: { session_id: 'sesion-1' },
        accessToken: 'at',
        refreshToken: 'rt',
        accessTokenTtl: 900
      }),
      revoke: jest.fn(),
      issueTokens: jest.fn()
    },
    eventBus: { publishSafe: jest.fn().mockResolvedValue(null) },
    ...overrides
  };
  return { service: new AuthService(deps as unknown as Deps), deps };
};

describe('AuthService.login', () => {
  it('con credenciales correctas emite tokens, limpia los fallos y publica el evento', async () => {
    const { service, deps } = build();

    const result = await service.login({ email: 'ana@example.com', password: 'secreta' }, { ip: '1.2.3.4' });

    expect(result).toMatchObject({ tokenType: 'Bearer', accessToken: 'at', sessionId: 'sesion-1' });
    expect(deps.userRepository.registerSuccessfulLogin).toHaveBeenCalledWith('user-1');
    expect(deps.eventBus.publishSafe).toHaveBeenCalledWith(
      'iam.user.logged-in',
      expect.objectContaining({ userId: 'user-1', sessionId: 'sesion-1' }),
      expect.anything()
    );
  });

  it('email inexistente: 401 y gasta el mismo tiempo (hash descartable)', async () => {
    const { service, deps } = build({
      userRepository: {
        findByEmailHashWithPassword: jest.fn().mockResolvedValue(null),
        applyLoginFailure: jest.fn()
      }
    });

    await expect(service.login({ email: 'nadie@example.com', password: 'x' })).rejects.toMatchObject({
      statusCode: 401
    });
    expect(deps.passwordHasher.verifyDummy).toHaveBeenCalledWith('x');
  });

  it('contraseña incorrecta: 401 y suma el intento fallido', async () => {
    const { service, deps } = build({
      passwordHasher: {
        verify: jest.fn().mockResolvedValue(false),
        verifyDummy: jest.fn(),
        hash: jest.fn()
      }
    });

    await expect(service.login({ email: 'ana@example.com', password: 'mala' })).rejects.toMatchObject({
      statusCode: 401
    });
    expect(deps.userRepository.applyLoginFailure).toHaveBeenCalledWith('user-1', {
      attempts: 1,
      lockedUntil: null
    });
    expect(deps.sessionService.create).not.toHaveBeenCalled();
  });

  it('al llegar al máximo de intentos persiste el bloqueo temporal', async () => {
    const { service, deps } = build({
      userRepository: {
        findByEmailHashWithPassword: jest.fn().mockResolvedValue({ ...A_USER, failed_login_attempts: 4 }),
        applyLoginFailure: jest.fn().mockResolvedValue(1)
      },
      passwordHasher: { verify: jest.fn().mockResolvedValue(false), verifyDummy: jest.fn(), hash: jest.fn() }
    });

    await expect(service.login({ email: 'ana@example.com', password: 'mala' })).rejects.toMatchObject({
      statusCode: 401
    });

    const [, state] = deps.userRepository.applyLoginFailure.mock.calls[0] as [string, { attempts: number; lockedUntil: Date | null }];
    expect(state.attempts).toBe(5);
    expect(state.lockedUntil).toBeInstanceOf(Date);
  });

  it('cuenta bloqueada por el admin: 403 sin verificar la contraseña', async () => {
    const { service, deps } = build({
      userRepository: {
        findByEmailHashWithPassword: jest.fn().mockResolvedValue({ ...A_USER, status: 'BLOCKED' })
      }
    });

    await expect(service.login({ email: 'ana@example.com', password: 'secreta' })).rejects.toMatchObject({
      statusCode: 403
    });
    expect(deps.passwordHasher.verify).not.toHaveBeenCalled();
  });

  it('bloqueo temporal vigente: 429 con retryAfter', async () => {
    const lockedUntil = new Date(Date.now() + 60000);
    const { service } = build({
      userRepository: {
        findByEmailHashWithPassword: jest.fn().mockResolvedValue({ ...A_USER, locked_until: lockedUntil })
      }
    });

    await expect(service.login({ email: 'ana@example.com', password: 'secreta' })).rejects.toMatchObject({
      statusCode: 429,
      retryAfter: expect.any(Number)
    });
  });
});

describe('AuthService.register', () => {
  it('email ya registrado: 409 sin crear nada', async () => {
    const { service, deps } = build({
      userRepository: {
        existsByEmailHash: jest.fn().mockResolvedValue(true),
        createWithCredentials: jest.fn()
      }
    });

    await expect(service.register({ email: 'ana@example.com', password: 'Secreta123!' })).rejects.toMatchObject({
      statusCode: 409
    });
    expect(deps.userRepository.createWithCredentials).not.toHaveBeenCalled();
  });

  it('guarda el hash de la contraseña, nunca la contraseña', async () => {
    const { service, deps } = build();

    await service.register({ email: 'ana@example.com', password: 'Secreta123!', firstName: 'Ana', lastName: 'P' });

    expect(deps.passwordHasher.hash).toHaveBeenCalledWith('Secreta123!');
    const [credentials] = deps.userRepository.createWithCredentials.mock.calls[0] as [{ passwordHash: string }];
    expect(credentials.passwordHash).toBe('hash-nuevo');
    expect(JSON.stringify(credentials)).not.toContain('Secreta123!');
  });
});
