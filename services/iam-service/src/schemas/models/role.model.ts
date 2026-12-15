// services/iam-service/src/schemas/models/role.model.ts
import { DataTypes, type Model, type ModelStatic, type Sequelize } from 'sequelize';

function defineRole(sequelize: Sequelize): defineRole.Static {
  const Role = sequelize.define<defineRole.Instance>(
    'Role',
    {
      role_id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      code: { type: DataTypes.STRING(30), allowNull: false, unique: true }, // ROLES.* de shared/constants/rbac
      name: { type: DataTypes.STRING(60), allowNull: false },
      description: { type: DataTypes.STRING(255), allowNull: true },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
    },
    { tableName: 'roles' }
  ) as defineRole.Static;

  Role.associate = models => {
    Role.hasMany(models.User, { foreignKey: 'role_id', as: 'users' });
  };

  return Role;
}

// eslint-disable-next-line @typescript-eslint/no-namespace
namespace defineRole {
  export interface Attributes {
    role_id: string;
    code: string;
    name: string;
    description: string | null;
    is_active: boolean;
    // Con `underscored: true` el ATRIBUTO es createdAt/updatedAt (la columna, created_at).
    createdAt?: Date;
    updatedAt?: Date;
  }

  export type CreationAttributes = Omit<Attributes, 'role_id' | 'createdAt' | 'updatedAt'> & { role_id?: string };
  export type Instance = Model<Attributes, CreationAttributes> & Attributes;

  /** El modelo más el `associate` que corre la segunda pasada de `createDatabase`. */
  export type Static = ModelStatic<Instance> & {
    associate: (models: { User: ModelStatic<Model> }) => void;
  };
}

export = defineRole;
