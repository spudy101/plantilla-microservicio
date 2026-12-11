// services/iam-service/src/modules/internal/services/internal-user.service.js
//
// Datos de contacto de un usuario para OTRO servicio (p.ej. notification-service necesita
// el email para enviar). Antes esto vivía en el controller, que consultaba el repositorio
// directo: lógica de negocio —descifrar PII y auditar quién la pidió— en la capa HTTP.

const AppError = require('@plantilla/shared/utils/app-error.util');
const EncryptionUtil = require('@plantilla/shared/utils/encryption.util');
const { logAudit } = require('@plantilla/shared/utils/logger.util');
const userRepository = require('#schemas/repositories/user.repository');

class InternalUserService {
  /**
   * @param {Object} [deps]
   * @param {Object} [deps.userRepository] - findByIdWithRole
   */
  constructor(deps = {}) {
    this.users = deps.userRepository ?? userRepository;
  }

  /**
   * @param {string} userId
   * @param {string|null} requestedBy - servicio que pide la PII (queda auditado)
   */
  async getContact(userId, requestedBy = null) {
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

module.exports = Object.assign(new InternalUserService(), { InternalUserService });
