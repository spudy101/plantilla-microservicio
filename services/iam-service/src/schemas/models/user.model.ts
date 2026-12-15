// services/iam-service/src/schemas/models/user.model.ts
//
// Credenciales y estado de la cuenta. Los datos personales (nombre, documento,
// teléfono) NO viven acá: son de person-service.
//
// email: cifrado (AES-GCM) para mostrarlo + email_hash (HMAC) para buscar/unicidad.

import { DataTypes, type Model, type ModelStatic, type Sequelize } from 'sequelize';
import { USER_STATUS, type UserStatus } from '#constants/domain-enums';

function defineUser(sequelize: Sequelize): defineUser.Static {
  const User = sequelize.define<defineUser.Instance>(
    'User',
    {
      user_id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      email_encrypted: { type: DataTypes.TEXT, allowNull: false },
      email_hash: { type: DataTypes.STRING(64), allowNull: false, unique: true },
      password_hash: { type: DataTypes.STRING(100), allowNull: false },
      role_id: { type: DataTypes.UUID, allowNull: false },
      status: {
        type: DataTypes.STRING(20),
        allowNull: false,
        defaultValue: USER_STATUS.ACTIVE,
        validate: { isIn: [Object.values(USER_STATUS)] }
      },
      failed_login_attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      locked_until: { type: DataTypes.DATE, allowNull: true },
      last_login_at: { type: DataTypes.DATE, allowNull: true }
    },
    {
      tableName: 'users',
      defaultScope: { attributes: { exclude: ['password_hash'] } },
      scopes: { withPassword: { attributes: { include: ['password_hash'] } } }
    }
  ) as defineUser.Static;

  User.associate = models => {
    User.belongsTo(models.Role, { foreignKey: 'role_id', as: 'role' });
    User.hasMany(models.UserSession, { foreignKey: 'user_id', as: 'sessions' });
  };

  User.STATUS = USER_STATUS;
  return User;
}

// eslint-disable-next-line @typescript-eslint/no-namespace
namespace defineUser {
  export interface Attributes {
    user_id: string;
    email_encrypted: string;
    email_hash: string;
    /** El defaultScope lo EXCLUYE: solo viene con el scope `withPassword`. */
    password_hash: string;
    role_id: string;
    status: UserStatus;
    failed_login_attempts: number;
    locked_until: Date | null;
    last_login_at: Date | null;
    createdAt?: Date;
    updatedAt?: Date;
    /** Llega con el `include` del rol (ROLE_INCLUDE del repositorio). */
    role?: { role_id: string; code: string; name: string };
  }

  export type CreationAttributes = Omit<
    Attributes,
    'user_id' | 'status' | 'failed_login_attempts' | 'locked_until' | 'last_login_at' | 'createdAt' | 'updatedAt' | 'role'
  > & { user_id?: string; status?: UserStatus };

  export type Instance = Model<Attributes, CreationAttributes> & Attributes;

  export type Static = ModelStatic<Instance> & {
    associate: (models: { Role: ModelStatic<Model>; UserSession: ModelStatic<Model> }) => void;
    STATUS: typeof USER_STATUS;
  };
}

export = defineUser;
