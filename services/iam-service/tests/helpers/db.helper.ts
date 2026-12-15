// Crea las tablas en SQLite y siembra los roles base.
import db from '../../src/schemas';
import { ROLES } from '@plantilla/shared/constants/rbac';

export const resetDatabase = async (): Promise<void> => {
  await db.sequelize.sync({ force: true });
  await db.models.Role.bulkCreate(Object.values(ROLES).map(code => ({ code, name: code, description: null, is_active: true })));
};

export { db };
