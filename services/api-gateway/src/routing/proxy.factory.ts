// services/api-gateway/src/routing/proxy.factory.ts
//
// Un proxy por servicio. El body NO se parsea en el gateway: se reenvía como
// stream (sin límite artificial ni doble serialización).

import type { RequestHandler } from 'express';
import { createProxyMiddleware } from 'http-proxy-middleware';
import ApiResponse from '@plantilla/shared/utils/app-response.util';
import { errorMessage } from '@plantilla/shared/utils/error-message.util';
import { logger } from '@plantilla/shared/utils/logger.util';
import { HEADERS, HTTP_STATUS } from '@plantilla/shared/constants/http';
import config from '#config/index';
import type { ServiceName } from '#routing/route-table';

const TIMEOUT_CODES = new Set(['ECONNRESET', 'ETIMEDOUT', 'ESOCKETTIMEDOUT']);

/** El `code` de un error de red de Node; http-proxy-middleware lo entrega como Error pelado. */
const errorCode = (error: unknown): string | undefined =>
  error && typeof error === 'object' && 'code' in error ? String((error as { code?: unknown }).code) : undefined;

const createServiceProxy = (serviceName: string, target: string): RequestHandler =>
  createProxyMiddleware({
    target,
    changeOrigin: true,
    xfwd: true,
    proxyTimeout: config.proxy.timeoutMs,
    timeout: config.proxy.timeoutMs,
    on: {
      proxyReq: (proxyReq, req) => {
        // Nunca dejar pasar una API key interna enviada por un cliente externo.
        proxyReq.removeHeader(HEADERS.INTERNAL_API_KEY);
        proxyReq.removeHeader(HEADERS.SOURCE_SERVICE);
        proxyReq.setHeader(HEADERS.CORRELATION_ID, String(req.correlationId));
      },
      error: (err, req, res) => {
        const code = errorCode(err);
        logger.error(`Error de proxy hacia ${serviceName}`, {
          code,
          message: errorMessage(err),
          path: req.url
        });
        // `res` puede ser un Socket (upgrade de WebSocket) y no una respuesta HTTP.
        const respuesta = res as Partial<import('express').Response> & { end?: () => void };
        if (typeof respuesta.status !== 'function' || respuesta.headersSent) {
          respuesta.end?.();
          return;
        }
        const isTimeout = code !== undefined && TIMEOUT_CODES.has(code);
        ApiResponse.error(
          respuesta as import('express').Response,
          isTimeout ? `El servicio ${serviceName} no respondió a tiempo` : `El servicio ${serviceName} no está disponible`,
          isTimeout ? HTTP_STATUS.GATEWAY_TIMEOUT : HTTP_STATUS.BAD_GATEWAY,
          'UPSTREAM_ERROR',
          { correlationId: (req as { correlationId?: string }).correlationId }
        );
      }
    }
  });

/** @returns servicio → middleware de proxy */
export const createProxies = (): Record<ServiceName, RequestHandler> =>
  Object.fromEntries(Object.entries(config.services).map(([name, url]) => [name, createServiceProxy(name, url)])) as Record<
    ServiceName,
    RequestHandler
  >;
