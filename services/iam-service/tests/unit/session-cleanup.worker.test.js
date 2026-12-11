// El worker también recibe su repositorio por constructor: un ciclo se prueba sin base de datos.

const { SessionCleanupWorker } = require('#workers/session-cleanup.worker');

describe('SessionCleanupWorker.runOnce', () => {
  it('expira las sesiones vencidas con el corte de inactividad configurado', async () => {
    const sessions = { expireStale: jest.fn().mockResolvedValue(['s1', 's2']) };
    const worker = new SessionCleanupWorker({ sessionRepository: sessions, idleMinutes: 30 });

    const expired = await worker.runOnce();

    expect(expired).toBe(2);
    const [cutoff] = sessions.expireStale.mock.calls[0];
    expect(cutoff).toBeInstanceOf(Date);
    expect(cutoff.getTime()).toBeLessThan(Date.now());
  });

  it('nunca lanza: si la base falla, el ciclo devuelve 0 y el worker sigue vivo', async () => {
    const sessions = { expireStale: jest.fn().mockRejectedValue(new Error('base caída')) };
    const worker = new SessionCleanupWorker({ sessionRepository: sessions });

    await expect(worker.runOnce()).resolves.toBe(0);
  });
});
