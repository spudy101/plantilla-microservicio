// services/audit-service/src/schemas/models/audit-log.model.ts
//
// Rastro de auditoría APPEND-ONLY de todo el sistema. Nunca se actualiza ni se
// borra desde la aplicación (el repositorio no expone update/delete).
// event_id UNIQUE → un audit.log.recorded reentregado no se duplica.

import { DataTypes, type Model, type ModelStatic, type Sequelize } from 'sequelize';

function defineAuditLog(sequelize: Sequelize): ModelStatic<defineAuditLog.Instance> {
  return sequelize.define<defineAuditLog.Instance>(
    'AuditLog',
    {
      audit_id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      event_id: { type: DataTypes.STRING(64), allowNull: true, unique: true },
      action: { type: DataTypes.STRING(100), allowNull: false },
      actor_id: { type: DataTypes.STRING(64), allowNull: true },
      session_id: { type: DataTypes.STRING(64), allowNull: true },
      service: { type: DataTypes.STRING(60), allowNull: false },
      outcome: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'success' },
      entity_type: { type: DataTypes.STRING(60), allowNull: true },
      entity_id: { type: DataTypes.STRING(64), allowNull: true },
      http_status: { type: DataTypes.INTEGER, allowNull: true },
      error_code: { type: DataTypes.STRING(60), allowNull: true },
      error_message: { type: DataTypes.STRING(500), allowNull: true },
      details: { type: DataTypes.JSON, allowNull: true },
      correlation_id: { type: DataTypes.STRING(128), allowNull: true },
      ip: { type: DataTypes.STRING(64), allowNull: true },
      user_agent: { type: DataTypes.STRING(500), allowNull: true },
      method: { type: DataTypes.STRING(10), allowNull: true },
      path: { type: DataTypes.STRING(500), allowNull: true },
      source: { type: DataTypes.STRING(20), allowNull: true },
      occurred_at: { type: DataTypes.DATE, allowNull: false }
    },
    { tableName: 'audit_logs', updatedAt: false }
  );
}

// eslint-disable-next-line @typescript-eslint/no-namespace
namespace defineAuditLog {
  /**
   * Las columnas, en snake_case: es lo que devuelve el repositorio y lo que el DTO traduce a
   * camelCase. Se escribe a mano a propósito — son 20 columnas y el tipo desaparece al pasar a
   * Prisma, que genera el suyo (ver docs/typescript.md).
   */
  export interface Attributes {
    audit_id: string;
    event_id: string | null;
    action: string;
    actor_id: string | null;
    session_id: string | null;
    service: string;
    outcome: string;
    entity_type: string | null;
    entity_id: string | null;
    http_status: number | null;
    error_code: string | null;
    error_message: string | null;
    details: unknown;
    correlation_id: string | null;
    ip: string | null;
    user_agent: string | null;
    method: string | null;
    path: string | null;
    source: string | null;
    occurred_at: Date;
    // Con `underscored: true` la COLUMNA es created_at pero el ATRIBUTO es createdAt (verificado
    // contra el modelo: getAttributes() no trae created_at). updatedAt no existe: updatedAt: false.
    createdAt?: Date;
  }

  /** Lo que se puede pasar a `create`: el id y created_at los pone la base. */
  export type CreationAttributes = Omit<Attributes, 'audit_id' | 'createdAt'> & { audit_id?: string };

  export type Instance = Model<Attributes, CreationAttributes> & Attributes;
}

export = defineAuditLog;
