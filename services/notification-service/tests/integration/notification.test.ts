import crypto from 'node:crypto';
import request from 'supertest';
import db from '../../src/schemas';
import NotificationApp from '../../src/app';
import { registerNotificationEventHandlers } from '../../src/events';
import emailSender from '../../src/infra/email-sender';
import userDirectory from '../../src/infra/user-directory';
import { EventBus } from '@plantilla/shared/events/event-bus';
import MemoryAdapter from '@plantilla/shared/events/adapters/memory.adapter';
import { EVENT_TYPES } from '@plantilla/shared/constants/events';
import { ROLES } from '@plantilla/shared/constants/rbac';
import { tokenFor } from '../helpers/token.helper';

const app = new NotificationApp().getApp();
const sleep = (ms: number): Promise<void> =>
  new Promise(r => {
    setTimeout(r, ms);
  });

/** Espera hasta que la condición se cumpla: el bus entrega de forma asíncrona y un sleep fijo
    se queda corto cuando los paquetes del monorepo corren en paralelo. */
const waitFor = async (
  condition: () => boolean | Promise<boolean>,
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

describe('notification-service', () => {
  let consumer: EventBus;
  let publisher: EventBus;

  beforeAll(async () => {
    consumer = new EventBus({ serviceName: 'notification-service', adapter: new MemoryAdapter() });
    registerNotificationEventHandlers(consumer);
    await consumer.start();
    publisher = new EventBus({ serviceName: 'iam-service', adapter: new MemoryAdapter() });
  });

  beforeEach(() => db.sequelize.sync({ force: true }));
  afterAll(async () => {
    await consumer.stop();
    await db.sequelize.close();
  });

  it('bienvenida: crea la in-app y envía el email sin consultar a iam', async () => {
    const sendSpy = jest.spyOn(emailSender, 'send');
    const directorySpy = jest.spyOn(userDirectory, 'findContact');
    const { token, userId } = await tokenFor(ROLES.CLIENT);

    await publisher.publish(EVENT_TYPES.USER_REGISTERED, { userId, email: 'ana@example.com', firstName: 'Ana', lastName: 'P' });
    await waitFor(() => sendSpy.mock.calls.length > 0);

    expect(sendSpy).toHaveBeenCalledWith(expect.objectContaining({ to: 'ana@example.com' }), expect.anything());
    expect(directorySpy).not.toHaveBeenCalled();

    const inbox = await request(app).get('/api/v1/notifications').set('Authorization', `Bearer ${token}`);
    expect(inbox.status).toBe(200);
    expect(inbox.body.data).toHaveLength(1);
    expect(inbox.body.data[0]).toMatchObject({ category: 'WELCOME', isRead: false });
  });

  it('alerta de reuse: resuelve el email con el directorio de usuarios', async () => {
    jest.spyOn(userDirectory, 'findContact').mockResolvedValue({ userId: 'u', email: 'ana@example.com' });
    const sendSpy = jest.spyOn(emailSender, 'send');
    const userId = crypto.randomUUID();

    await publisher.publish(EVENT_TYPES.SESSION_REVOKED, { userId, sessionId: crypto.randomUUID(), reason: 'REFRESH_TOKEN_REUSE' });
    await waitFor(() => sendSpy.mock.calls.length > 0);

    expect(userDirectory.findContact).toHaveBeenCalledWith(userId);
    expect(sendSpy).toHaveBeenCalledWith(expect.objectContaining({ to: 'ana@example.com' }), expect.anything());
  });

  it('ignora revocaciones normales (logout)', async () => {
    const userId = crypto.randomUUID();
    await publisher.publish(EVENT_TYPES.SESSION_REVOKED, { userId, sessionId: crypto.randomUUID(), reason: 'LOGOUT' });
    await sleep(50);
    expect(await db.models.Notification.count({ where: { user_id: userId } })).toBe(0);
  });

  it('marcar como leída solo afecta notificaciones propias', async () => {
    const owner = await tokenFor(ROLES.CLIENT);
    const other = await tokenFor(ROLES.CLIENT);
    const n = await db.models.Notification.create({
      user_id: owner.userId,
      channel: 'IN_APP',
      title: 't',
      body: 'b',
      status: 'SENT'
    } as never);

    const foreign = await request(app).patch(`/api/v1/notifications/${n.notification_id}/read`).set('Authorization', `Bearer ${other.token}`);
    expect(foreign.status).toBe(404);

    const own = await request(app).patch(`/api/v1/notifications/${n.notification_id}/read`).set('Authorization', `Bearer ${owner.token}`);
    expect(own.status).toBe(200);
    expect(own.body.data.isRead).toBe(true);

    const count = await request(app).get('/api/v1/notifications/unread-count').set('Authorization', `Bearer ${owner.token}`);
    expect(count.body.data.unread).toBe(0);
  });
});
