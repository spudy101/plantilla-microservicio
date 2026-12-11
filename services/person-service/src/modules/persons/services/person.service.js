// services/person-service/src/modules/persons/services/person.service.js
//
// Reglas del perfil de una persona. Lo que hay acá: qué campos son obligatorios para crear,
// que un documento no se repita, qué se audita y qué se publica.
//
// Lo que NO hay: Sequelize, nombres de columna y cifrado. El repositorio recibe y devuelve
// datos de dominio en claro (SOLID: D). Cambiar el ORM o el formato at-rest de la PII no
// toca este archivo.

const AppError = require('@plantilla/shared/utils/app-error.util');
const PaginationHelper = require('@plantilla/shared/utils/pagination.util');
const EventBus = require('@plantilla/shared/events/event-bus');
const { logAudit } = require('@plantilla/shared/utils/logger.util');
const { EVENT_TYPES } = require('@plantilla/shared/constants/events');
const personRepository = require('#schemas/repositories/person.repository');
const { MyProfileDTO, AdminPersonComponent, AdminPersonListDTO } = require('../dtos/person.dto');

const ENTITY = { entityType: 'Person' };
const PROFILE_FIELDS = ['firstName', 'lastName', 'nationalId', 'phone', 'birthDate'];

class PersonService {
  /**
   * @param {Object} [deps]
   * @param {Object} [deps.personRepository] - findById, findByUserId, isNationalIdTakenByAnother,
   *                                           searchPaginated, createProfile, updateProfile,
   *                                           findOrCreateByUserId
   * @param {Object} [deps.eventBus]         - publishSafe
   */
  constructor(deps = {}) {
    this.persons = deps.personRepository ?? personRepository;
    this._eventBus = deps.eventBus ?? null;
  }

  /** @private */
  get events() {
    return this._eventBus ?? EventBus.get();
  }

  async getMe(userId) {
    const person = await this.persons.findByUserId(userId);
    if (!person) {
      throw AppError.notFound('Perfil no encontrado');
    }
    logAudit('PERSON_PROFILE_VIEWED', userId, {}, { ...ENTITY, entityId: person.person_id });
    return MyProfileDTO(person);
  }

  /**
   * PUT /persons/me — upsert del propio perfil (también cubre al admin del seeder,
   * que no pasó por el evento de registro).
   */
  async updateMe(userId, data) {
    const profile = this.#pickProvidedFields(data);
    const existing = await this.persons.findByUserId(userId);

    if (await this.persons.isNationalIdTakenByAnother(profile.nationalId, existing?.person_id)) {
      throw AppError.conflict('El documento ya está registrado por otra persona');
    }

    const person = existing
      ? await this.persons.updateProfile(existing.person_id, profile)
      : await this.#createProfile(userId, profile);

    const changedFields = Object.keys(profile);
    await this.events.publishSafe(EVENT_TYPES.PERSON_UPDATED, {
      personId: person.person_id,
      userId,
      changedFields
    });
    logAudit('PERSON_PROFILE_UPDATED', userId, { changedFields }, { ...ENTITY, entityId: person.person_id });

    return MyProfileDTO(person);
  }

  /** Handler de iam.user.registered. Idempotente: si el perfil ya existe no hace nada. */
  async createFromRegistration({ userId, firstName, lastName }) {
    const [person, created] = await this.persons.findOrCreateByUserId(userId, { firstName, lastName });
    if (created) {
      await this.events.publishSafe(EVENT_TYPES.PERSON_CREATED, { personId: person.person_id, userId });
      logAudit('PERSON_CREATED_FROM_REGISTRATION', userId, {}, { ...ENTITY, entityId: person.person_id });
    }
    return person;
  }

  async adminList(query, adminUserId) {
    const paginationParams = PaginationHelper.getPaginationParams(query);
    const searchTerm = query.search || null;
    const { rows, count } = await this.persons.searchPaginated(searchTerm, paginationParams);

    logAudit('ADMIN_PERSONS_LISTED', adminUserId, { totalItems: count, page: paginationParams.page }, ENTITY);
    return AdminPersonListDTO(rows, PaginationHelper.buildListMetadata(count, paginationParams, {}, searchTerm));
  }

  async adminGetById(personId, adminUserId) {
    const person = await this.persons.findById(personId);
    if (!person) {
      throw AppError.notFound('Persona no encontrada');
    }
    logAudit('ADMIN_PERSON_VIEWED', adminUserId, {}, { ...ENTITY, entityId: personId });
    return AdminPersonComponent(person);
  }

  /** @private */
  #createProfile(userId, profile) {
    if (!profile.firstName || !profile.lastName) {
      throw AppError.badRequest('Nombre y apellido son requeridos para crear el perfil');
    }
    return this.persons.createProfile({ userId, ...profile });
  }

  /**
   * Solo los campos que el cliente mandó: `undefined` significa "no tocar".
   * @private
   */
  // eslint-disable-next-line class-methods-use-this
  #pickProvidedFields(data) {
    return Object.fromEntries(PROFILE_FIELDS.filter(field => data[field] !== undefined).map(field => [field, data[field]]));
  }
}

module.exports = Object.assign(new PersonService(), { PersonService });
