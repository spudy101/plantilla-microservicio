// La bandeja también se prueba con un doble del repositorio: sin base de datos.

import notificationInboxService from '#modules/notifications/services/notification-inbox.service';

const { NotificationInboxService } = notificationInboxService;

type Deps = ConstructorParameters<typeof NotificationInboxService>[0];

describe('NotificationInboxService', () => {
  it('lista la bandeja con metadata de paginación', async () => {
    const notifications = {
      findInboxPaginated: jest.fn().mockResolvedValue({
        rows: [{ notification_id: 'n1', title: 't', body: 'b', read_at: null }],
        count: 1
      })
    };
    const service = new NotificationInboxService({ notificationRepository: notifications } as unknown as unknown as Deps);

    const result = await service.list('user-1', { unreadOnly: 'true' });

    expect(notifications.findInboxPaginated).toHaveBeenCalledWith('user-1', { unreadOnly: true }, expect.any(Object));
    expect(result.data).toHaveLength(1);
    expect(result.data[0]).toMatchObject({ notificationId: 'n1', isRead: false });
    expect(result.metadata.totalItems).toBe(1);
  });

  it('marcar como leída una notificación ajena da 404', async () => {
    const service = new NotificationInboxService({
      notificationRepository: { findOwnInApp: jest.fn().mockResolvedValue(null) }
    } as unknown as unknown as Deps);

    await expect(service.markRead('n1', 'otro-usuario')).rejects.toMatchObject({ statusCode: 404 });
  });

  it('marcar una ya leída no vuelve a escribir la fecha', async () => {
    const readAt = new Date('2026-01-01');
    const notifications = {
      findOwnInApp: jest.fn().mockResolvedValue({ notification_id: 'n1', read_at: readAt }),
      markRead: jest.fn()
    };
    const service = new NotificationInboxService({ notificationRepository: notifications } as unknown as unknown as Deps);

    const result = await service.markRead('n1', 'user-1');

    expect(notifications.markRead).not.toHaveBeenCalled();
    expect(result).toMatchObject({ isRead: true, readAt });
  });
});
