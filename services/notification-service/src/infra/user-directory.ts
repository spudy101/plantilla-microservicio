// services/notification-service/src/infra/user-directory.ts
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

import ServiceClient from '@plantilla/shared/http/service-client.util';
import config from '#config/index';

interface UserContact {
  userId: string;
  email: string | null;
}

/** PUERTO: lo único que el negocio necesita saber de otro servicio sobre un usuario. */
class UserDirectory {
  findContact(_userId: string): Promise<UserContact> {
    throw new Error(`${this.constructor.name}.findContact: debe implementar el puerto UserDirectory`);
  }
}

/** Lo que el adaptador necesita del cliente HTTP (un doble solo implementa esto). */
interface ClientLike {
  get(path: string): Promise<unknown>;
}

/** Adaptador: iam-service por HTTP interno. */
class IamUserDirectory extends UserDirectory {
  private readonly _client: ClientLike;

  constructor(deps: { client?: ClientLike } = {}) {
    super();
    this._client = deps.client ?? new ServiceClient({ name: 'iam-service', baseUrl: config.services.iamUrl });
  }

  override async findContact(userId: string): Promise<UserContact> {
    const user = (await this._client.get(`/internal/v1/users/${encodeURIComponent(userId)}`)) as Partial<UserContact> | null;
    return { userId: user?.userId ?? userId, email: user?.email ?? null };
  }
}

const userDirectory = Object.assign(new IamUserDirectory(), { UserDirectory, IamUserDirectory });

export = userDirectory;
