// services/notification-service/src/schemas/models/notification.model.ts
//
// Una fila por notificación y canal. IN_APP se muestra en la bandeja (read_at);
// EMAIL registra el resultado del envío (status / error_message).
//
// source_event_id + channel es UNIQUE: aunque un evento llegue dos veces, no se
// duplica la notificación (idempotencia a nivel de BD, además del bus).

import { DataTypes, type Model, type ModelStatic, type Sequelize } from 'sequelize';
import { CATEGORIES, STATUS, type Category, type Channel, type Status } from '#constants/domain-enums';

function defineNotification(sequelize: Sequelize): ModelStatic<defineNotification.Instance> {
  return sequelize.define<defineNotification.Instance>(
    'Notification',
    {
      notification_id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      user_id: { type: DataTypes.UUID, allowNull: false },
      channel: { type: DataTypes.STRING(20), allowNull: false },
      category: { type: DataTypes.STRING(30), allowNull: false, defaultValue: CATEGORIES.GENERAL },
      title: { type: DataTypes.STRING(150), allowNull: false },
      body: { type: DataTypes.TEXT, allowNull: false },
      data: { type: DataTypes.JSON, allowNull: true },
      status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: STATUS.PENDING },
      error_message: { type: DataTypes.STRING(500), allowNull: true },
      sent_at: { type: DataTypes.DATE, allowNull: true },
      read_at: { type: DataTypes.DATE, allowNull: true },
      source_event_id: { type: DataTypes.STRING(64), allowNull: true }
    },
    {
      tableName: 'notifications',
      indexes: [{ unique: true, fields: ['source_event_id', 'channel'] }]
    }
  );
}

// eslint-disable-next-line @typescript-eslint/no-namespace
namespace defineNotification {
  /** Las columnas, en snake_case. Desaparece al pasar a Prisma, que genera el suyo. */
  export interface Attributes {
    notification_id: string;
    user_id: string;
    channel: Channel;
    category: Category;
    title: string;
    body: string;
    data: unknown;
    status: Status;
    error_message: string | null;
    sent_at: Date | null;
    read_at: Date | null;
    source_event_id: string | null;
    // Con `underscored: true` las COLUMNAS son created_at/updated_at pero los ATRIBUTOS son
    // createdAt/updatedAt (verificado contra getAttributes()).
    createdAt?: Date;
    updatedAt?: Date;
  }

  export type CreationAttributes = Omit<Attributes, 'notification_id' | 'createdAt' | 'updatedAt'> & {
    notification_id?: string;
  };

  export type Instance = Model<Attributes, CreationAttributes> & Attributes;
}

export = defineNotification;
