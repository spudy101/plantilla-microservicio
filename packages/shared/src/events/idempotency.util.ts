// packages/shared/src/events/idempotency.util.ts
//
// Los brokers garantizan entrega "al menos una vez": el mismo evento puede llegar
// dos veces (reintento, redelivery de SQS, reclaim de Redis Streams). Antes de
// procesar, el consumidor "reclama" el eventId; si ya estaba reclamado, lo salta.
//
// Redis (SET NX con TTL) si está disponible; si no, memoria (por proceso).
// Para efectos críticos (cobros, etc.) usar además una restricción UNIQUE en BD.

import redisClient from '../infra/redis.util';

const KEY_PREFIX = 'events:processed:';
const TTL_SECONDS = 7 * 24 * 60 * 60; // 7 días
const MEMORY_MAX_ENTRIES = 10000;

const memory = new Set<string>();

class IdempotencyUtil {
  /**
   * @param consumer nombre del servicio consumidor
   * @returns true si es la primera vez (procesar), false si es duplicado
   */
  static async claim(consumer: string, eventId: string): Promise<boolean> {
    const key = `${KEY_PREFIX}${consumer}:${eventId}`;
    const client = redisClient.getClient();
    if (client) {
      const result = await client.set(key, '1', 'EX', TTL_SECONDS, 'NX');
      return result === 'OK';
    }
    if (memory.has(key)) {
      return false;
    }
    if (memory.size >= MEMORY_MAX_ENTRIES) {
      const oldest = memory.values().next().value;
      if (oldest !== undefined) {
        memory.delete(oldest);
      }
    }
    memory.add(key);
    return true;
  }

  /** Libera el reclamo para que un reintento pueda volver a procesarlo. */
  static async release(consumer: string, eventId: string): Promise<void> {
    const key = `${KEY_PREFIX}${consumer}:${eventId}`;
    const client = redisClient.getClient();
    if (client) {
      await client.del(key);
      return;
    }
    memory.delete(key);
  }
}

export = IdempotencyUtil;
