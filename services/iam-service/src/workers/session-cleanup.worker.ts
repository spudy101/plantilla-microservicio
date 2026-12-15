// services/iam-service/src/workers/session-cleanup.worker.ts
//
// Expira sesiones vencidas (tope absoluto o inactividad) cada N minutos.
// Con varias réplicas corre en todas; es idempotente (UPDATE ... WHERE ACTIVE).

import * as RequestContext from '@plantilla/shared/utils/request-context.util';
import { errorMessage } from '@plantilla/shared/utils/error-message.util';
import { logger, logAudit } from '@plantilla/shared/utils/logger.util';
import config from '#config/index';
import sessionRepository from '#schemas/repositories/user-session.repository';

const MS_PER_MINUTE = 60000;

class SessionCleanupWorker {
  #timer: NodeJS.Timeout | null = null;
  private readonly sessions: SessionCleanupWorker.SessionRepositoryPort;
  private readonly idleMinutes: number;

  constructor(deps: SessionCleanupWorker.Deps = {}) {
    this.sessions = deps.sessionRepository ?? sessionRepository;
    this.idleMinutes = deps.idleMinutes ?? config.auth.sessionIdleMinutes;
  }

  start(): void {
    if (!config.workers.enabled || this.#timer) {
      return;
    }
    this.#timer = setInterval(() => void this.runOnce(), config.workers.sessionCleanupEveryMinutes * MS_PER_MINUTE);
    this.#timer.unref();
    logger.info('✅ SessionCleanupWorker iniciado');
  }

  stop(): void {
    if (this.#timer) {
      clearInterval(this.#timer);
      this.#timer = null;
    }
  }

  /** Un ciclo (exportado para tests). Nunca lanza. */
  runOnce(): Promise<number> {
    return RequestContext.runAsWorker('iam.session-cleanup', async () => {
      try {
        const idleCutoff = new Date(Date.now() - this.idleMinutes * MS_PER_MINUTE);
        const expired = await this.sessions.expireStale(idleCutoff);
        if (expired.length) {
          logAudit('SESSIONS_EXPIRED', 'system', { count: expired.length }, { entityType: 'UserSession' });
        }
        return expired.length;
      } catch (error: unknown) {
        logger.error('Falló el ciclo de limpieza de sesiones', { error: errorMessage(error) });
        return 0;
      }
    });
  }
}

// eslint-disable-next-line @typescript-eslint/no-namespace
namespace SessionCleanupWorker {
  /** Contrato mínimo: solo `expireStale` (SOLID: I). */
  export type SessionRepositoryPort = Pick<typeof sessionRepository, 'expireStale'>;

  export interface Deps {
    sessionRepository?: SessionRepositoryPort;
    idleMinutes?: number;
  }
}

const sessionCleanupWorker = Object.assign(new SessionCleanupWorker(), { SessionCleanupWorker });

export = sessionCleanupWorker;
