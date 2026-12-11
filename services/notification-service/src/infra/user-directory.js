// services/notification-service/src/infra/user-directory.js
//
// De dónde sale el email de un usuario: el PUERTO (`UserDirectory`) y su adaptador HTTP
// contra iam-service (`/internal`).
//
// Se usa solo cuando el evento no trae el email (p.ej. alertas de seguridad): la fuente de
// verdad del contacto es iam y no se replica acá.
//
// Por qué un puerto y no el cliente HTTP directo (SOLID: D): para el negocio esto es
// "buscar el contacto del usuario". Que hoy sea una llamada HTTP a iam, mañana un cache
// local y pasado un gRPC es un detalle de infraestructura; el service pide `findContact`
// y no cambia con ninguno de esos cambios.

const ServiceClient = require('@plantilla/shared/http/service-client.util');
const config = require('#config/index');

/**
 * @typedef  {Object} UserContact
 * @property {string} userId
 * @property {string|null} email
 */

/** PUERTO: lo único que el negocio necesita saber de otro servicio sobre un usuario. */
class UserDirectory {
  /**
   * @param {string} _userId
   * @returns {Promise<UserContact>}
   */
  findContact(_userId) {
    throw new Error(`${this.constructor.name}.findContact: debe implementar el puerto UserDirectory`);
  }
}

/** Adaptador: iam-service por HTTP interno. */
class IamUserDirectory extends UserDirectory {
  /**
   * @param {{ client?: { get: Function } }} [deps]
   */
  constructor(deps = {}) {
    super();
    this._client = deps.client ?? new ServiceClient({ name: 'iam-service', baseUrl: config.services.iamUrl });
  }

  async findContact(userId) {
    const user = await this._client.get(`/internal/v1/users/${encodeURIComponent(userId)}`);
    return { userId: user.userId ?? userId, email: user.email ?? null };
  }
}

module.exports = Object.assign(new IamUserDirectory(), { UserDirectory, IamUserDirectory });
