// Test de la LÓGICA DE NEGOCIO de la entrega, sin base de datos, sin AWS y sin jest.mock.
//
// Esto es lo que compran la inyección por constructor y los puertos (SOLID: D): el service
// se prueba con dobles mínimos. Si mañana SES se cambia por SendGrid, o Sequelize por
// Prisma, este archivo sigue pasando sin tocarse: sería otro adaptador del mismo puerto.

import notificationDeliveryService from '#modules/notifications/services/notification-delivery.service';
import { CHANNELS, STATUS } from '#constants/domain-enums';

const { NotificationDeliveryService } = notificationDeliveryService;

/** Los dobles son parciales a propósito: cada uno implementa solo lo que el caso usa. */
type Deps = ConstructorParameters<typeof NotificationDeliveryService>[0];

const aNotification = (overrides: Record<string, unknown> = {}) => ({
  userId: 'user-1',
  category: 'WELCOME',
  title: 'Bienvenido',
  body: 'Hola',
  data: null,
  sourceEventId: 'evt-1',
  ...overrides
});

/** Doble del repositorio: solo los métodos que el service usa (SOLID: I). */
const fakeRepository = (overrides: Record<string, unknown> = {}) => ({
  createInAppOnce: jest.fn().mockResolvedValue({ notification_id: 'in-app-1' }),
  createPendingEmail: jest.fn().mockResolvedValue({ notification_id: 'email-1', status: STATUS.PENDING }),
  findEmailBySourceEvent: jest.fn().mockResolvedValue(null),
  markSent: jest.fn().mockResolvedValue({ notification_id: 'email-1', status: STATUS.SENT }),
  markFailed: jest.fn().mockResolvedValue({ notification_id: 'email-1', status: STATUS.FAILED }),
  ...overrides
});

/** Doble del puerto EmailSender: un objeto con `send`. Ni SDK, ni red, ni credenciales. */
const fakeEmailSender = () => ({ send: jest.fn().mockResolvedValue({ messageId: 'fake-1' }) });
const fakeUserDirectory = (email = 'ana@example.com') => ({ findContact: jest.fn().mockResolvedValue({ email }) });

describe('NotificationDeliveryService', () => {
  it('canal in-app: crea la fila y no manda email', async () => {
    const notifications = fakeRepository();
    const emailSender = fakeEmailSender();
    const service = new NotificationDeliveryService({ notificationRepository: notifications, emailSender } as unknown as Deps);

    const inApp = await service.deliver(aNotification(), [CHANNELS.IN_APP]);

    expect(inApp).toEqual({ notification_id: 'in-app-1' });
    expect(notifications.createInAppOnce).toHaveBeenCalledTimes(1);
    expect(emailSender.send).not.toHaveBeenCalled();
  });

  it('usa el email del evento y no consulta al directorio de usuarios', async () => {
    const emailSender = fakeEmailSender();
    const userDirectory = fakeUserDirectory();
    const service = new NotificationDeliveryService({
      notificationRepository: fakeRepository(),
      emailSender,
      userDirectory
    } as unknown as Deps);

    await service.deliver(aNotification(), [CHANNELS.EMAIL], 'directo@example.com');

    expect(userDirectory.findContact).not.toHaveBeenCalled();
    expect(emailSender.send).toHaveBeenCalledWith(
      { to: 'directo@example.com', subject: 'Bienvenido', body: 'Hola' },
      { ref: 'email-1' }
    );
  });

  it('sin email en el evento, lo pide al directorio de usuarios', async () => {
    const emailSender = fakeEmailSender();
    const userDirectory = fakeUserDirectory('desde-iam@example.com');
    const service = new NotificationDeliveryService({
      notificationRepository: fakeRepository(),
      emailSender,
      userDirectory
    } as unknown as Deps);

    await service.deliver(aNotification(), [CHANNELS.EMAIL]);

    expect(userDirectory.findContact).toHaveBeenCalledWith('user-1');
    expect(emailSender.send).toHaveBeenCalledWith(expect.objectContaining({ to: 'desde-iam@example.com' }), expect.anything());
  });

  it('marca la notificación como enviada cuando el proveedor responde', async () => {
    const notifications = fakeRepository();
    const service = new NotificationDeliveryService({
      notificationRepository: notifications,
      emailSender: fakeEmailSender(),
      userDirectory: fakeUserDirectory()
    } as unknown as Deps);

    await service.deliver(aNotification(), [CHANNELS.EMAIL]);

    expect(notifications.markSent).toHaveBeenCalledWith('email-1');
    expect(notifications.markFailed).not.toHaveBeenCalled();
  });

  it('si el proveedor falla: registra el fallo truncado y propaga (el bus reintenta)', async () => {
    const notifications = fakeRepository();
    const emailSender = { send: jest.fn().mockRejectedValue(new Error('x'.repeat(600))) };
    const service = new NotificationDeliveryService({
      notificationRepository: notifications,
      emailSender,
      userDirectory: fakeUserDirectory()
    } as unknown as Deps);

    await expect(service.deliver(aNotification(), [CHANNELS.EMAIL])).rejects.toThrow();

    expect(notifications.markFailed).toHaveBeenCalledWith('email-1', 'x'.repeat(500));
    expect(notifications.markSent).not.toHaveBeenCalled();
  });

  it('reentrega del evento: si el email ya se envió, no se reenvía', async () => {
    const notifications = fakeRepository({
      findEmailBySourceEvent: jest.fn().mockResolvedValue({ notification_id: 'email-1', status: STATUS.SENT })
    });
    const emailSender = fakeEmailSender();
    const service = new NotificationDeliveryService({ notificationRepository: notifications, emailSender } as unknown as Deps);

    await service.deliver(aNotification(), [CHANNELS.EMAIL]);

    expect(emailSender.send).not.toHaveBeenCalled();
    expect(notifications.createPendingEmail).not.toHaveBeenCalled();
  });

  it('reentrega del evento: si el email falló antes, se reintenta sobre la misma fila', async () => {
    const notifications = fakeRepository({
      findEmailBySourceEvent: jest.fn().mockResolvedValue({ notification_id: 'email-viejo', status: STATUS.FAILED })
    });
    const emailSender = fakeEmailSender();
    const service = new NotificationDeliveryService({
      notificationRepository: notifications,
      emailSender,
      userDirectory: fakeUserDirectory()
    } as unknown as Deps);

    await service.deliver(aNotification(), [CHANNELS.EMAIL]);

    expect(notifications.createPendingEmail).not.toHaveBeenCalled();
    expect(emailSender.send).toHaveBeenCalledWith(expect.anything(), { ref: 'email-viejo' });
    expect(notifications.markSent).toHaveBeenCalledWith('email-viejo');
  });
});
