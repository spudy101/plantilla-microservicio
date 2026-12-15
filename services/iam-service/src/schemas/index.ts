// services/iam-service/src/schemas/index.ts
//
// Capa de datos del servicio: conexión + modelos del esquema `iam`.
// Ningún otro servicio accede a estas tablas.
//
// Única puerta a los modelos: `createDatabase` los carga por nombre de archivo y los devuelve sin
// tipo concreto, así que el casteo a su instancia tipada se hace acá y no en cada repositorio.

import '../config';
import path from 'node:path';
import { createDatabase } from '@plantilla/shared/database/database.factory';
import { buildDatabaseConfig } from '@plantilla/shared/config/database.config';
import type defineRole from './models/role.model';
import type defineUser from './models/user.model';
import type defineUserSession from './models/user-session.model';

const database = createDatabase({
  config: buildDatabaseConfig('iam'),
  modelsDir: path.join(__dirname, 'models')
});

const db = {
  sequelize: database.sequelize,
  schema: database.schema,
  models: {
    Role: database.models.Role as unknown as defineRole.Static,
    User: database.models.User as unknown as defineUser.Static,
    UserSession: database.models.UserSession as unknown as defineUserSession.Static
  }
};

export = db;
