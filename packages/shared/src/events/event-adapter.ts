// packages/shared/src/events/event-adapter.ts
//
// El PUERTO del transporte de eventos. Solo tipos: no tiene código.
//
// Hay tres implementaciones reales (memoria, Redis Streams, SNS+SQS), así que el contrato
// explícito se paga solo: cambiar de transporte es escribir otro adaptador de esta interfaz y
// ningún service se entera (ver docs/events.md y .claude/CLAUDE.md).

import type { EventEnvelope } from './event-envelope';

/** Lo que el bus le pasa al adaptador: qué hacer con cada sobre que llega. */
export type OnMessage = (envelope: EventEnvelope) => Promise<void> | void;

export interface EventAdapter {
  /** Publica un sobre. Lanza si el transporte falla. */
  publish(envelope: EventEnvelope): Promise<void>;
  /** Empieza a consumir y entrega cada sobre a `onMessage`. */
  start(onMessage: OnMessage): Promise<void>;
  /** Deja de consumir y libera las conexiones propias del adaptador. */
  stop(): Promise<void>;
}
