// services/api-gateway/src/app.ts

import './config';
import express, { type RequestHandler } from 'express';
import BaseApp from '@plantilla/shared/base/base.app';
import config from '#config/index';
import GatewayMiddleware from '#middlewares/gateway.middleware';
import { createProxies } from '#routing/proxy.factory';
import { ROUTES, type ServiceName } from '#routing/route-table';

// `require` y no `import`: con rootDir en src/, un import de ../package.json metería un archivo de
// fuera del rootDir al programa y rompería el build.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { version } = require('../package.json') as { version: string };

/**
 * Pipeline: correlation → seguridad → (BaseApp) → bloquear /internal →
 *           resolver ruta → JWT + rate limit → proxy al servicio.
 */
class GatewayApp extends BaseApp {
  /** Los proxies que recibió el constructor; `setupRoutes` corre desde `super()`, antes del cuerpo. */
  private static pendingProxies: Partial<Record<ServiceName, RequestHandler>> | null = null;

  /** @param options proxies inyectables en tests */
  constructor({ proxies }: GatewayApp.Options = {}) {
    GatewayApp.pendingProxies = proxies ?? null;
    super('api-gateway', { parseBody: false, version });
  }

  override setupRoutes(): void {
    const proxies = GatewayApp.pendingProxies ?? createProxies();

    // Catálogo de rutas expuestas (útil para el front y para debug).
    this.app.get('/routes', (_req, res) => res.json({ routes: ROUTES.map(r => ({ prefix: r.prefix, service: r.service })) }));

    const gateway = express.Router();
    gateway.use(GatewayMiddleware.resolve, GatewayMiddleware.authenticate, (req, res, next) => {
      const destino = req.gatewayRoute?.service as ServiceName | undefined;
      const proxy = destino ? proxies[destino] : undefined;
      if (!proxy) {
        next('router');
        return;
      }
      proxy(req, res, next);
    });

    this.app.use(GatewayMiddleware.blockInternal);
    this.app.use(gateway);
  }

  /** El health del gateway incluye el estado de cada servicio (degraded si alguno cae). */
  // eslint-disable-next-line class-methods-use-this
  override async extraHealthChecks(): Promise<Record<string, BaseApp.Check>> {
    const entries = await Promise.all(
      Object.entries(config.services).map(async ([name, url]): Promise<[string, BaseApp.Check]> => {
        const start = Date.now();
        try {
          const res = await fetch(`${url}/health/live`, { signal: AbortSignal.timeout(config.proxy.healthTimeoutMs) });
          return [name, { status: res.ok ? 'healthy' : 'degraded', responseTimeMs: Date.now() - start }];
        } catch {
          return [name, { status: 'degraded', note: 'no responde', responseTimeMs: Date.now() - start }];
        }
      })
    );
    return Object.fromEntries(entries);
  }
}

// eslint-disable-next-line @typescript-eslint/no-namespace
namespace GatewayApp {
  export interface Options {
    proxies?: Partial<Record<ServiceName, RequestHandler>>;
  }
}

export = GatewayApp;
