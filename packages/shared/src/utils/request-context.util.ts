// packages/shared/src/utils/request-context.util.ts
//
// AsyncLocalStorage propaga el contexto del request (correlationId, userId, ip…)
// por toda la cadena async, sin pasarlo como parámetro. También se usa al
// CONSUMIR un evento: el handler corre con el correlationId del evento original,
// así una acción se puede seguir de punta a punta entre servicios.

import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';

/** Lo que viaja por el contexto. Lo abre audit-context.middleware o uno de los runAs*. */
export interface Context {
  correlationId: string;
  userId?: string | null;
  sessionId?: string | null;
  ip?: string;
  userAgent?: string | null;
  method?: string | null;
  path?: string | null;
  /** Opcional: quien abre el contexto a mano (un test, un worker) puede no darlo; logAudit asume 'http'. */
  source?: string;
  eventId?: string;
}

/** Lo que `runAsEvent` necesita de un evento (no el sobre completo: solo esto). */
export interface EventLike {
  type: string;
  correlationId?: string | null;
  actorId?: string | null;
  eventId?: string;
}

const SHORT_ID_LENGTH = 8;
const storage = new AsyncLocalStorage<Context>();

const shortId = (): string => crypto.randomUUID().slice(0, SHORT_ID_LENGTH);

const buildInternalContext = (source: string, label: string, correlationId: string | null = null): Context => ({
  correlationId: correlationId ?? `${source}-${label}-${shortId()}`,
  userId: null,
  sessionId: null,
  ip: 'internal',
  userAgent: null,
  method: null,
  path: label,
  source
});

/** Corre fn dentro del contexto dado (lo llama audit-context.middleware). */
export const run = <T>(context: Context, fn: () => T): T => storage.run(context, fn);

/** El contexto actual, o undefined fuera de uno. */
export const get = (): Context | undefined => storage.getStore();

/** Contexto actual o uno sintético (nunca undefined). */
export const getSafe = (): Context => storage.getStore() ?? buildInternalContext('unknown', 'no-context');

/** Actualiza campos del contexto actual (p.ej. userId tras autenticar). */
export const assign = (fields: Partial<Context>): void => {
  const store = storage.getStore();
  if (store) {
    Object.assign(store, fields);
  }
};

/** Ejecuta un handler de evento heredando el correlationId del evento. */
export const runAsEvent = <T>(event: EventLike, fn: () => T): T =>
  storage.run(
    {
      ...buildInternalContext('event', event.type, event.correlationId ?? null),
      userId: event.actorId ?? null,
      eventId: event.eventId
    },
    fn
  );

/** Ejecuta un ciclo de worker/cron con su propio correlationId. */
export const runAsWorker = <T>(label: string, fn: () => T): T => storage.run(buildInternalContext('worker', label), fn);

/** Ejecuta un proceso de sistema (bootstrap, callbacks de infraestructura). */
export const runAsSystem = <T>(label: string, fn: () => T): T => storage.run(buildInternalContext('system', label), fn);
