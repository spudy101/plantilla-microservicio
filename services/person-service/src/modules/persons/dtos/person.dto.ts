// services/person-service/src/modules/persons/dtos/person.dto.ts

import EncryptionUtil from '@plantilla/shared/utils/encryption.util';
import MaskingUtil from '@plantilla/shared/utils/masking.util';
import { ListResponseDTO, type Metadata, type MetadataInput } from '@plantilla/shared/dtos/metadata.dto';
import type definePerson from '#schemas/models/person.model';

/** Lo común a las dos vistas del perfil. */
interface PersonBase {
  personId: string;
  userId: string;
  firstName: string;
  lastName: string;
  birthDate: string | null;
  updatedAt: Date | null;
}

export interface PersonDTO extends PersonBase {
  nationalId: string | null;
  phone: string | null;
}

const base = (person: definePerson.Attributes): PersonBase => ({
  personId: person.person_id,
  userId: person.user_id,
  firstName: person.first_name,
  lastName: person.last_name,
  birthDate: person.birth_date ?? null,
  // Con `underscored: true` el atributo es updatedAt (la columna es updated_at).
  updatedAt: person.updatedAt ?? null
});

/** El dueño ve su PII completa. */
export const MyProfileDTO = (person: definePerson.Attributes): PersonDTO => ({
  ...base(person),
  nationalId: EncryptionUtil.safeDecrypt(person.national_id_encrypted),
  phone: EncryptionUtil.safeDecrypt(person.phone_encrypted)
});

/** Admin/operador: PII enmascarada. */
export const AdminPersonComponent = (person: definePerson.Attributes): PersonDTO => ({
  ...base(person),
  nationalId: MaskingUtil.maskTail(EncryptionUtil.safeDecrypt(person.national_id_encrypted)),
  phone: MaskingUtil.maskTail(EncryptionUtil.safeDecrypt(person.phone_encrypted))
});

export const AdminPersonListDTO = (
  rows: definePerson.Attributes[],
  metadata: MetadataInput
): { data: PersonDTO[]; metadata: Metadata } => ListResponseDTO(rows, metadata, AdminPersonComponent);
