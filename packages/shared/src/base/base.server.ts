// packages/shared/src/base/base.server.ts

import type { Server } from 'node:http';
import type { Express } from 'express';
import redisClient from '../infra/redis.util';
import env from '../config/env';
import { errorMessage, errorStack } from '../utils/error-message.util';
import { logger, setAuditSink, type AuditRecord, type AuditSink } from '../utils/logger.util';
import * as RequestContext from '../utils/request-context.util';
import * as EventBusRegistry from '../events/event-bus';
import type { EventBus } from '../events/event-bus';
import { EVENT_TYPES } from '../constants/events';

const { server } = env;

const FORCE_SHUTDOWN_MS = 10000;

/**
 * Arranque y apagado de un microservicio. Mismo ciclo para todos:
 *
 *   Redis → BD → Event bus (+ audit sink) → handlers de eventos → workers → HTTP
 *
 * y apagado ordenado inverso con SIGTERM/SIGINT (ECS manda SIGTERM).
 *
 * Uso (services/x/src/server.ts):
 *   new BaseServer({
 *     serviceName: 'person-service',
 *     createApp: () => new PersonApp().getApp(),
 *     database: db,
 *     registerEventHandlers: bus => registerPersonEventHandlers(bus),
 *   }).start();
 */
class BaseServer {
  #httpServer: Server | null = null;
  readonly #options: BaseServer.ResolvedOptions;
  #eventBus: EventBus | null = null;

  constructor(options: BaseServer.Options) {
    this.#options = { database: null, port: server.port, ...options };
  }

  async start(): Promise<void> {
    try {
      logger.info(`🚀 Iniciando ${this.#options.serviceName} (${server.nodeEnv})`);

      await redisClient.connect();
      await this.#connectDatabase();
      await RequestContext.runAsSystem('bootstrap', () => this.#startEventBus());
      if (this.#options.startWorkers) {
        await this.#options.startWorkers();
      }
      await this.#listen();

      this.#setupGracefulShutdown();
    } catch (error: unknown) {
      logger.error(`❌ No se pudo iniciar ${this.#options.serviceName}`, {
        error: errorMessage(error),
        stack: errorStack(error)
      });
      process.exit(1);
    }
  }

  // ─── Infraestructura ────────────────────────────────────────────────────────

  async #connectDatabase(): Promise<void> {
    if (!this.#options.database) {
      return;
    }
    await this.#options.database.sequelize.authenticate();
    logger.info('✅ Base de datos conectada');
  }

  async #startEventBus(): Promise<void> {
    const bus = EventBusRegistry.init({ serviceName: this.#options.serviceName });
    this.#eventBus = bus;

    setAuditSink(
      this.#options.auditSink ??
        ((record: AuditRecord) =>
          bus.publishSafe(EVENT_TYPES.AUDIT_RECORDED, { ...record }, { actorId: record.actorId }))
    );

    if (this.#options.registerEventHandlers) {
      this.#options.registerEventHandlers(bus);
    }
    await bus.start();
  }

  async #listen(): Promise<void> {
    const app = this.#options.createApp();
    await new Promise<void>((resolve, reject) => {
      this.#httpServer = app.listen(this.#options.port, server.host, () => {
        resolve();
      });
      this.#httpServer.once('error', reject);
    });
    logger.info(`✅ ${this.#options.serviceName} escuchando en http://${server.host}:${this.#options.port}`);
  }

  // ─── Apagado ordenado ───────────────────────────────────────────────────────

  #setupGracefulShutdown(): void {
    const shutdown = async (signal: string): Promise<void> => {
      logger.info(`${signal} recibido — apagando ${this.#options.serviceName}...`);
      const forceKill = setTimeout(() => {
        logger.error('❌ Apagado forzado por timeout');
        process.exit(1);
      }, FORCE_SHUTDOWN_MS);
      forceKill.unref();

      try {
        await new Promise<void>((resolve, reject) => {
          const httpServer = this.#httpServer;
          if (!httpServer) {
            resolve();
            return;
          }
          httpServer.close(err => (err ? reject(err) : resolve()));
        });
        await this.#eventBus?.stop();
        if (this.#options.stopWorkers) {
          await this.#options.stopWorkers();
        }
        await this.#options.database?.sequelize.close();
        await redisClient.disconnect();
        logger.info('🎉 Apagado completo');
        process.exit(0);
      } catch (error: unknown) {
        logger.error('❌ Error durante el apagado', { error: errorMessage(error) });
        process.exit(1);
      }
    };

    process.once('SIGTERM', () => void shutdown('SIGTERM'));
    process.once('SIGINT', () => void shutdown('SIGINT'));

    process.on('unhandledRejection', (reason: unknown) => {
      logger.error('❌ Unhandled Rejection', { message: errorMessage(reason), stack: errorStack(reason) });
      if (server.isProduction) {
        process.exit(1);
      }
    });
    process.on('uncaughtException', (error: unknown) => {
      logger.error('❌ Uncaught Exception', { message: errorMessage(error), stack: errorStack(error) });
      if (server.isProduction) {
        process.exit(1);
      }
    });
  }
}

// eslint-disable-next-line @typescript-eslint/no-namespace
namespace BaseServer {
  /** Lo que BaseServer necesita de la base: verificar y cerrar la conexión. */
  export interface DatabaseLike {
    sequelize: { authenticate(): Promise<unknown>; close(): Promise<void> };
  }

  export interface Options {
    serviceName: string;
    createApp: () => Express;
    database?: DatabaseLike | null;
    registerEventHandlers?: (bus: EventBus) => void;
    /** Por defecto publica audit.log.recorded. */
    auditSink?: AuditSink;
    startWorkers?: () => Promise<void>;
    stopWorkers?: () => Promise<void>;
    port?: number;
  }

  export type ResolvedOptions = Options & { database: DatabaseLike | null; port: number };
}

export = BaseServer;
