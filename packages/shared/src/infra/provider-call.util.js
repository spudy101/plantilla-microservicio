// packages/shared/src/infra/provider-call.util.js
//
// Envoltorio único para TODA llamada al SDK de un proveedor externo (SES, SNS, S3…).
// Da timeout, reintentos acotados en errores transitorios y una línea de log con el
// resultado; a cambio, el adaptador solo escribe el comando del proveedor.
//
//   const response = await callProvider(
//     { product: 'ses', endpoint: 'SES:SendEmail', ref: notificationId },
//     abortSignal => this.client.send(command, { abortSignal })
//   );
//
// Por qué acá y no en el adaptador: si cada integración implementa su propio timeout y
// sus reintentos, cada una se equivoca distinto. Esta es la regla que la guarda de
// arquitectura verifica (el SDK de un proveedor solo se importa en un `infra/`).

const { logger } = require('../utils/logger.util');

const DEFAULT_TIMEOUT_MS = 10000;
const DEFAULT_RETRIES = 2;
const BACKOFF_BASE_MS = 200;

// Fallas de red/infraestructura del proveedor: vale reintentar.
const RETRYABLE_NAMES = new Set([
  'TimeoutError',
  'AbortError',
  'RequestTimeout',
  'ThrottlingException',
  'TooManyRequestsException',
  'ServiceUnavailable',
  'InternalFailure',
  'RequestThrottled'
]);
const RETRYABLE_CODES = new Set(['ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'EPIPE']);
const RETRYABLE_STATUS_FLOOR = 500;

const sleep = ms =>
  new Promise(resolve => {
    setTimeout(resolve, ms);
  });

/** Un error del proveedor que vale la pena reintentar (transitorio, no de datos). */
const isRetryable = error => {
  const status = error?.$metadata?.httpStatusCode ?? error?.statusCode;
  return (
    RETRYABLE_NAMES.has(error?.name) ||
    RETRYABLE_CODES.has(error?.code) ||
    (typeof status === 'number' && status >= RETRYABLE_STATUS_FLOOR)
  );
};

/**
 * Opciones comunes de los clientes AWS: los reintentos los hace este envoltorio,
 * no el SDK (si los hacen los dos, se multiplican).
 */
const AWS_CLIENT_OPTIONS = Object.freeze({ maxAttempts: 1 });

/**
 * @param {{ product: string, endpoint: string, ref?: string|null, timeoutMs?: number, retries?: number }} meta
 * @param {(abortSignal: AbortSignal) => Promise<any>} run - recibe la señal de timeout
 * @returns {Promise<any>} lo que devuelva el proveedor
 * @throws el error del proveedor (ya loggeado) una vez agotados los reintentos
 */
const callProvider = async (meta, run) => {
  const { product, endpoint, ref = null, timeoutMs = DEFAULT_TIMEOUT_MS, retries = DEFAULT_RETRIES } = meta;
  const maxAttempts = retries + 1;
  let lastError = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const startedAt = Date.now();
    try {
      const result = await run(AbortSignal.timeout(timeoutMs));
      logger.info(`Proveedor ${product} OK`, { endpoint, ref, attempt, ms: Date.now() - startedAt });
      return result;
    } catch (error) {
      lastError = error;
      const retryable = isRetryable(error);
      logger.warn(`Proveedor ${product} falló`, {
        endpoint,
        ref,
        attempt,
        ms: Date.now() - startedAt,
        retryable,
        error: error.message
      });
      if (!retryable || attempt === maxAttempts) {
        break;
      }
      await sleep(BACKOFF_BASE_MS * 2 ** (attempt - 1));
    }
  }
  throw lastError;
};

module.exports = { callProvider, isRetryable, AWS_CLIENT_OPTIONS };
