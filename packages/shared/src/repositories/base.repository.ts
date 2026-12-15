// packages/shared/src/repositories/base.repository.ts
//
// Base de TODOS los repositorios. A propósito **no** expone un CRUD genérico.
//
// Por qué (SOLID: L + I):
//   Una base con `update`/`delete`/`findAll(where)` públicos obliga a cada tabla a heredar
//   operaciones que puede no admitir —un rastro de auditoría es append-only y tendría que
//   sobreescribirlas para lanzar "no soportado": el hijo deja de poder reemplazar al padre—
//   y deja que un service escriba `repo.findAll({ status: { [Op.in]: [...] } })`, o sea, que la
//   lógica de negocio hable el idioma de Sequelize.
//
// Lo que sí da: los **bloques de construcción** (prefijo `_`, `protected`) para armar consultas,
// paginar y buscar. Cada repositorio declara encima de ellos sus propios métodos públicos, con
// nombre de negocio (`findActiveByNames`, `markSent`, `revokeAllForUser`).
//
//   class RoleRepository extends BaseRepository<Role> {
//     constructor() { super(models.Role); }
//     findByCode(code: string) { return this._findOne({ code, is_active: true }); }  // público: negocio
//   }
//
// Cambiar de ORM = reescribir esta clase y los repositorios. Ningún service se toca.

import { Op, type CreationAttributes, type Includeable, type Model, type ModelStatic, type WhereOptions } from 'sequelize';
import type PaginationHelper from '../utils/pagination.util';

const DEFAULT_SORT_FIELD = 'created_at';

/** Un WHERE ya expresado en columnas de la tabla (snake_case). */
type Criteria = Record<string, unknown>;

/** Opciones que se le pasan tal cual a Sequelize (incluye `transaction` si algún día hay). */
type PassThroughOptions = Record<string, unknown>;

class BaseRepository<M extends Model = Model> {
  protected readonly model: ModelStatic<M>;

  constructor(model: ModelStatic<M>) {
    this.model = model;
  }

  // ─── Lecturas (protegidas: las usa el propio repositorio) ──────────────────

  protected _findByPk(id: unknown, options: PassThroughOptions = {}): Promise<M | null> {
    return this.model.findOne({ where: { [this.model.primaryKeyAttribute]: id } as WhereOptions, ...options });
  }

  protected _findOne(criteria: Criteria, options: PassThroughOptions = {}): Promise<M | null> {
    return this.model.findOne({ where: criteria as WhereOptions, ...options });
  }

  protected _findAll(criteria: Criteria = {}, options: PassThroughOptions = {}): Promise<M[]> {
    return this.model.findAll({ where: criteria as WhereOptions, ...options });
  }

  protected _count(criteria: Criteria = {}, options: PassThroughOptions = {}): Promise<number> {
    return this.model.count({ where: criteria as WhereOptions, ...options });
  }

  protected async _exists(criteria: Criteria): Promise<boolean> {
    return (await this._count(criteria)) > 0;
  }

  // ─── Escrituras (protegidas) ──────────────────────────────────────────────

  protected _create(data: Criteria, options: PassThroughOptions = {}): Promise<M> {
    return this.model.create(data as CreationAttributes<M>, options);
  }

  /**
   * UPDATE ... WHERE. Devuelve cuántas filas cambiaron, no la instancia: así el service
   * recibe un dato y no un objeto del ORM del que podría seguir tirando (`row.update(...)`).
   */
  protected async _updateWhere(data: Criteria, criteria: Criteria, options: PassThroughOptions = {}): Promise<number> {
    const [affected] = await this.model.update(data, { where: criteria as WhereOptions, ...options });
    return affected;
  }

  /**
   * UPDATE por clave primaria.
   * @returns la fila ya actualizada, o null si no existía
   */
  protected async _updateByPk(id: unknown, data: Criteria, options: PassThroughOptions = {}): Promise<M | null> {
    const affected = await this._updateWhere(data, { [this.model.primaryKeyAttribute]: id }, options);
    return affected === 0 ? null : this._findByPk(id, options);
  }

  protected _destroyWhere(criteria: Criteria, options: PassThroughOptions = {}): Promise<number> {
    return this.model.destroy({ where: criteria as WhereOptions, ...options });
  }

  protected _bulkCreate(rows: Criteria[], options: PassThroughOptions = {}): Promise<M[]> {
    return this.model.bulkCreate(rows as CreationAttributes<M>[], options);
  }

  // ─── Paginación y búsqueda ────────────────────────────────────────────────

  /** Solo permite ordenar por columnas que existen en el modelo (el `sortBy` viene del query). */
  protected _safeSortBy(sortBy: string | undefined): string {
    return sortBy !== undefined && Object.keys(this.model.getAttributes()).includes(sortBy) ? sortBy : DEFAULT_SORT_FIELD;
  }

  /** WHERE con búsqueda parcial (iLike) sobre varios campos, combinada con el criterio base. */
  protected _searchWhere(criteria: Criteria, term?: string | null, fields: readonly string[] = []): WhereOptions {
    if (!term || fields.length === 0) {
      return { ...criteria } as WhereOptions;
    }
    return {
      [Op.and]: [criteria, { [Op.or]: fields.map(field => ({ [field]: { [Op.iLike]: `%${term}%` } })) }]
    } as WhereOptions;
  }

  /**
   * findAndCountAll paginado. El repositorio hijo decide el criterio y qué se busca;
   * acá solo se arma la consulta.
   *
   * @param criteria   WHERE ya en columnas de la tabla
   */
  protected _paginate(
    criteria: Criteria,
    pagination: BaseRepository.Pagination,
    options: BaseRepository.PaginateOptions = {}
  ): Promise<BaseRepository.Page<M>> {
    const { limit, offset, sortBy, order = 'DESC' } = pagination;
    const { search = {}, include, attributes, sortField } = options;

    return this.model.findAndCountAll({
      where: this._searchWhere(criteria, search.term, search.fields),
      limit,
      offset,
      order: [[sortField ?? this._safeSortBy(sortBy), order]],
      ...(include && { include }),
      ...(attributes && { attributes })
    });
  }
}

// eslint-disable-next-line @typescript-eslint/no-namespace
namespace BaseRepository {
  /** Lo que `_paginate` necesita de PaginationHelper.Params. */
  export type Pagination = Pick<PaginationHelper.Params, 'limit' | 'offset'> & {
    sortBy?: string;
    order?: PaginationHelper.Order;
  };

  export interface PaginateOptions {
    search?: { term?: string | null; fields?: readonly string[] };
    include?: Includeable[];
    attributes?: string[];
    /** Fuerza la columna de orden (ignora sortBy). */
    sortField?: string;
  }

  /** El contrato de todo listado: `{ rows, count }`. */
  export interface Page<Row> {
    rows: Row[];
    count: number;
  }
}

export = BaseRepository;
