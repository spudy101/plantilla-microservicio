# Convenciones

Las mismas de `plantilla-base`, adaptadas a servicios. El criterio de diseño (SOLID, puertos,
inversión de dependencias) está en [`solid.md`](solid.md).

## Capas (dentro de un servicio)

| Capa | Ubicación | Responsabilidad | No hace |
| --- | --- | --- | --- |
| Route | `modules/<d>/routes/*.routes.js` | Cadena de middlewares: Auth → RBAC → RateLimit → Validator → `AuditAction.declare` → Controller | Lógica |
| Controller | `modules/<d>/controllers/*.controller.js` | `req` → service → `ApiResponse`. `asyncHandler` siempre. | Reglas, consultas, importar repositorios |
| Service | `modules/<d>/services/*.service.js` | Toda la lógica. Lanza `AppError`. Llama `logAudit` y publica eventos. | Conocer HTTP (`req`/`res`), Sequelize, SDKs de proveedores, nombres de columna |
| Policy | `modules/<d>/policies/*.policy.js` | Una regla de negocio aislada, en **funciones puras** (decide, no actúa) | Tocar la base, auditar, lanzar errores |
| Repository | `schemas/repositories/*.repository.js` | Único lugar con Sequelize: `where`, `include`, paginación, formato at-rest de la PII. Extiende `BaseRepository` y expone **solo lo que su tabla admite**, con nombre de negocio. | Reglas de negocio |
| Infra (puerto) | `src/infra/*.js` | El puerto que usa el negocio + sus adaptadores. Único lugar con el SDK de un proveedor. | Decidir qué se manda o a quién |
| Model | `schemas/models/*.model.js` | Tabla, tipos, asociaciones (solo dentro del servicio). | Declarar enums de dominio (van en `constants/domain-enums.js`) |
| DTO | `modules/<d>/dtos/*.dto.js` | camelCase, PII descifrada/enmascarada. Nunca spread de instancias. | Consultar la base |
| Validator | `modules/<d>/validators/*.validator.js` | Cadenas `express-validator` con `{ message, hint }`. | Consultar la base |
| Event handlers | `events/index.js` | Delgados: validan lo mínimo y delegan en el service. | Consultar la base |

**La dirección de las dependencias** (lo que verifica `pnpm run test:arch`):

```
routes → controllers → services ──→ repositories → models → Sequelize
                          │              ▲
                          │              └─ único lugar con where, include y columnas
                          └──→ puerto de src/infra/ ──→ adaptador ──→ SDK del proveedor
```

El service depende **solo de abstracciones que recibe por constructor**. Nunca al revés: un
repositorio no llama a un service, y `packages/shared` no sabe nada del negocio.

## Plantilla de un service

```js
const AppError = require('@plantilla/shared/utils/app-error.util');
const { logAudit } = require('@plantilla/shared/utils/logger.util');
const EventBus = require('@plantilla/shared/events/event-bus');
const { EVENT_TYPES } = require('@plantilla/shared/constants/events');
const thingRepository = require('#schemas/repositories/thing.repository');
const emailSender = require('#infra/email-sender');
const { ThingComponent } = require('../dtos/thing.dto');

class ThingService {
  /**
   * @param {Object} [deps]
   * @param {Object} [deps.thingRepository] - findById, markDone      ← los métodos que realmente usa
   * @param {Object} [deps.emailSender]     - puerto EmailSender (send)
   * @param {Object} [deps.eventBus]        - publishSafe
   */
  constructor(deps = {}) {
    this.things = deps.thingRepository ?? thingRepository;
    this.emailSender = deps.emailSender ?? emailSender;
    // El bus lo inicializa BaseServer al arrancar, después de este require: se resuelve al usarlo.
    this._eventBus = deps.eventBus ?? null;
  }

  /** @private */
  get events() {
    return this._eventBus ?? EventBus.get();
  }

  async doSomething(thingId, actorId) {
    const thing = await this.things.findById(thingId);
    if (!thing) {
      throw AppError.notFound('No encontrado');
    }
    await this.things.markDone(thingId);
    await this.events.publishSafe(EVENT_TYPES.THING_DONE, { thingId });
    logAudit('THING_DONE', actorId, {}, { entityType: 'Thing', entityId: thingId });
    return ThingComponent(thing);
  }
}

// instancia para los controllers + clase para los tests y la composición
module.exports = Object.assign(new ThingService(), { ThingService });
```

Y su test, sin base de datos y sin `jest.mock`:

```js
const { ThingService } = require('#modules/things/services/thing.service');

const service = new ThingService({
  thingRepository: { findById: jest.fn().mockResolvedValue(null), markDone: jest.fn() },
  eventBus: { publishSafe: jest.fn() }
});

await expect(service.doSomething('x', 'admin')).rejects.toMatchObject({ statusCode: 404 });
```

## Plantilla de un repositorio

```js
const BaseRepository = require('@plantilla/shared/repositories/base.repository');
const { models } = require('#schemas');

/** Dominio (camelCase) → columnas (snake_case). El mapeo no sale de este archivo. */
const toColumns = ({ title, ownerId }) => ({ title, owner_id: ownerId });

class ThingRepository extends BaseRepository {
  constructor() {
    super(models.Thing);
  }

  // Lo público es lo que esta tabla admite, con nombre de negocio.
  findById(thingId) {
    return this._findByPk(thingId); // los helpers `_*` son de uso interno del repositorio
  }

  findPendingByOwner(ownerId, paginationParams) {
    return this._paginate({ owner_id: ownerId, done_at: null }, paginationParams);
  }

  createThing(thing) {
    return this._create(toColumns(thing));
  }

  markDone(thingId) {
    return this._updateByPk(thingId, { done_at: new Date() });
  }
}

module.exports = new ThingRepository();
```

Si la tabla es append-only (como `audit_logs`), simplemente **no se declara** ningún update: la base
no los trae, así que no hay nada que sobreescribir para prohibirlos.

## Plantilla de un puerto + adaptador

Cuando entra un proveedor externo nuevo (SMS, storage, pagos, push), va en el `src/infra/` del
servicio dueño, **un archivo por puerto**, con el contrato y sus adaptadores juntos:

```js
// src/infra/sms-sender.js
const { callProvider, AWS_CLIENT_OPTIONS } = require('@plantilla/shared/infra/provider-call.util');
const config = require('#config/index');

/** PUERTO: lo único que el negocio necesita. Chico a propósito. */
class SmsSender {
  send(_message, _context = {}) {
    throw new Error(`${this.constructor.name}.send: debe implementar el puerto SmsSender`);
  }
}

class SnsSmsSender extends SmsSender {
  constructor(deps = {}) {
    super();
    this._client = deps.client ?? null; // perezoso: el cliente real se crea en el primer envío
  }

  async send({ to, text }, { ref = null } = {}) {
    const response = await callProvider({ product: 'sns', endpoint: 'SNS:Publish', ref }, abortSignal =>
      this.client.send(new PublishCommand({ PhoneNumber: to, Message: text }), { abortSignal })
    );
    return { messageId: response.MessageId ?? null }; // referencia opaca: el negocio no la interpreta
  }
}

/** Único lugar que sabe qué proveedor está en uso. */
const createSmsSender = (provider = config.sms.provider) => {
  switch (provider) {
    case 'sns':
      return new SnsSmsSender();
    case 'console':
      return new ConsoleSmsSender();
    default:
      throw new Error(`SMS_PROVIDER desconocido: ${provider}`);
  }
};

module.exports = Object.assign(createSmsSender(), { SmsSender, SnsSmsSender, createSmsSender });
```

Y en el service: `this.smsSender = deps.smsSender ?? smsSender;`. Nada más.

## Nombres

- Archivos **kebab-case + sufijo de capa**: `admin-user.service.js`, `user-session.model.js`,
  `login-lockout.policy.js`. Los archivos de `src/infra/` llevan el nombre de **la capacidad**
  (`email-sender.js`, `password-hasher.js`), no del proveedor: el proveedor es el adaptador de adentro.
- Variables/funciones camelCase, clases PascalCase, constantes UPPER_SNAKE.
- Columnas snake_case; JSON de la API camelCase. **La traducción vive en el repositorio.**
- Eventos: `<servicio>.<entidad>.<verbo-en-pasado>`.
- Acciones de auditoría: `UPPER_SNAKE` en pasado (`PERSON_PROFILE_UPDATED`).

## Imports

```js
// paquete compartido: por ruta
const AppError = require('@plantilla/shared/utils/app-error.util');
// interno del servicio: subpath imports (package.json → "imports")
const personRepository = require('#schemas/repositories/person.repository');
const emailSender = require('#infra/email-sender');
const { USER_STATUS } = require('#constants/domain-enums');
```

Los estados y catálogos del dominio salen de `#constants/domain-enums`, **nunca de un `*.model.js`**:
importar el model para leer un enum obliga a la lógica de negocio a cargar el ORM.

`require('./config')` (o `#config/index`) es **siempre el primer require** de `app.js`/`server.js`:
carga el `.env` del servicio antes de que `@plantilla/shared` lea `process.env`.
`process.env` solo se lee en `config/` (regla `no-process-env`).

## Respuestas y errores

- Éxito: `ApiResponse.success(res, mensaje, data, status?)` — listas como `{ data, metadata }`.
- Error: `throw AppError.notFound(...)` / `.conflict` / `.forbidden` …; el handler global responde,
  agrega `correlationId` y audita con `outcome: failure`.
- Un service nunca devuelve un código HTTP: lanza un `AppError` y un solo lugar lo traduce.

## Agregar un endpoint

1. Validator
2. Método de negocio en el repositorio, si hace falta otra consulta (nunca el `where` en el service)
3. Service, con `constructor(deps = {})` y `logAudit`
4. DTO
5. Controller
6. Route (con `AuditAction.declare`)
7. Si es un prefijo público nuevo: agregarlo en `services/api-gateway/src/routing/route-table.js`
8. `docs/openapi.js`
9. Test unitario del service con dobles + test de integración

Antes de cerrar el cambio: `pnpm run test:arch` y la checklist de
[`solid.md`](solid.md#checklist-para-algo-nuevo).

## Agregar un servicio nuevo

1. Copiar `services/person-service` a `services/<nuevo>-service` y renombrar (package `name`,
   `SERVICE_NAME`, puerto, esquema en `config/database.js`, `schemas/index.js`, `scripts/ensure-schema.js`
   y migraciones). El `package.json` ya trae los subpath imports (`#constants/*`, `#infra/*`, …).
2. Definir modelos/migraciones en su esquema. Nada de FK a otros esquemas.
3. Eventos: agregar los tipos que publica en `packages/shared/src/constants/events.js` y documentarlos
   en `docs/events.md`.
4. Si usa RBAC: agregar el módulo en `packages/shared/src/constants/rbac.js`.
5. Exponerlo: URL en `services/api-gateway/src/config/index.js` + prefijos en `route-table.js`.
6. Sumarlo a `docker-compose.yml`, al script `dev` (automático con el filtro `./services/**`) y a la
   matriz de build de `.github/workflows/ci.yml`.
7. `.env.example` propio; si guarda PII, agregarlo a `perService` en `scripts/generate-keys.util.js`.

## Tests

- **Unitarios del negocio** (`tests/unit/`): se construye el service con dobles —
  `new XService({ xRepository: { … }, emailSender: { send: jest.fn() } })`— sin base de datos y sin
  `jest.mock`. Es la forma esperada de testear una regla.
- **Guardas de arquitectura** (`tests/guards/` en la raíz): `pnpm run test:arch`, análisis estático
  de las fronteras. Corren primero en `pnpm test`.
- **Integración** con `supertest` sobre `new XApp().getApp()`; tokens de prueba con
  `tests/helpers/token.helper.js`.
- Cada paquete: `tests/jest.setup.env.js` (SQLite en memoria, `EVENT_BUS_DRIVER=memory`,
  `REDIS_ENABLED=false`, claves RSA efímeras).
- Eventos: `new EventBus({ adapter: new MemoryAdapter() })` + `registerXEventHandlers(bus)`.
- **Contrato de un puerto**: un test por puerto que recorre todos sus adaptadores y comprueba que
  cumplen lo prometido (ver `notification-service/tests/unit/email-sender.test.js`).
