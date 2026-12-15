// Administración de usuarios sin base de datos: el bloqueo cierra sesiones y avisa.

import adminUserService from '#modules/admin-users/services/admin-user.service';

const { AdminUserService } = adminUserService;

/** Los dobles son parciales a propósito. */
type Deps = ConstructorParameters<typeof AdminUserService>[0];

const A_USER = { user_id: 'user-1', status: 'ACTIVE', role: { code: 'CLIENT', name: 'Cliente' } };

const build = (overrides: Record<string, unknown> = {}) => {
  const deps = {
    userRepository: {
      findByIdWithRole: jest.fn().mockResolvedValue(A_USER),
      changeStatus: jest.fn().mockResolvedValue({ ...A_USER, status: 'BLOCKED' }),
      findPaginatedWithRole: jest.fn().mockResolvedValue({ rows: [A_USER], count: 1 })
    },
    roleRepository: { findAllActive: jest.fn().mockResolvedValue([]) },
    sessionService: { revokeAllForUser: jest.fn().mockResolvedValue(2) },
    eventBus: { publishSafe: jest.fn().mockResolvedValue(null) },
    ...overrides
  };
  return { service: new AdminUserService(deps as unknown as Deps), deps };
};

describe('AdminUserService.updateStatus', () => {
  it('bloquear: cambia el estado, revoca las sesiones y publica el cambio', async () => {
    const { service, deps } = build();

    const result = await service.updateStatus('user-1', { status: 'BLOCKED', reason: 'fraude' }, 'admin-1');

    expect(deps.userRepository.changeStatus).toHaveBeenCalledWith('user-1', 'BLOCKED');
    expect(deps.sessionService.revokeAllForUser).toHaveBeenCalledWith('user-1', 'USER_BLOCKED');
    expect(deps.eventBus.publishSafe).toHaveBeenCalledWith(
      'iam.user.status-changed',
      expect.objectContaining({ previousStatus: 'ACTIVE', status: 'BLOCKED', reason: 'fraude' })
    );
    expect(result.status).toBe('BLOCKED');
  });

  it('reactivar no revoca sesiones', async () => {
    const { service, deps } = build({
      userRepository: {
        findByIdWithRole: jest.fn().mockResolvedValue({ ...A_USER, status: 'BLOCKED' }),
        changeStatus: jest.fn().mockResolvedValue(A_USER)
      }
    });

    await service.updateStatus('user-1', { status: 'ACTIVE' }, 'admin-1');

    expect(deps.sessionService.revokeAllForUser).not.toHaveBeenCalled();
  });

  it('un admin no puede cambiar su propio estado', async () => {
    const { service, deps } = build();

    await expect(service.updateStatus('admin-1', { status: 'BLOCKED' }, 'admin-1')).rejects.toMatchObject({
      statusCode: 409
    });
    expect(deps.userRepository.changeStatus).not.toHaveBeenCalled();
  });

  it('mismo estado: no escribe ni publica nada', async () => {
    const { service, deps } = build();

    await service.updateStatus('user-1', { status: 'ACTIVE' }, 'admin-1');

    expect(deps.userRepository.changeStatus).not.toHaveBeenCalled();
    expect(deps.eventBus.publishSafe).not.toHaveBeenCalled();
  });

  it('usuario inexistente: 404', async () => {
    const { service } = build({ userRepository: { findByIdWithRole: jest.fn().mockResolvedValue(null) } });

    await expect(service.updateStatus('fantasma', { status: 'BLOCKED' }, 'admin-1')).rejects.toMatchObject({
      statusCode: 404
    });
  });
});
