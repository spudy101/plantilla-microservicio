// Contrato del puerto EmailSender + receta del adaptador de SES.
//
// El contrato se prueba UNA vez para todos los adaptadores (SOLID: L — cualquier adaptador
// tiene que servir donde el service espera el puerto). Lo que cambia entre proveedores es
// solo la "receta" de abajo: qué comando se le arma al SDK.

import emailSenderModule from '#infra/email-sender';

const { EmailSender, ConsoleEmailSender, SesEmailSender, createEmailSender } = emailSenderModule;

/** Un mensaje mínimo: lo que el puerto exige. */
const mensaje = { to: 'a@b.com', subject: 's', body: 'b' };

describe('Puerto EmailSender', () => {
  it('el puerto sin implementar falla de forma explícita', () => {
    expect(() => new EmailSender().send(mensaje)).toThrow(/debe implementar el puerto/);
  });

  it.each([
    ['ConsoleEmailSender', () => new ConsoleEmailSender()],
    ['SesEmailSender', () => new SesEmailSender({ client: { send: async () => ({ MessageId: 'ses-1' }) } })]
  ])('%s cumple el contrato: send() devuelve { messageId }', async (_name, build) => {
    const sender = build();

    expect(sender).toBeInstanceOf(EmailSender);
    const result = await sender.send({ to: 'a@b.com', subject: 's', body: 'b' });
    expect(result).toHaveProperty('messageId');
  });

  it('createEmailSender elige por configuración y rechaza un proveedor desconocido', () => {
    expect(createEmailSender('console')).toBeInstanceOf(ConsoleEmailSender);
    expect(createEmailSender('ses')).toBeInstanceOf(SesEmailSender);
    expect(() => createEmailSender('palomas')).toThrow(/EMAIL_PROVIDER desconocido/);
  });
});

describe('SesEmailSender (receta del proveedor)', () => {
  it('arma el comando de SES con el cuerpo en UTF-8 y devuelve el MessageId', async () => {
    const client = { send: jest.fn().mockResolvedValue({ MessageId: 'ses-123' }) };
    const sender = new SesEmailSender({ client, from: 'no-reply@test.com' });

    const result = await sender.send({ to: 'ana@example.com', subject: 'Hola', body: 'Texto' }, { ref: 'n1' });

    expect(result).toEqual({ messageId: 'ses-123' });
    const [command] = client.send.mock.calls[0] as [{ input: unknown }];
    expect(command.input).toMatchObject({
      Source: 'no-reply@test.com',
      Destination: { ToAddresses: ['ana@example.com'] },
      Message: { Subject: { Data: 'Hola', Charset: 'UTF-8' }, Body: { Text: { Data: 'Texto', Charset: 'UTF-8' } } }
    });
  });

  it('propaga el error del proveedor (quien decide qué hacer es el service)', async () => {
    const client = { send: jest.fn().mockRejectedValue(Object.assign(new Error('MessageRejected'), { name: 'MessageRejected' })) };

    await expect(new SesEmailSender({ client }).send(mensaje)).rejects.toThrow('MessageRejected');
  });
});
