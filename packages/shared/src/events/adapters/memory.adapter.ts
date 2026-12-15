// packages/shared/src/events/adapters/memory.adapter.ts
//
// Bus en memoria del proceso. Para tests y para correr varios "servicios" en un
// solo proceso. NO es durable: si el proceso muere, los eventos se pierden.

import { EventEmitter } from 'node:events';
import { errorMessage } from '../../utils/error-message.util';
import { logger } from '../../utils/logger.util';
import type { EventAdapter, OnMessage } from '../event-adapter';
import type { EventEnvelope } from '../event-envelope';

const CHANNEL = 'event';
// Compartido entre todas las instancias del proceso (simula un broker).
const emitter = new EventEmitter();
emitter.setMaxListeners(0);

type Listener = (envelope: EventEnvelope) => void;

class MemoryAdapter implements EventAdapter {
  #listener: Listener | null = null;

  // eslint-disable-next-line class-methods-use-this, require-await
  async publish(envelope: EventEnvelope): Promise<void> {
    // Asíncrono como un broker real: el publicador no espera a los consumidores.
    setImmediate(() => emitter.emit(CHANNEL, envelope));
  }

  // eslint-disable-next-line require-await
  async start(onMessage: OnMessage): Promise<void> {
    this.#listener = envelope => {
      Promise.resolve(onMessage(envelope)).catch((error: unknown) =>
        logger.error('Error procesando evento (memory bus)', { type: envelope.type, error: errorMessage(error) })
      );
    };
    emitter.on(CHANNEL, this.#listener);
  }

  // eslint-disable-next-line require-await
  async stop(): Promise<void> {
    if (this.#listener) {
      emitter.off(CHANNEL, this.#listener);
      this.#listener = null;
    }
  }
}

export = MemoryAdapter;
