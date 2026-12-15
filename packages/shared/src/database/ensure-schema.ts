// packages/shared/src/database/ensure-schema.ts
//
// Crea el esquema del servicio si no existe. Se corre ANTES de `sequelize-cli
// db:migrate`, porque la tabla de tracking (SequelizeMeta) vive dentro del
// esquema y sequelize-cli la crea antes de la primera migración.

import { Sequelize, type Options } from 'sequelize';
import { buildDatabaseConfig } from '../config/database.config';

export const ensureSchema = async (defaultSchema: string): Promise<void> => {
  const { schema, ...options } = buildDatabaseConfig(defaultSchema);
  if (!schema) {
    return; // SQLite (tests): no hay esquemas
  }
  const sequelize = new Sequelize(options as Options);
  try {
    await sequelize.query(`CREATE SCHEMA IF NOT EXISTS "${schema.replaceAll('"', '')}"`);
  } finally {
    await sequelize.close();
  }
};
