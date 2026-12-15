// packages/shared/src/events/adapters/redis-streams.adapter.ts
//
// Bus durable sobre Redis Streams (local / dev / ambientes sin AWS).
//
//   - Un stream único (EVENT_STREAM_NAME) con todos los eventos.
//   - Un consumer group POR SERVICIO: cada servicio recibe todos los eventos una
//     vez, y sus réplicas se reparten el trabajo.
//   - ACK solo si el handler terminó bien. Si falla, el mensaje queda pendiente y
//     se reintenta con XAUTOCLAIM. Tras MAX_ATTEMPTS va al stream `<stream>:dlq`.

import os from 'node:os';
import type { Redis } from 'ioredis';
import redisClient from '../../infra/redis.util';
import { errorMessage } from '../../utils/error-message.util';
import { logger } from '../../utils/logger.util';
import type { EventAdapter, OnMessage } from '../event-adapter';
import type { EventEnvelope } from '../event-envelope';

const BLOCK_MS = 5000;
const BATCH_SIZE = 10;
const MAX_STREAM_LENGTH = 100000;
const RECLAIM_IDLE_MS = 60000;
const RECLAIM_EVERY_MS = 30000;
const MAX_ATTEMPTS = 5;
const ATTEMPTS_TTL_SECONDS = 86400;
const ERROR_BACKOFF_MS = 2000;

/** Una entrada de stream: [id, [campo, valor, campo, valor…]]. */
type StreamEntry = [string, string[]];
/** Lo que devuelve XREADGROUP: [[nombreDelStream, entradas]]. */
type ReadGroupResult = [string, StreamEntry[]][] | null;

const sleep = (ms: number): Promise<void> =>
  new Promise(resolve => {
    setTimeout(resolve, ms);
  });

class RedisStreamsAdapter implements EventAdapter {
  readonly #stream: string;
  readonly #group: string;
  readonly #consumer: string;
  #reader: Redis | null = null;
  #running = false;
  #reclaimTimer: NodeJS.Timeout | null = null;
  #onMessage: OnMessage | null = null;

  constructor({ streamName, serviceName }: { streamName: string; serviceName: string }) {
    this.#stream = streamName;
    this.#group = serviceName;
    this.#consumer = `${serviceName}-${os.hostname()}-${process.pid}`;
  }

  async publish(envelope: EventEnvelope): Promise<void> {
    const client = redisClient.getClient();
    if (!client) {
      throw new Error('Redis no disponible: no se pudo publicar el evento');
    }
    await client.xadd(this.#stream, 'MAXLEN', '~', String(MAX_STREAM_LENGTH), '*', 'event', JSON.stringify(envelope));
  }

  async start(onMessage: OnMessage): Promise<void> {
    this.#onMessage = onMessage;
    const reader = redisClient.createConnection();
    this.#reader = reader;
    await reader.connect();

    try {
      await reader.xgroup('CREATE', this.#stream, this.#group, '$', 'MKSTREAM');
    } catch (error: unknown) {
      if (!errorMessage(error).includes('BUSYGROUP')) {
        throw error;
      }
    }

    this.#running = true;
    void this.#loop();
    this.#reclaimTimer = setInterval(() => {
      this.#reclaim().catch((error: unknown) => logger.warn('Error en reclaim de eventos', { error: errorMessage(error) }));
    }, RECLAIM_EVERY_MS);
    this.#reclaimTimer.unref();

    logger.info(`Consumiendo eventos de "${this.#stream}" como grupo "${this.#group}"`);
  }

  async stop(): Promise<void> {
    this.#running = false;
    if (this.#reclaimTimer) {
      clearInterval(this.#reclaimTimer);
      this.#reclaimTimer = null;
    }
    if (this.#reader) {
      this.#reader.disconnect();
      this.#reader = null;
    }
    await sleep(0);
  }

  // ─── Private ────────────────────────────────────────────────────────────────

  async #loop(): Promise<void> {
    while (this.#running) {
      try {
        const reader = this.#reader;
        if (!reader) {
          break;
        }
        const result = (await reader.xreadgroup(
          'GROUP',
          this.#group,
          this.#consumer,
          'COUNT',
          BATCH_SIZE,
          'BLOCK',
          BLOCK_MS,
          'STREAMS',
          this.#stream,
          '>'
        )) as ReadGroupResult;
        if (result) {
          const [first] = result;
          for (const [id, fields] of first?.[1] ?? []) {
            await this.#handle(id, fields);
          }
        }
      } catch (error: unknown) {
        if (!this.#running) {
          break;
        }
        logger.error('Error leyendo el stream de eventos', { error: errorMessage(error) });
        await sleep(ERROR_BACKOFF_MS);
      }
    }
  }

  async #reclaim(): Promise<void> {
    const reader = this.#reader;
    if (!reader) {
      return;
    }
    const [, entries] = (await reader.xautoclaim(
      this.#stream,
      this.#group,
      this.#consumer,
      RECLAIM_IDLE_MS,
      '0-0',
      'COUNT',
      BATCH_SIZE
    )) as [string, StreamEntry[]];
    for (const [id, fields] of entries ?? []) {
      if (fields) {
        await this.#handle(id, fields);
      }
    }
  }

  async #handle(id: string, fields: string[]): Promise<void> {
    const raw = fields[fields.indexOf('event') + 1];
    let envelope: EventEnvelope | null = null;
    try {
      envelope = JSON.parse(String(raw)) as EventEnvelope;
      await this.#onMessage?.(envelope);
      await this.#reader?.xack(this.#stream, this.#group, id);
    } catch (error: unknown) {
      await this.#registerFailure(id, raw, envelope, error);
    }
  }

  async #registerFailure(id: string, raw: string | undefined, envelope: EventEnvelope | null, error: unknown): Promise<void> {
    const reader = this.#reader;
    if (!reader) {
      return;
    }
    const attemptsKey = `events:attempts:${this.#group}:${id}`;
    const attempts = await reader.incr(attemptsKey);
    await reader.expire(attemptsKey, ATTEMPTS_TTL_SECONDS);

    logger.error('Falló el procesamiento de un evento', { id, type: envelope?.type, attempts, error: errorMessage(error) });

    if (attempts >= MAX_ATTEMPTS) {
      await reader.xadd(`${this.#stream}:dlq`, '*', 'event', raw ?? '', 'group', this.#group, 'error', errorMessage(error));
      await reader.xack(this.#stream, this.#group, id);
      await reader.del(attemptsKey);
      logger.error('Evento enviado a la dead-letter queue', { id, type: envelope?.type });
    }
  }
}

export = RedisStreamsAdapter;
