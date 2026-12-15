// services/iam-service/src/schemas/models/user-session.model.ts
//
// Una fila por login. refresh_token_hash = sha256(jti del refresh vigente):
// al rotar se reemplaza; si llega un refresh con otro jti → reuse attack.

import { DataTypes, type Model, type ModelStatic, type Sequelize } from 'sequelize';
import { SESSION_STATUS, type RevokeReason, type SessionStatus } from '#constants/domain-enums';

function defineUserSession(sequelize: Sequelize): defineUserSession.Static {
  const UserSession = sequelize.define<defineUserSession.Instance>(
    'UserSession',
    {
      session_id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      user_id: { type: DataTypes.UUID, allowNull: false },
      refresh_token_hash: { type: DataTypes.STRING(64), allowNull: false },
      status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: SESSION_STATUS.ACTIVE },
      ip_address: { type: DataTypes.STRING(64), allowNull: true },
      user_agent: { type: DataTypes.STRING(500), allowNull: true },
      last_activity_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      expires_at: { type: DataTypes.DATE, allowNull: false },
      revoked_at: { type: DataTypes.DATE, allowNull: true },
      revoked_reason: { type: DataTypes.STRING(50), allowNull: true }
    },
    { tableName: 'user_sessions' }
  ) as defineUserSession.Static;

  UserSession.associate = models => {
    UserSession.belongsTo(models.User, { foreignKey: 'user_id', as: 'user' });
  };

  UserSession.STATUS = SESSION_STATUS;
  return UserSession;
}

// eslint-disable-next-line @typescript-eslint/no-namespace
namespace defineUserSession {
  export interface Attributes {
    session_id: string;
    user_id: string;
    refresh_token_hash: string;
    status: SessionStatus;
    ip_address: string | null;
    user_agent: string | null;
    last_activity_at: Date;
    expires_at: Date;
    revoked_at: Date | null;
    revoked_reason: RevokeReason | null;
    createdAt?: Date;
    updatedAt?: Date;
  }

  export type CreationAttributes = Omit<
    Attributes,
    'session_id' | 'status' | 'last_activity_at' | 'revoked_at' | 'revoked_reason' | 'createdAt' | 'updatedAt'
  > & { session_id?: string; status?: SessionStatus; last_activity_at?: Date };

  export type Instance = Model<Attributes, CreationAttributes> & Attributes;

  export type Static = ModelStatic<Instance> & {
    associate: (models: { User: ModelStatic<Model> }) => void;
    STATUS: typeof SESSION_STATUS;
  };
}

export = defineUserSession;
