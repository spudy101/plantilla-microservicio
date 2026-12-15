// packages/shared/src/index.ts
//
// Punto de entrada "barrel" para lo más usado. Para el resto, importar por ruta:
//   import AppError from '@plantilla/shared/utils/app-error.util';
//
// Preferir la importación por ruta en código de servicios (deja claro de qué
// capa viene cada cosa y evita cargar módulos que no se usan).

import BaseApp from './base/base.app';
import BaseServer from './base/base.server';
import AppError from './utils/app-error.util';
import ApiResponse from './utils/app-response.util';
import ServiceClient from './http/service-client.util';
import * as EventBus from './events/event-bus';
import { EVENT_TYPES } from './constants/events';
import { ROLES, RBAC_ACTIONS, RBAC_MODULES, ROLE_PERMISSIONS, hasPermission } from './constants/rbac';

const shared = {
  BaseApp,
  BaseServer,
  AppError,
  ApiResponse,
  EventBus,
  ServiceClient,
  EVENT_TYPES,
  ROLES,
  RBAC_ACTIONS,
  RBAC_MODULES,
  ROLE_PERMISSIONS,
  hasPermission
};

export = shared;
