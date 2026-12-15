// services/iam-service/src/modules/admin-users/dtos/admin-user.dto.ts

import EncryptionUtil from '@plantilla/shared/utils/encryption.util';
import MaskingUtil from '@plantilla/shared/utils/masking.util';
import { ListResponseDTO, type Metadata, type MetadataInput } from '@plantilla/shared/dtos/metadata.dto';
import type defineRole from '#schemas/models/role.model';
import type defineUser from '#schemas/models/user.model';

export interface AdminUserDTO {
  userId: string;
  email: string | null;
  role: { roleId: string; code: string; name: string } | null;
  status: string;
  failedLoginAttempts: number;
  lockedUntil: Date | null;
  lastLoginAt: Date | null;
  createdAt: Date | null;
}

/** Vista admin: el email sale ENMASCARADO. */
const AdminUserComponent = (user: defineUser.Attributes): AdminUserDTO => ({
  userId: user.user_id,
  email: MaskingUtil.maskEmail(EncryptionUtil.safeDecrypt(user.email_encrypted)),
  role: user.role ? { roleId: user.role.role_id, code: user.role.code, name: user.role.name } : null,
  status: user.status,
  failedLoginAttempts: user.failed_login_attempts,
  lockedUntil: user.locked_until ?? null,
  lastLoginAt: user.last_login_at ?? null,
  // Con `underscored: true` el atributo es createdAt (la columna es created_at).
  createdAt: user.createdAt ?? null
});

export const AdminUserListDTO = (
  rows: defineUser.Attributes[],
  metadata: MetadataInput
): { data: AdminUserDTO[]; metadata: Metadata } => ListResponseDTO(rows, metadata, AdminUserComponent);

export const AdminUserDetailDTO = (user: defineUser.Attributes): AdminUserDTO => AdminUserComponent(user);

export interface RoleDTOShape {
  roleId: string;
  code: string;
  name: string;
  description: string | null;
}

export const RoleDTO = (role: defineRole.Attributes): RoleDTOShape => ({
  roleId: role.role_id,
  code: role.code,
  name: role.name,
  description: role.description ?? null
});
