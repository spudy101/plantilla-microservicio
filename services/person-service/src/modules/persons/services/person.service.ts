// services/person-service/src/modules/persons/services/person.service.ts
//
// Reglas del perfil de una persona. Lo que hay acá: qué campos son obligatorios para crear,
// que un documento no se repita, qué se audita y qué se publica.
//
// Lo que NO hay: Sequelize, nombres de columna y cifrado. El repositorio recibe y devuelve
// datos de dominio en claro (SOLID: D). Cambiar el ORM o el formato at-rest de la PII no
// toca este archivo.

import AppError from '@plantilla/shared/utils/app-error.util';
import PaginationHelper from '@plantilla/shared/utils/pagination.util';
import * as EventBus from '@plantilla/shared/events/event-bus';
import { logAudit } from '@plantilla/shared/utils/logger.util';
import { EVENT_TYPES } from '@plantilla/shared/constants/events';
import personRepository from '#schemas/repositories/person.repository';
import { MyProfileDTO, AdminPersonComponent, AdminPersonListDTO, type PersonDTO } from '../dtos/person.dto';
import type { Metadata } from '@plantilla/shared/dtos/metadata.dto';
import type definePerson from '#schemas/models/person.model';

const ENTITY = { entityType: 'Person' };
const PROFILE_FIELDS = ['firstName', 'lastName', 'nationalId', 'phone', 'birthDate'] as const;

class PersonService {
  private readonly persons: PersonService.PersonRepositoryPort;
  private readonly _eventBus: PersonService.EventBusPort | null;

  constructor(deps: PersonService.Deps = {}) {
    this.persons = deps.personRepository ?? personRepository;
    // El bus lo inicializa BaseServer al arrancar, después de este import: se resuelve al usarlo.
    this._eventBus = deps.eventBus ?? null;
  }

  private get events(): PersonService.EventBusPort {
    return this._eventBus ?? EventBus.get();
  }

  async getMe(userId: string): Promise<PersonDTO> {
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
  async updateMe(userId: string, data: PersonService.ProfileInput): Promise<PersonDTO> {
    const profile = PersonService.#pickProvidedFields(data);
    const existing = await this.persons.findByUserId(userId);

    if (await this.persons.isNationalIdTakenByAnother(profile.nationalId, existing?.person_id ?? null)) {
      throw AppError.conflict('El documento ya está registrado por otra persona');
    }

    const person = existing
      ? await this.persons.updateProfile(existing.person_id, profile)
      : await this.#createProfile(userId, profile);

    if (!person) {
      throw AppError.notFound('Perfil no encontrado');
    }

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
  async createFromRegistration({
    userId,
    firstName,
    lastName
  }: {
    userId: string;
    firstName?: string;
    lastName?: string;
  }): Promise<definePerson.Instance> {
    const [person, created] = await this.persons.findOrCreateByUserId(userId, { firstName, lastName });
    if (created) {
      await this.events.publishSafe(EVENT_TYPES.PERSON_CREATED, { personId: person.person_id, userId });
      logAudit('PERSON_CREATED_FROM_REGISTRATION', userId, {}, { ...ENTITY, entityId: person.person_id });
    }
    return person;
  }

  async adminList(
    query: PaginationHelper.QueryLike,
    adminUserId: string
  ): Promise<{ data: PersonDTO[]; metadata: Metadata }> {
    const paginationParams = PaginationHelper.getPaginationParams(query);
    const searchTerm = typeof query.search === 'string' && query.search !== '' ? query.search : null;
    const { rows, count } = await this.persons.searchPaginated(searchTerm, paginationParams);

    logAudit('ADMIN_PERSONS_LISTED', adminUserId, { totalItems: count, page: paginationParams.page }, ENTITY);
    return AdminPersonListDTO(rows, PaginationHelper.buildListMetadata(count, paginationParams, {}, searchTerm));
  }

  async adminGetById(personId: string, adminUserId: string): Promise<PersonDTO> {
    const person = await this.persons.findById(personId);
    if (!person) {
      throw AppError.notFound('Persona no encontrada');
    }
    logAudit('ADMIN_PERSON_VIEWED', adminUserId, {}, { ...ENTITY, entityId: personId });
    return AdminPersonComponent(person);
  }

  #createProfile(userId: string, profile: PersonService.Profile): Promise<definePerson.Instance> {
    if (!profile.firstName || !profile.lastName) {
      throw AppError.badRequest('Nombre y apellido son requeridos para crear el perfil');
    }
    return this.persons.createProfile({ userId, ...profile });
  }

  /** Solo los campos que el cliente mandó: `undefined` significa "no tocar". */
  static #pickProvidedFields(data: PersonService.ProfileInput): PersonService.Profile {
    return Object.fromEntries(
      PROFILE_FIELDS.filter(field => data[field] !== undefined).map(field => [field, data[field]])
    ) as PersonService.Profile;
  }
}

// eslint-disable-next-line @typescript-eslint/no-namespace
namespace PersonService {
  /** Contrato mínimo: solo los métodos que este service usa del repositorio (SOLID: I). */
  export type PersonRepositoryPort = Pick<
    typeof personRepository,
    | 'findById'
    | 'findByUserId'
    | 'isNationalIdTakenByAnother'
    | 'searchPaginated'
    | 'createProfile'
    | 'updateProfile'
    | 'findOrCreateByUserId'
  >;

  /** Del bus solo se usa `publishSafe`. */
  export type EventBusPort = Pick<ReturnType<typeof EventBus.get>, 'publishSafe'>;

  export interface Deps {
    personRepository?: PersonRepositoryPort;
    eventBus?: EventBusPort;
  }

  export type Profile = Parameters<PersonRepositoryPort['updateProfile']>[1];

  /** Lo que llega del cliente: los mismos campos, sin garantía de que estén. */
  export type ProfileInput = Partial<Record<(typeof PROFILE_FIELDS)[number], string | null>>;
}

// instancia para los controllers + clase para los tests y la composición
const personService = Object.assign(new PersonService(), { PersonService });

export = personService;
