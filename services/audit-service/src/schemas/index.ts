// services/audit-service/src/schemas/index.ts — conexión + modelos del esquema `audit`
//
// Única puerta a los modelos: `createDatabase` los carga por nombre de archivo y los devuelve sin
// tipo concreto, así que el casteo a su instancia tipada se hace acá y no en cada repositorio.

import '../config';
import path from 'node:path';
import type { ModelStatic } from 'sequelize';
import { createDatabase } from '@plantilla/shared/database/database.factory';
import { buildDatabaseConfig } from '@plantilla/shared/config/database.config';
import type defineAuditLog from './models/audit-log.model';

const database = createDatabase({
  config: buildDatabaseConfig('audit'),
  modelsDir: path.join(__dirname, 'models')
});

const db = {
  sequelize: database.sequelize,
  schema: database.schema,
  models: {
    AuditLog: database.models.AuditLog as unknown as ModelStatic<defineAuditLog.Instance>
  }
};

export = db;
