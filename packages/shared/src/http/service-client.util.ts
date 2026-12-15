// packages/shared/src/http/service-client.util.ts
//
// Cliente HTTP para llamadas SÍNCRONAS servicio → servicio (endpoints /internal).
//   - Propaga X-Correlation-Id del contexto actual.
//   - Firma con X-Internal-Api-Key + X-Source-Service.
//   - Timeout por request y reintentos con backoff SOLO en errores transitorios
//     (red, 502/503/504) y SOLO para métodos idempotentes.
//
// Regla: preferir eventos. Usar llamadas síncronas solo cuando el caller necesita
// la respuesta para continuar (p.ej. validar que algo existe).
//
//   const iamClient = new ServiceClient({ name: 'iam', baseUrl: config.services.iamUrl });
//   const user = await iamClient.get(`/internal/v1/users/${userId}`);

import AppError from '../utils/app-error.util';
import env from '../config/env';
import { errorMessage } from '../utils/error-message.util';
import { logger } from '../utils/logger.util';
import * as RequestContext from '../utils/request-context.util';
import { HEADERS, HTTP_STATUS } from '../constants/http';

const { internal, server } = env;

const DEFAULT_TIMEOUT_MS = 5000;
const DEFAULT_RETRIES = 2;
const BACKOFF_BASE_MS = 200;
const RETRYABLE_STATUS = new Set<number>([
  HTTP_STATUS.BAD_GATEWAY,
  HTTP_STATUS.SERVICE_UNAVAILABLE,
  HTTP_STATUS.GATEWAY_TIMEOUT
]);
const IDEMPOTENT_METHODS = new Set(['GET', 'HEAD', 'PUT', 'DELETE']);

/**
 * Error interno del cliente: lleva si vale reintentar y cuál es el AppError que se le propaga
 * al llamador. No sale de este archivo.
 */
interface RetryableError extends Error {
  retryable?: boolean;
  appError?: AppError;
}

const sleep = (ms: number): Promise<void> =>
  new Promise(resolve => {
    setTimeout(resolve, ms);
  });

/** La respuesta estándar de la API (ApiResponse) tal como la lee este cliente. */
interface ApiPayload {
  data?: unknown;
  message?: string;
}

class ServiceClient {
  readonly name: string;
  readonly baseUrl: string;
  readonly timeoutMs: number;
  readonly retries: number;

  constructor({ name, baseUrl, timeoutMs = DEFAULT_TIMEOUT_MS, retries = DEFAULT_RETRIES }: ServiceClient.Options) {
    if (!baseUrl) {
      throw new Error(`ServiceClient(${name}): baseUrl requerido`);
    }
    this.name = name;
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.timeoutMs = timeoutMs;
    this.retries = retries;
  }

  get(path: string, options?: ServiceClient.RequestOptions): Promise<unknown> {
    return this.request('GET', path, undefined, options);
  }

  post(path: string, body?: unknown, options?: ServiceClient.RequestOptions): Promise<unknown> {
    return this.request('POST', path, body, options);
  }

  put(path: string, body?: unknown, options?: ServiceClient.RequestOptions): Promise<unknown> {
    return this.request('PUT', path, body, options);
  }

  delete(path: string, options?: ServiceClient.RequestOptions): Promise<unknown> {
    return this.request('DELETE', path, undefined, options);
  }

  /**
   * @returns el `data` de la respuesta estándar (ApiResponse)
   * @throws AppError (404 se propaga como 404; el resto como 502/503)
   */
  async request(
    method: string,
    path: string,
    body?: unknown,
    { headers = {} }: ServiceClient.RequestOptions = {}
  ): Promise<unknown> {
    const maxAttempts = IDEMPOTENT_METHODS.has(method) ? this.retries + 1 : 1;
    let lastError: RetryableError | null = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await this.#send(method, path, body, headers);
      } catch (error: unknown) {
        lastError = error as RetryableError;
        if (!lastError.retryable || attempt === maxAttempts) {
          break;
        }
        await sleep(BACKOFF_BASE_MS * 2 ** (attempt - 1));
      }
    }
    throw lastError?.appError ?? lastError;
  }

  async #send(method: string, path: string, body: unknown, extraHeaders: Record<string, string>): Promise<unknown> {
    const ctx = RequestContext.getSafe();
    let response: globalThis.Response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          [HEADERS.CORRELATION_ID]: ctx.correlationId,
          [HEADERS.INTERNAL_API_KEY]: internal.apiKey,
          [HEADERS.SOURCE_SERVICE]: server.serviceName,
          ...extraHeaders
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs)
      });
    } catch (error: unknown) {
      const mensaje = errorMessage(error);
      logger.warn(`Fallo de red llamando a ${this.name}`, { method, path, error: mensaje });
      throw Object.assign(new Error(mensaje), {
        retryable: true,
        appError: AppError.serviceUnavailable(`El servicio ${this.name} no está disponible`)
      });
    }

    const payload = (await response.json().catch(() => null)) as ApiPayload | null;
    if (response.ok) {
      return payload?.data ?? payload;
    }

    const message = payload?.message ?? `Error en ${this.name}`;
    if (response.status === HTTP_STATUS.NOT_FOUND) {
      throw AppError.notFound(message);
    }
    logger.warn(`Respuesta de error desde ${this.name}`, { method, path, status: response.status });
    throw Object.assign(new Error(message), {
      retryable: RETRYABLE_STATUS.has(response.status),
      appError: AppError.badGateway(`Error en el servicio ${this.name}`, { upstreamStatus: response.status })
    });
  }
}

// eslint-disable-next-line @typescript-eslint/no-namespace
namespace ServiceClient {
  export interface Options {
    name: string;
    baseUrl: string;
    timeoutMs?: number;
    retries?: number;
  }

  export interface RequestOptions {
    headers?: Record<string, string>;
  }
}

export = ServiceClient;
