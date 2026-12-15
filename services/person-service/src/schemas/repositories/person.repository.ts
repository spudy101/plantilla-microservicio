// services/person-service/src/schemas/repositories/person.repository.ts
//
// Único lugar que habla Sequelize y, además, el único que conoce el FORMATO AT-REST de la
// PII: qué columna va cifrada (AES-GCM) y cuál lleva el hash determinístico para buscar.
//
// Por qué acá y no en el service (SOLID: D + S): cifrar es parte de cómo se guarda, no de
// la regla de negocio. El service dice "este documento ya está tomado" y "guardá estos
// datos"; que por debajo sean `national_id_encrypted` + `national_id_hash` es un detalle de
// persistencia. Si mañana el cifrado lo hace la base o un KMS, cambia este archivo y nada más.

import BaseRepository from '@plantilla/shared/repositories/base.repository';
import EncryptionUtil from '@plantilla/shared/utils/encryption.util';
import HashUtil from '@plantilla/shared/utils/hash.util';
import type PaginationHelper from '@plantilla/shared/utils/pagination.util';
import db from '#schemas';
import type definePerson from '#schemas/models/person.model';

const SEARCH_FIELDS = ['first_name', 'last_name'] as const;

/**
 * Dominio (camelCase, en claro) → columnas (snake_case, cifradas donde corresponde).
 * Solo incluye lo que vino: `undefined` significa "no tocar este campo".
 */
const toColumns = ({ firstName, lastName, nationalId, phone, birthDate }: PersonRepository.Profile) => {
  const columns: Record<string, unknown> = {};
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

class PersonRepository extends BaseRepository<definePerson.Instance> {
  constructor() {
    super(db.models.Person);
  }

  // ─── Lecturas ─────────────────────────────────────────────────────────────

  findById(personId: string): Promise<definePerson.Instance | null> {
    return this._findByPk(personId);
  }

  findByUserId(userId: string): Promise<definePerson.Instance | null> {
    return this._findOne({ user_id: userId });
  }

  /**
   * ¿Otra persona ya registró este documento? Busca por el hash determinístico, nunca por
   * el valor cifrado (el mismo documento cifra distinto cada vez).
   * @param nationalId en claro
   */
  async isNationalIdTakenByAnother(nationalId: string | null | undefined, excludePersonId: string | null = null): Promise<boolean> {
    if (!nationalId) {
      return false;
    }
    const existing = await this._findOne({ national_id_hash: HashUtil.hashForSearch(nationalId) });
    return Boolean(existing) && existing?.person_id !== excludePersonId;
  }

  searchPaginated(
    searchTerm: string | null,
    paginationParams: PaginationHelper.Params
  ): Promise<BaseRepository.Page<definePerson.Instance>> {
    return this._paginate({}, paginationParams, { search: { term: searchTerm, fields: SEARCH_FIELDS } });
  }

  // ─── Escrituras ───────────────────────────────────────────────────────────

  createProfile({ userId, ...profile }: PersonRepository.Profile & { userId: string }): Promise<definePerson.Instance> {
    return this._create({ user_id: userId, ...toColumns(profile) });
  }

  /** @returns la fila ya actualizada */
  updateProfile(personId: string, profile: PersonRepository.Profile): Promise<definePerson.Instance | null> {
    return this._updateByPk(personId, toColumns(profile));
  }

  /**
   * Crea el perfil solo si no existe (idempotente por user_id): lo usa el handler de
   * `iam.user.registered`, que el bus puede reentregar.
   * @returns [person, creada]
   */
  findOrCreateByUserId(
    userId: string,
    profile: PersonRepository.Profile
  ): Promise<[definePerson.Instance, boolean]> {
    return this.model.findOrCreate({
      where: { user_id: userId },
      defaults: { user_id: userId, ...toColumns(profile) } as definePerson.CreationAttributes
    });
  }
}

// eslint-disable-next-line @typescript-eslint/no-namespace
namespace PersonRepository {
  /** El perfil en el lenguaje del dominio: camelCase y en claro. `undefined` = no tocar. */
  export interface Profile {
    firstName?: string;
    lastName?: string;
    nationalId?: string | null;
    phone?: string | null;
    birthDate?: string | null;
  }
}

const personRepository = new PersonRepository();

export = personRepository;
