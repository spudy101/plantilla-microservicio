// packages/shared/src/events/event-envelope.ts
//
// Sobre ESTÁNDAR de todo evento que viaja por el bus. El payload es del dominio;
// el resto es metadata para trazabilidad e idempotencia.

import crypto from 'node:crypto';
import env from '../config/env';
import * as RequestContext from '../utils/request-context.util';

const { server } = env;

/** El payload de un evento: datos del dominio, serializables a JSON. */
export type EventPayload = Record<string, unknown>;

export interface EventEnvelope {
  /** uuid único → clave de idempotencia del consumidor. */
  eventId: string;
  /** 'iam.user.registered' (ver constants/events.ts). */
  type: string;
  /** 1 → subir si cambia el contrato de forma incompatible. */
  version: number;
  /** Servicio que lo publicó. */
  source: string;
  /** ISO 8601. */
  occurredAt: string;
  /** El del request que lo originó (traza de punta a punta). */
  correlationId: string;
  /** Usuario que disparó la acción, o null si fue el sistema. */
  actorId: string | null;
  payload: EventPayload;
}

export interface BuildEnvelopeOptions {
  version?: number;
  actorId?: string | null;
}

export const buildEnvelope = (type: string, payload: EventPayload, options: BuildEnvelopeOptions = {}): EventEnvelope => {
  const ctx = RequestContext.getSafe();
  return {
    eventId: crypto.randomUUID(),
    type,
    version: options.version ?? 1,
    source: server.serviceName,
    occurredAt: new Date().toISOString(),
    correlationId: ctx.correlationId,
    actorId: options.actorId ?? ctx.userId ?? null,
    payload
  };
};

/** Valida la forma mínima de un sobre recibido (los mensajes externos no son confiables). */
export const isValidEnvelope = (event: unknown): event is EventEnvelope => {
  if (!event || typeof event !== 'object') {
    return false;
  }
  const candidate = event as Partial<EventEnvelope>;
  return (
    typeof candidate.eventId === 'string' &&
    typeof candidate.type === 'string' &&
    typeof candidate.payload === 'object' &&
    candidate.payload !== null
  );
};
