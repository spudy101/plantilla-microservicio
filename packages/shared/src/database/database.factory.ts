// packages/shared/src/database/database.factory.ts
//
// Crea la conexión Sequelize de un servicio y carga sus modelos (*.model.ts) desde una carpeta.
// Cada servicio expone el resultado en src/schemas/index.ts:
//
//   const db = createDatabase({ config: buildDatabaseConfig('iam'), modelsDir: path.join(__dirname, 'models') });
//   export = db;   // → { sequelize, models, schema }

import fs from 'node:fs';
import path from 'node:path';
import { Sequelize, type Model, type ModelStatic, type Options } from 'sequelize';
import type { DatabaseConfig } from '../config/database.config';

// Se aceptan las dos extensiones: en desarrollo y en los tests se cargan las fuentes `.ts`
// (tsx / ts-jest), y desde `dist/` los `.js` compilados.
const MODEL_SUFFIXES = ['.model.ts', '.model.js'] as const;

/** Un modelo con el `associate(models)` opcional que usa la segunda pasada. */
type ModelWithAssociate = ModelStatic<Model> & {
  associate?: (models: Record<string, ModelStatic<Model>>) => void;
};

/** La factory que exporta cada `*.model.ts`. */
type DefineModel = (sequelize: Sequelize) => ModelWithAssociate;

export interface Database {
  sequelize: Sequelize;
  models: Record<string, ModelWithAssociate>;
  schema: string | null;
}

export const createDatabase = ({ config, modelsDir }: { config: DatabaseConfig; modelsDir: string }): Database => {
  const { schema, ...options } = config;
  const sequelize = new Sequelize(options as Options);

  const models: Record<string, ModelWithAssociate> = {};
  const files = fs
    .readdirSync(modelsDir)
    .filter(file => MODEL_SUFFIXES.some(suffix => file.endsWith(suffix)) && !file.endsWith('.d.ts'))
    .sort();

  for (const file of files) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const defineModel = require(path.join(modelsDir, file)) as DefineModel;
    const model = defineModel(sequelize);
    models[model.name] = model;
  }

  for (const model of Object.values(models)) {
    if (typeof model.associate === 'function') {
      model.associate(models);
    }
  }

  return { sequelize, models, schema: schema ?? null };
};
