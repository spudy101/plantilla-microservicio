// services/person-service/src/schemas/repositories/person.repository.js
//
// Único lugar que habla Sequelize y, además, el único que conoce el FORMATO AT-REST de la
// PII: qué columna va cifrada (AES-GCM) y cuál lleva el hash determinístico para buscar.
//
// Por qué acá y no en el service (SOLID: D + S): cifrar es parte de cómo se guarda, no de
// la regla de negocio. El service dice "este documento ya está tomado" y "guardá estos
// datos"; que por debajo sean `national_id_encrypted` + `national_id_hash` es un detalle de
// persistencia. Si mañana el cifrado lo hace la base o un KMS, cambia este archivo y nada más.

const BaseRepository = require('@plantilla/shared/repositories/base.repository');
const EncryptionUtil = require('@plantilla/shared/utils/encryption.util');
const HashUtil = require('@plantilla/shared/utils/hash.util');
const { models } = require('#schemas');

const SEARCH_FIELDS = ['first_name', 'last_name'];

/**
 * Dominio (camelCase, en claro) → columnas (snake_case, cifradas donde corresponde).
 * Solo incluye lo que vino: `undefined` significa "no tocar este campo".
 */
const toColumns = ({ firstName, lastName, nationalId, phone, birthDate }) => {
  const columns = {};
  if (firstName !== undefined) {
    columns.first_name = firstName;
  }
  if (lastName !== undefined) {
    columns.last_name = lastName;
  }
  if (nationalId !== undefined) {
    columns.national_id_encrypted = nationalId ? EncryptionUtil.encrypt(nationalId) : null;
    columns.national_id_hash = nationalId ? HashUtil.hashForSearch(nationalId) : null;
  }
  if (phone !== undefined) {
    columns.phone_encrypted = phone ? EncryptionUtil.encrypt(phone) : null;
  }
  if (birthDate !== undefined) {
    columns.birth_date = birthDate;
  }
  return columns;
};

class PersonRepository extends BaseRepository {
  constructor() {
    super(models.Person);
  }

  // ─── Lecturas ─────────────────────────────────────────────────────────────

  findById(personId) {
    return this._findByPk(personId);
  }

  findByUserId(userId) {
    return this._findOne({ user_id: userId });
  }

  /**
   * ¿Otra persona ya registró este documento? Busca por el hash determinístico, nunca por
   * el valor cifrado (el mismo documento cifra distinto cada vez).
   * @param {string|null} nationalId - en claro
   */
  async isNationalIdTakenByAnother(nationalId, excludePersonId = null) {
    if (!nationalId) {
      return false;
    }
    const existing = await this._findOne({ national_id_hash: HashUtil.hashForSearch(nationalId) });
    return Boolean(existing) && existing.person_id !== excludePersonId;
  }

  /** @returns {Promise<{ rows: Object[], count: number }>} */
  searchPaginated(searchTerm, paginationParams) {
    return this._paginate({}, paginationParams, { search: { term: searchTerm, fields: SEARCH_FIELDS } });
  }

  // ─── Escrituras ───────────────────────────────────────────────────────────

  /** @param {{ userId: string, firstName?, lastName?, nationalId?, phone?, birthDate? }} profile */
  createProfile({ userId, ...profile }) {
    return this._create({ user_id: userId, ...toColumns(profile) });
  }

  /** @returns {Promise<Object|null>} la fila ya actualizada */
  updateProfile(personId, profile) {
    return this._updateByPk(personId, toColumns(profile));
  }

  /**
   * Crea el perfil solo si no existe (idempotente por user_id): lo usa el handler de
   * `iam.user.registered`, que el bus puede reentregar.
   * @returns {Promise<[Object, boolean]>} [person, creada]
   */
  findOrCreateByUserId(userId, profile) {
    return this.model.findOrCreate({
      where: { user_id: userId },
      defaults: { user_id: userId, ...toColumns(profile) }
    });
  }
}

module.exports = new PersonRepository();
