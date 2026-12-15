// services/iam-service/src/modules/internal/services/internal-user.service.ts
//
// Datos de contacto de un usuario para OTRO servicio (p.ej. notification-service necesita
// el email para enviar). Antes esto vivía en el controller, que consultaba el repositorio
// directo: lógica de negocio —descifrar PII y auditar quién la pidió— en la capa HTTP.

import AppError from '@plantilla/shared/utils/app-error.util';
import EncryptionUtil from '@plantilla/shared/utils/encryption.util';
import { logAudit } from '@plantilla/shared/utils/logger.util';
import userRepository from '#schemas/repositories/user.repository';

class InternalUserService {
  private readonly users: InternalUserService.UserRepositoryPort;

  constructor(deps: InternalUserService.Deps = {}) {
    this.users = deps.userRepository ?? userRepository;
  }

  /** @param requestedBy servicio que pide la PII (queda auditado) */
  async getContact(userId: string, requestedBy: string | null = null): Promise<InternalUserService.Contact> {
    const user = await this.users.findByIdWithRole(userId);
    if (!user) {
      throw AppError.notFound('Usuario no encontrado');
    }

    logAudit('INTERNAL_USER_CONTACT_READ', 'system', { requestedBy }, { entityType: 'User', entityId: user.user_id });

    return {
      userId: user.user_id,
      email: EncryptionUtil.safeDecrypt(user.email_encrypted),
      role: user.role?.code ?? null,
      status: user.status
    };
  }
}

// eslint-disable-next-line @typescript-eslint/no-namespace
namespace InternalUserService {
  /** Contrato mínimo: solo `findByIdWithRole` (SOLID: I). */
  export type UserRepositoryPort = Pick<typeof userRepository, 'findByIdWithRole'>;

  export interface Deps {
    userRepository?: UserRepositoryPort;
  }

  /** Lo que ve otro servicio: el contacto, nada más. */
  export interface Contact {
    userId: string;
    email: string | null;
    role: string | null;
    status: string;
  }
}

const internalUserService = Object.assign(new InternalUserService(), { InternalUserService });

export = internalUserService;
