// services/notification-service/src/infra/email-sender.js
//
// Transporte de email: el PUERTO (`EmailSender`) y sus adaptadores.
//
// Reparto de responsabilidades (SOLID: D + S):
//   · El service decide QUÉ se manda, a quién, con qué plantilla, si ya se mandó y qué se
//     audita.  → modules/notifications/services/
//   · El adaptador decide CÓMO se pone el mensaje en la red: el cliente del SDK, sus
//     comandos, los encabezados del proveedor.  → este archivo
//
// Cambiar de proveedor (SendGrid, Resend, SMTP/nodemailer, Mailgun) es escribir otro
// adaptador de este mismo puerto y elegirlo en `createEmailSender`. Ningún service cambia,
// ningún test de negocio cambia: eso es exactamente lo que el puerto compra.
//
// Para agregar uno:
//   1. class ResendEmailSender extends EmailSender { async send(message, context) {...} }
//   2. sumar el case en createEmailSender()  → EMAIL_PROVIDER=resend
//   3. un test del adaptador (el contrato ya lo cubre email-sender.test.js)
// Todas las llamadas al SDK pasan por `callProvider` (timeout, reintentos, log).

const { SESClient, SendEmailCommand } = require('@aws-sdk/client-ses');
const { callProvider, AWS_CLIENT_OPTIONS } = require('@plantilla/shared/infra/provider-call.util');
const { logger } = require('@plantilla/shared/utils/logger.util');
const config = require('#config/index');

/**
 * Un email en términos del negocio: a quién, con qué asunto y qué cuerpo.
 * Nada del proveedor asoma acá (ni `Source`, ni `Destination`, ni `Charset`).
 *
 * @typedef  {Object} EmailMessage
 * @property {string} to
 * @property {string} subject
 * @property {string} body            - texto plano
 * @property {string} [html]
 *
 * @typedef  {Object} EmailSendContext
 * @property {string|null} [ref]      - id con el que rastrear la llamada en los logs
 *
 * @typedef  {Object} EmailSendResult
 * @property {string|null} messageId  - referencia opaca: el negocio la guarda, no la interpreta
 */

/**
 * PUERTO: lo único que la lógica de negocio necesita de un proveedor de email.
 * Chico a propósito (SOLID: I): un doble de test solo implementa `send`.
 */
class EmailSender {
  /**
   * @param {EmailMessage} _message
   * @param {EmailSendContext} [_context]
   * @returns {Promise<EmailSendResult>}
   */
  send(_message, _context = {}) {
    throw new Error(`${this.constructor.name}.send: el adaptador debe implementar el puerto EmailSender`);
  }
}

/** Adaptador de desarrollo/test: no envía nada, deja el rastro en el log. */
class ConsoleEmailSender extends EmailSender {
  send({ to, subject }) {
    logger.info('📧 [console] Email simulado', { subject, toDomain: String(to).split('@')[1] ?? null });
    return Promise.resolve({ messageId: `console-${Date.now()}` });
  }
}

/** Adaptador de Amazon SES. */
class SesEmailSender extends EmailSender {
  /**
   * @param {{ client?: { send: Function }, from?: string, region?: string }} [deps]
   *   Sin `client` se crea el real en el primer envío: `new SesEmailSender({ client: fake })`.
   */
  constructor(deps = {}) {
    super();
    this._client = deps.client ?? null;
    this._from = deps.from ?? config.email.from;
    this._region = deps.region ?? config.email.sesRegion;
  }

  // Perezoso: el cliente se crea al primer envío, no al importar el módulo.
  get client() {
    if (!this._client) {
      this._client = new SESClient({ ...AWS_CLIENT_OPTIONS, region: this._region });
    }
    return this._client;
  }

  async send({ to, subject, body, html }, { ref = null } = {}) {
    const command = new SendEmailCommand({
      Source: this._from,
      Destination: { ToAddresses: [to] },
      Message: {
        Subject: { Data: subject, Charset: 'UTF-8' },
        Body: { Text: { Data: body, Charset: 'UTF-8' }, ...(html && { Html: { Data: html, Charset: 'UTF-8' } }) }
      }
    });

    const response = await callProvider({ product: 'ses', endpoint: 'SES:SendEmail', ref }, abortSignal =>
      this.client.send(command, { abortSignal })
    );
    return { messageId: response.MessageId ?? null };
  }
}

/**
 * Elige el adaptador por configuración (EMAIL_PROVIDER). Es el único lugar del servicio
 * que sabe qué proveedor está en uso.
 */
const createEmailSender = (provider = config.email.provider) => {
  switch (provider) {
    case 'ses':
      return new SesEmailSender();
    case 'console':
      return new ConsoleEmailSender();
    default:
      throw new Error(`EMAIL_PROVIDER desconocido: ${provider} (console | ses)`);
  }
};

// Instancia por defecto para la app + clases para tests y composición.
module.exports = Object.assign(createEmailSender(), {
  EmailSender,
  ConsoleEmailSender,
  SesEmailSender,
  createEmailSender
});
