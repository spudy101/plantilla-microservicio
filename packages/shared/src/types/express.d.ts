// packages/shared/src/types/express.d.ts
//
// Lo que los middlewares de shared agregan a `req` y a `res.locals`. Es la única forma de que
// `req.user` y `req.correlationId` existan para TypeScript sin que cada handler reciba un tipo
// propio (Express tipa los handlers con `Request`, y un handler que pidiera un tipo más estrecho
// no sería asignable).
//
// Declaración ambiente y autocontenida a propósito: así cualquier paquete que la incluya en su
// tsconfig la aplica, sin importar nada.

declare global {
  namespace Express {
    /** Lo que AuthMiddleware.authenticate deja en req.user al verificar el access token. */
    interface AuthUser {
      userId: string;
      sessionId: string;
      role: string;
    }

    /** El contexto del request que abre audit-context.middleware (AsyncLocalStorage). */
    interface AuditContext {
      correlationId: string;
      userId: string | null;
      sessionId: string | null;
      ip: string | undefined;
      userAgent: string | null;
      method: string | null;
      path: string | null;
      source: string;
      eventId?: string;
    }

    /** La acción de negocio que declara la route (AuditAction.declare). */
    interface DeclaredAuditAction {
      action: string;
      entityType: string | null;
    }

    interface Request {
      /** correlation.middleware. Presente en toda request que pase por BaseApp. */
      correlationId?: string;
      /** auth.middleware.authenticate. */
      user?: AuthUser;
      /** auth.middleware.internalOnly: qué servicio hizo la llamada interna. */
      sourceService?: string;
      /**
       * api-gateway: la entrada de la tabla de rutas que atendió la request. La forma se repite
       * acá (y no se importa) porque shared no puede depender de un servicio.
       */
      gatewayRoute?: { service: string; prefix: string; isPublic: boolean } | null;
    }

    /**
     * Lo que los middlewares dejan en `res.locals`. Express 4 tipa `locals` como
     * `Record<string, any>`, así que esto no lo restringe: está para poder anotarlo donde se lee.
     */
    interface ResponseLocals {
      auditAction?: DeclaredAuditAction;
      auditContext?: AuditContext;
    }
  }
}

export {};
