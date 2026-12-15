// services/api-gateway/src/routing/route-table.ts
//
// Tabla de ruteo: prefijo → servicio. El path se reenvía SIN reescribir, así
// cada servicio expone exactamente las mismas rutas que ve el cliente.
//
// Para exponer un servicio nuevo: agregar su URL en config y sus prefijos acá.
// Las rutas `public` no exigen JWT en el gateway (el servicio igual decide).

const ROUTES = [
  {
    prefix: '/api/v1/auth',
    service: 'iam',
    public: ['POST /api/v1/auth/register', 'POST /api/v1/auth/login', 'POST /api/v1/auth/refresh']
  },
  { prefix: '/api/v1/admin/users', service: 'iam' },
  { prefix: '/api/v1/admin/roles', service: 'iam' },
  { prefix: '/api/v1/persons', service: 'person' },
  { prefix: '/api/v1/admin/persons', service: 'person' },
  { prefix: '/api/v1/notifications', service: 'notification' },
  { prefix: '/api/v1/admin/notifications', service: 'notification' },
  { prefix: '/api/v1/admin/audit-logs', service: 'audit' }
] as const satisfies readonly Route[];

interface Route {
  prefix: string;
  service: string;
  public?: readonly string[];
}

/** Los servicios a los que el gateway enruta. Sale de la tabla: no se declara aparte. */
export type ServiceName = (typeof ROUTES)[number]['service'];

/** Lo que resuelve una request: a qué servicio va y si el gateway le exige JWT. */
export interface ResolvedRoute {
  service: ServiceName;
  prefix: string;
  isPublic: boolean;
}

// Prefijo más largo primero: /api/v1/admin/users gana sobre un hipotético /api/v1/admin.
const SORTED: readonly Route[] = [...ROUTES].sort((a, b) => b.prefix.length - a.prefix.length);

const matchesPrefix = (routePath: string, prefix: string): boolean =>
  routePath === prefix || routePath.startsWith(`${prefix}/`);

/** @param routePath sin query string */
export const resolveRoute = (method: string, routePath: string): ResolvedRoute | null => {
  const route = SORTED.find(r => matchesPrefix(routePath, r.prefix));
  if (!route) {
    return null;
  }
  const normalized = routePath.length > 1 ? routePath.replace(/\/+$/, '') : routePath;
  return {
    service: route.service as ServiceName,
    prefix: route.prefix,
    isPublic: (route.public ?? []).includes(`${method.toUpperCase()} ${normalized}`)
  };
};

export { ROUTES };
