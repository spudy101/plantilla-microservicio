// packages/shared/src/repositories/base.repository.js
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
// Lo que sí da: los **bloques de construcción** (prefijo `_`, de uso interno del repositorio)
// para armar consultas, paginar y buscar. Cada repositorio declara encima de ellos sus propios
// métodos públicos, con nombre de negocio (`findActiveByNames`, `markSent`, `revokeAllForUser`).
//
//   class RoleRepository extends BaseRepository {
//     constructor() { super(models.Role); }
//     findByCode(code) { return this._findOne({ code, is_active: true }); }   // público: negocio
//   }
//
// Cambiar de ORM = reescribir esta clase y los repositorios. Ningún service se toca.

const { Op } = require('sequelize');

const DEFAULT_SORT_FIELD = 'created_at';

class BaseRepository {
  /**
   * @param {import('sequelize').ModelStatic} model
   */
  constructor(model) {
    this.model = model;
  }

  // ─── Lecturas (protegidas: las usa el propio repositorio) ──────────────────

  /** @protected */
  _findByPk(id, options = {}) {
    return this.model.findOne({ where: { [this.model.primaryKeyAttribute]: id }, ...options });
  }

  /** @protected */
  _findOne(criteria, options = {}) {
    return this.model.findOne({ where: criteria, ...options });
  }

  /** @protected */
  _findAll(criteria = {}, options = {}) {
    return this.model.findAll({ where: criteria, ...options });
  }

  /** @protected */
  _count(criteria = {}, options = {}) {
    return this.model.count({ where: criteria, ...options });
  }

  /** @protected */
  async _exists(criteria) {
    return (await this._count(criteria)) > 0;
  }

  // ─── Escrituras (protegidas) ──────────────────────────────────────────────

  /** @protected */
  _create(data, options = {}) {
    return this.model.create(data, options);
  }

  /**
   * UPDATE ... WHERE. Devuelve cuántas filas cambiaron, no la instancia: así el service
   * recibe un dato y no un objeto del ORM del que podría seguir tirando (`row.update(...)`).
   * @protected
   * @returns {Promise<number>}
   */
  async _updateWhere(data, criteria, options = {}) {
    const [affected] = await this.model.update(data, { where: criteria, ...options });
    return affected;
  }

  /**
   * UPDATE por clave primaria.
   * @protected
   * @returns {Promise<Object|null>} la fila ya actualizada, o null si no existía
   */
  async _updateByPk(id, data, options = {}) {
    const affected = await this._updateWhere(data, { [this.model.primaryKeyAttribute]: id }, options);
    return affected === 0 ? null : this._findByPk(id, options);
  }

  /** @protected */
  _destroyWhere(criteria, options = {}) {
    return this.model.destroy({ where: criteria, ...options });
  }

  /** @protected */
  _bulkCreate(rows, options = {}) {
    return this.model.bulkCreate(rows, options);
  }

  // ─── Paginación y búsqueda ────────────────────────────────────────────────

  /**
   * Solo permite ordenar por columnas que existen en el modelo (el `sortBy` viene del query).
   * @protected
   */
  _safeSortBy(sortBy) {
    return Object.keys(this.model.rawAttributes).includes(sortBy) ? sortBy : DEFAULT_SORT_FIELD;
  }

  /**
   * WHERE con búsqueda parcial (iLike) sobre varios campos, combinada con el criterio base.
   * @protected
   */
  _searchWhere(criteria, term, fields = []) {
    if (!term || fields.length === 0) {
      return { ...criteria };
    }
    return { [Op.and]: [criteria, { [Op.or]: fields.map(field => ({ [field]: { [Op.iLike]: `%${term}%` } })) }] };
  }

  /**
   * findAndCountAll paginado. El repositorio hijo decide el criterio y qué se busca;
   * acá solo se arma la consulta.
   *
   * @protected
   * @param {Object} criteria                           - WHERE ya en columnas de la tabla
   * @param {{ limit: number, offset: number, sortBy?: string, order?: string }} pagination
   * @param {Object} [options]
   * @param {{ term?: string|null, fields?: string[] }} [options.search]
   * @param {Object[]} [options.include]
   * @param {string[]} [options.attributes]
   * @param {string}   [options.sortField]              - fuerza la columna de orden (ignora sortBy)
   * @returns {Promise<{ rows: Object[], count: number }>}
   */
  _paginate(criteria, pagination, options = {}) {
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

module.exports = BaseRepository;
