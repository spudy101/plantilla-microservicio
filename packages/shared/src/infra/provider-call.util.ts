// packages/shared/src/infra/provider-call.util.ts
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

import { errorMessage } from '../utils/error-message.util';
import { logger } from '../utils/logger.util';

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

/** Lo que un error de SDK puede traer: `$metadata` es de los clientes de AWS. */
interface ProviderError {
  name?: string;
  code?: string;
  statusCode?: number;
  $metadata?: { httpStatusCode?: number };
}

/** Metadatos de la llamada: para qué proveedor, qué operación y sobre qué entidad. */
export interface ProviderCallMeta {
  product: string;
  endpoint: string;
  ref?: string | null;
  timeoutMs?: number;
  retries?: number;
}

const sleep = (ms: number): Promise<void> =>
  new Promise(resolve => {
    setTimeout(resolve, ms);
  });

/** Un error del proveedor que vale la pena reintentar (transitorio, no de datos). */
export const isRetryable = (error: unknown): boolean => {
  const err = (error ?? {}) as ProviderError;
  const status = err.$metadata?.httpStatusCode ?? err.statusCode;
  return (
    RETRYABLE_NAMES.has(err.name as string) ||
    RETRYABLE_CODES.has(err.code as string) ||
    (typeof status === 'number' && status >= RETRYABLE_STATUS_FLOOR)
  );
};

/**
 * Opciones comunes de los clientes AWS: los reintentos los hace este envoltorio,
 * no el SDK (si los hacen los dos, se multiplican).
 */
export const AWS_CLIENT_OPTIONS = Object.freeze({ maxAttempts: 1 });

/**
 * @param run recibe la señal de timeout
 * @returns lo que devuelva el proveedor
 * @throws el error del proveedor (ya loggeado) una vez agotados los reintentos
 */
export const callProvider = async <T>(meta: ProviderCallMeta, run: (abortSignal: AbortSignal) => Promise<T>): Promise<T> => {
  const { product, endpoint, ref = null, timeoutMs = DEFAULT_TIMEOUT_MS, retries = DEFAULT_RETRIES } = meta;
  const maxAttempts = retries + 1;
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const startedAt = Date.now();
    try {
      const result = await run(AbortSignal.timeout(timeoutMs));
      logger.info(`Proveedor ${product} OK`, { endpoint, ref, attempt, ms: Date.now() - startedAt });
      return result;
    } catch (error: unknown) {
      lastError = error;
      const retryable = isRetryable(error);
      logger.warn(`Proveedor ${product} falló`, {
        endpoint,
        ref,
        attempt,
        ms: Date.now() - startedAt,
        retryable,
        error: errorMessage(error)
      });
      if (!retryable || attempt === maxAttempts) {
        break;
      }
      await sleep(BACKOFF_BASE_MS * 2 ** (attempt - 1));
    }
  }
  throw lastError;
};
