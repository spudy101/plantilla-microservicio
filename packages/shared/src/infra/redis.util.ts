// packages/shared/src/infra/redis.util.ts
//
// Cliente Redis OPCIONAL. Si Redis no está (o REDIS_ENABLED=false) el servicio
// sigue funcionando: los consumidores deben chequear isAvailable() y caer a su
// fallback (memoria / BD). Igual que en plantilla-base.

import Redis from 'ioredis';
import env from '../config/env';
import { errorMessage } from '../utils/error-message.util';
import { logger } from '../utils/logger.util';

const { redis: redisConfig } = env;

const CONNECT_TIMEOUT_MS = 5000;
const MAX_RETRY_DELAY_MS = 5000;
const RETRY_STEP_MS = 200;

class RedisClient {
  #client: Redis | null = null;
  #available = false;

  async connect(): Promise<void> {
    if (!redisConfig.enabled) {
      logger.info('Redis deshabilitado (REDIS_ENABLED=false)');
      return;
    }
    if (this.#client) {
      return;
    }

    this.#client = this.createConnection();
    this.#client.on('ready', () => {
      this.#available = true;
      logger.info('Redis listo');
    });
    this.#client.on('end', () => {
      this.#available = false;
    });
    this.#client.on('error', (error: unknown) => {
      if (this.#available) {
        logger.warn('Redis no disponible — usando fallback', { error: errorMessage(error) });
      }
      this.#available = false;
    });

    try {
      await this.#client.connect();
      this.#available = true;
    } catch (error: unknown) {
      logger.warn('No se pudo conectar a Redis — arrancando sin Redis', { error: errorMessage(error) });
      this.#available = false;
    }
  }

  /** Crea una conexión NUEVA (los consumidores bloqueantes como XREADGROUP necesitan la suya). */
  // eslint-disable-next-line class-methods-use-this
  createConnection(): Redis {
    return new Redis({
      host: redisConfig.host,
      port: redisConfig.port,
      password: redisConfig.password,
      ...(redisConfig.tls && { tls: {} }),
      lazyConnect: true,
      connectTimeout: CONNECT_TIMEOUT_MS,
      maxRetriesPerRequest: 1,
      retryStrategy: times => Math.min(times * RETRY_STEP_MS, MAX_RETRY_DELAY_MS)
    });
  }

  isAvailable(): boolean {
    return this.#available;
  }

  getClient(): Redis | null {
    return this.#available ? this.#client : null;
  }

  async disconnect(): Promise<void> {
    const client = this.#client;
    if (client) {
      await client.quit().catch(() => client.disconnect());
      this.#client = null;
      this.#available = false;
    }
  }
}

export = new RedisClient();
