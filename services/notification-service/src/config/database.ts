// services/notification-service/src/config/database.ts — config para sequelize-cli (ver .sequelizerc)
//
// sequelize-cli lo carga con `require`, por eso los scripts db:* corren vía tsx.
import './index';
import { buildCliConfig } from '@plantilla/shared/config/database.config';

export = buildCliConfig('notification');
