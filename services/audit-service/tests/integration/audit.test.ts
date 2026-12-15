import request from 'supertest';
import db from '../../src/schemas';
import AuditApp from '../../src/app';
import AuditLogService from '../../src/modules/audit-logs/services/audit-log.service';
import { registerAuditEventHandlers } from '../../src/events';
import { EventBus } from '@plantilla/shared/events/event-bus';
import MemoryAdapter from '@plantilla/shared/events/adapters/memory.adapter';
import type { EventEnvelope } from '@plantilla/shared/events/event-envelope';
import { EVENT_TYPES } from '@plantilla/shared/constants/events';
import { ROLES } from '@plantilla/shared/constants/rbac';
import { tokenFor } from '../helpers/token.helper';

const app = new AuditApp().getApp();
const sleep = (ms: number): Promise<void> =>
  new Promise(r => {
    setTimeout(r, ms);
  });

/** Espera hasta que la condición se cumpla (el bus entrega de forma asíncrona). */
const waitFor = async (
  condition: () => Promise<boolean>,
  { timeoutMs = 5000, everyMs = 20 }: { timeoutMs?: number; everyMs?: number } = {}
): Promise<void> => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await condition()) {
      return;
    }
    await sleep(everyMs);
  }
  throw new Error(`waitFor: la condición no se cumplió en ${timeoutMs}ms`);
};

const sampleRecord = (overrides: Record<string, unknown> = {}) => ({
  action: 'USER_LOGGED_IN',
  actorId: 'u-1',
  service: 'iam-service',
  outcome: 'success',
  correlationId: 'req-1',
  details: { sessionId: 's-1' },
  occurredAt: new Date().toISOString(),
  ...overrides
});

describe('audit-service', () => {
  beforeEach(() => db.sequelize.sync({ force: true }));
  afterAll(() => db.sequelize.close());

  it('persiste audit.log.recorded de otros servicios una sola vez por eventId', async () => {
    const adapter = new MemoryAdapter();
    const consumer = new EventBus({ serviceName: 'audit-service', adapter });
    registerAuditEventHandlers(consumer);
    await consumer.start();

    const event = { eventId: 'evt-1', type: EVENT_TYPES.AUDIT_RECORDED, payload: sampleRecord() } as unknown as EventEnvelope;
    await adapter.publish(event);
    await adapter.publish(event);
    // Esperar a que el primero se persista (el bus es asíncrono) y después comprobar que el
    // duplicado NO agregó una segunda fila. Un sleep fijo falla cuando el monorepo corre en
    // paralelo: espera poco para el primero y no prueba nada sobre el segundo.
    await waitFor(async () => (await db.models.AuditLog.count()) >= 1);
    await sleep(100);

    expect(await db.models.AuditLog.count()).toBe(1);
    await consumer.stop();
  });

  it('un admin filtra por correlationId; un cliente recibe 403', async () => {
    await AuditLogService.record(sampleRecord({ correlationId: 'req-A' }), 'e-a');
    await AuditLogService.record(sampleRecord({ correlationId: 'req-B' }), 'e-b');

    const admin = await tokenFor(ROLES.ADMIN);
    const res = await request(app).get('/api/v1/admin/audit-logs?correlationId=req-A').set('Authorization', `Bearer ${admin.token}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({ action: 'USER_LOGGED_IN', correlationId: 'req-A' });

    const client = await tokenFor(ROLES.CLIENT);
    const forbidden = await request(app).get('/api/v1/admin/audit-logs').set('Authorization', `Bearer ${client.token}`);
    expect(forbidden.status).toBe(403);
  });
});
