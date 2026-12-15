// services/person-service/src/schemas/models/person.model.ts
//
// user_id referencia al usuario de iam-service SIN foreign key (otra BD/esquema):
// la consistencia se mantiene por eventos. Es UNIQUE → el handler de
// iam.user.registered es idempotente aunque el evento llegue dos veces.
//
// PII: national_id y phone cifrados (AES-GCM) + national_id_hash (HMAC) para búsqueda.

import { DataTypes, type Model, type ModelStatic, type Sequelize } from 'sequelize';

function definePerson(sequelize: Sequelize): ModelStatic<definePerson.Instance> {
  return sequelize.define<definePerson.Instance>(
    'Person',
    {
      person_id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      user_id: { type: DataTypes.UUID, allowNull: false, unique: true },
      first_name: { type: DataTypes.STRING(50), allowNull: false },
      last_name: { type: DataTypes.STRING(50), allowNull: false },
      national_id_encrypted: { type: DataTypes.TEXT, allowNull: true },
      national_id_hash: { type: DataTypes.STRING(64), allowNull: true, unique: true },
      phone_encrypted: { type: DataTypes.TEXT, allowNull: true },
      birth_date: { type: DataTypes.DATEONLY, allowNull: true }
    },
    { tableName: 'persons' }
  );
}

// eslint-disable-next-line @typescript-eslint/no-namespace
namespace definePerson {
  /** Las columnas, en snake_case. Desaparece al pasar a Prisma, que genera el suyo. */
  export interface Attributes {
    person_id: string;
    user_id: string;
    first_name: string;
    last_name: string;
    national_id_encrypted: string | null;
    national_id_hash: string | null;
    phone_encrypted: string | null;
    /** DATEONLY: Sequelize la devuelve como string 'AAAA-MM-DD'. */
    birth_date: string | null;
    // Con `underscored: true` las COLUMNAS son created_at/updated_at pero los ATRIBUTOS son
    // createdAt/updatedAt (verificado contra getAttributes()).
    createdAt?: Date;
    updatedAt?: Date;
  }

  export type CreationAttributes = Omit<Attributes, 'person_id' | 'createdAt' | 'updatedAt'> & { person_id?: string };

  export type Instance = Model<Attributes, CreationAttributes> & Attributes;
}

export = definePerson;
