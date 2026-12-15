// packages/shared/src/events/event-bus.ts
//
// Fachada única del bus de eventos. Los servicios NUNCA hablan con Redis/SNS
// directo: usan EventBus.get().publish(...) y .subscribe(...). El transporte se
// elige con EVENT_BUS_DRIVER (memory | redis-streams | sns-sqs).
//
//   // publicar (después de confirmar la transacción en BD)
//   await EventBus.get().publish(EVENT_TYPES.USER_REGISTERED, { userId, email });
//
//   // consumir (en src/events/index.ts del servicio)
//   EventBus.get().subscribe(EVENT_TYPES.USER_REGISTERED, PersonEventHandler.onUserRegistered);
//
// Garantías: entrega al menos una vez + idempotencia por eventId en el consumidor
// + correlationId propagado. Detalle y limitaciones: docs/events.md

import env from '../config/env';
import { errorMessage } from '../utils/error-message.util';
import { logger, sanitizeForLog } from '../utils/logger.util';
import * as RequestContext from '../utils/request-context.util';
import IdempotencyUtil from './idempotency.util';
import { buildEnvelope, isValidEnvelope, type BuildEnvelopeOptions, type EventEnvelope, type EventPayload } from './event-envelope';
import type { EventAdapter } from './event-adapter';
import MemoryAdapter from './adapters/memory.adapter';
import RedisStreamsAdapter from './adapters/redis-streams.adapter';
import SnsSqsAdapter from './adapters/sns-sqs.adapter';

const { events: eventsConfig, server, redis: redisConfig } = env;

/** Un handler de evento: recibe el payload y, si lo necesita, el sobre completo. */
export type EventHandler = (payload: EventPayload, event: EventEnvelope) => Promise<void> | void;

const createAdapter = (driver: string, serviceName: string): EventAdapter => {
  switch (driver) {
    case 'memory':
      return new MemoryAdapter();
    case 'redis-streams':
      if (!redisConfig.enabled) {
        logger.warn('EVENT_BUS_DRIVER=redis-streams pero REDIS_ENABLED=false → usando bus en memoria (eventos NO durables)');
        return new MemoryAdapter();
      }
      return new RedisStreamsAdapter({ streamName: eventsConfig.streamName, serviceName });
    case 'sns-sqs':
      return new SnsSqsAdapter({
        region: eventsConfig.awsRegion,
        topicArn: eventsConfig.snsTopicArn,
        queueUrl: eventsConfig.sqsQueueUrl,
        endpoint: eventsConfig.awsEndpoint
      });
    default:
      throw new Error(`EVENT_BUS_DRIVER desconocido: ${driver}`);
  }
};

export class EventBus {
  readonly #adapter: EventAdapter;
  readonly #serviceName: string;
  readonly #handlers = new Map<string, EventHandler[]>();
  #started = false;

  constructor({ driver = eventsConfig.driver, serviceName = server.serviceName, adapter = null }: EventBus.Options = {}) {
    this.#serviceName = serviceName;
    this.#adapter = adapter ?? createAdapter(driver, serviceName);
  }

  /**
   * Publica un evento. Lanza si el transporte falla: el caller decide si eso
   * aborta la operación o solo se loggea (ver publishSafe).
   * @returns el sobre publicado
   */
  async publish(type: string, payload: EventPayload, options: BuildEnvelopeOptions = {}): Promise<EventEnvelope> {
    const envelope = buildEnvelope(type, payload, options);
    await this.#adapter.publish(envelope);
    logger.debug(`Evento publicado ${type}`, { eventId: envelope.eventId });
    return envelope;
  }

  /**
   * Igual que publish pero nunca lanza: loggea el error. Para efectos secundarios
   * no críticos (p.ej. auditoría, notificaciones).
   */
  async publishSafe(type: string, payload: EventPayload, options: BuildEnvelopeOptions = {}): Promise<EventEnvelope | null> {
    try {
      return await this.publish(type, payload, options);
    } catch (error: unknown) {
      logger.error(`No se pudo publicar el evento ${type}`, {
        error: errorMessage(error),
        payload: sanitizeForLog(payload)
      });
      return null;
    }
  }

  /** Registra un handler. Llamar ANTES de start(). */
  subscribe(type: string, handler: EventHandler): this {
    const list = this.#handlers.get(type) ?? [];
    list.push(handler);
    this.#handlers.set(type, list);
    return this;
  }

  /** Empieza a consumir (solo si hay handlers registrados). */
  async start(): Promise<void> {
    if (this.#started || this.#handlers.size === 0) {
      return;
    }
    await this.#adapter.start(envelope => this.#dispatch(envelope));
    this.#started = true;
    logger.info(`Event bus escuchando: ${[...this.#handlers.keys()].join(', ')}`);
  }

  async stop(): Promise<void> {
    if (this.#started) {
      await this.#adapter.stop();
      this.#started = false;
    }
  }

  async #dispatch(event: EventEnvelope): Promise<void> {
    if (!isValidEnvelope(event)) {
      logger.warn('Evento con formato inválido descartado');
      return;
    }
    const handlers = this.#handlers.get(event.type);
    if (!handlers?.length) {
      return; // no le interesa a este servicio → se confirma igual
    }

    const isFirstTime = await IdempotencyUtil.claim(this.#serviceName, event.eventId);
    if (!isFirstTime) {
      logger.info(`Evento duplicado ignorado ${event.type}`, { eventId: event.eventId });
      return;
    }

    try {
      await RequestContext.runAsEvent(event, async () => {
        for (const handler of handlers) {
          await handler(event.payload, event);
        }
      });
    } catch (error: unknown) {
      // Se libera el reclamo para que el reintento del broker pueda procesarlo.
      await IdempotencyUtil.release(this.#serviceName, event.eventId);
      throw error;
    }
  }
}

// eslint-disable-next-line @typescript-eslint/no-namespace
export namespace EventBus {
  export interface Options {
    driver?: string;
    serviceName?: string;
    adapter?: EventAdapter | null;
  }
}

// ─── Singleton por proceso ────────────────────────────────────────────────────

let instance: EventBus | null = null;

/** Inicializa el bus del proceso (lo hace BaseServer). */
export const init = (options: EventBus.Options = {}): EventBus => {
  instance = new EventBus(options);
  return instance;
};

export const get = (): EventBus => {
  if (!instance) {
    instance = new EventBus();
  }
  return instance;
};

/** Solo para tests. */
export const reset = (): void => {
  instance = null;
};
