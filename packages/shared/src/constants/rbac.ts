// packages/shared/src/constants/rbac.ts
//
// Matriz RBAC base (módulo × acción). Vive en shared porque TODOS los servicios
// la necesitan para autorizar con el claim `role` del JWT, sin llamar a iam.
//
// Para agregar un módulo: sumarlo a RBAC_MODULES y darle acciones en ROLE_PERMISSIONS.
// Detalle: docs/auth.md

export const ROLES = Object.freeze({
  ADMIN: 'ADMIN',
  OPERATOR: 'OPERATOR',
  CLIENT: 'CLIENT'
} as const);

export const RBAC_ACTIONS = Object.freeze({
  CREATE: 'create',
  READ: 'read',
  UPDATE: 'update',
  DELETE: 'delete'
} as const);

export const RBAC_MODULES = Object.freeze({
  USERS: 'users',
  ROLES: 'roles',
  PERSONS: 'persons',
  NOTIFICATIONS: 'notifications',
  AUDIT: 'audit'
} as const);

export type Role = (typeof ROLES)[keyof typeof ROLES];
export type RbacAction = (typeof RBAC_ACTIONS)[keyof typeof RBAC_ACTIONS];
export type RbacModule = (typeof RBAC_MODULES)[keyof typeof RBAC_MODULES];

/** Acciones permitidas por módulo. Un módulo ausente = ninguna acción. */
export type ModulePermissions = Partial<Record<RbacModule, readonly RbacAction[]>>;

const ALL: readonly RbacAction[] = Object.values(RBAC_ACTIONS);
const { READ, UPDATE } = RBAC_ACTIONS;

export const ROLE_PERMISSIONS: Readonly<Record<Role, ModulePermissions>> = Object.freeze({
  [ROLES.ADMIN]: {
    [RBAC_MODULES.USERS]: ALL,
    [RBAC_MODULES.ROLES]: [READ],
    [RBAC_MODULES.PERSONS]: ALL,
    [RBAC_MODULES.NOTIFICATIONS]: ALL,
    [RBAC_MODULES.AUDIT]: [READ]
  },
  [ROLES.OPERATOR]: {
    [RBAC_MODULES.USERS]: [READ],
    [RBAC_MODULES.PERSONS]: [READ, UPDATE],
    [RBAC_MODULES.NOTIFICATIONS]: [READ],
    [RBAC_MODULES.AUDIT]: [READ]
  },
  // El cliente solo opera sobre SUS propios recursos (endpoints /me), sin RBAC de módulo.
  [ROLES.CLIENT]: {}
});

/**
 * Recibe strings (vienen del claim `role` del JWT y de la route) y no los tipos estrechos: un rol
 * o un módulo desconocido simplemente no tiene permiso.
 */
export const hasPermission = (role: string, rbacModule: string, action: string): boolean =>
  Boolean(ROLE_PERMISSIONS[role as Role]?.[rbacModule as RbacModule]?.includes(action as RbacAction));
