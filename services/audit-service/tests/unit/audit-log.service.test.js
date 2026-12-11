// El servicio de auditoría con un doble del repositorio: sin base de datos.

const { AuditLogService } = require('#modules/audit-logs/services/audit-log.service');

const build = (overrides = {}) => {
  const deps = {
    auditLogRepository: {
      append: jest.fn().mockResolvedValue(true),
      findById: jest.fn().mockResolvedValue({ audit_id: 'a1', action: 'X', occurred_at: new Date() }),
      searchPaginated: jest.fn().mockResolvedValue({ rows: [], count: 0 })
    },
    ...overrides
  };
  return { service: new AuditLogService(deps), deps };
};

describe('AuditLogService.record', () => {
  it('descarta un registro sin action y no toca la base', async () => {
    const { service, deps } = build();

    await expect(service.record({ actorId: 'x' }, 'evt-1')).resolves.toBe(false);
    expect(deps.auditLogRepository.append).not.toHaveBeenCalled();
  });

  it('delega en append pasando el eventId (idempotencia)', async () => {
    const { service, deps } = build();

    await service.record({ action: 'USER_REGISTERED' }, 'evt-1');

    expect(deps.auditLogRepository.append).toHaveBeenCalledWith({ action: 'USER_REGISTERED' }, 'evt-1');
  });
});

describe('AuditLogService.list', () => {
  it('solo pasa los filtros permitidos al repositorio', async () => {
    const { service, deps } = build();

    await service.list({ action: 'LOGIN_FAILED', hack: 'DROP TABLE' }, 'admin-1');

    const [filters] = deps.auditLogRepository.searchPaginated.mock.calls[0];
    expect(filters).toEqual({ action: 'LOGIN_FAILED' });
  });
});

describe('AuditLogService.getById', () => {
  it('registro inexistente: 404', async () => {
    const { service } = build({ auditLogRepository: { findById: jest.fn().mockResolvedValue(null) } });

    await expect(service.getById('a1', 'admin-1')).rejects.toMatchObject({ statusCode: 404 });
  });
});
