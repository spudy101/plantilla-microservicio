# SOLID en esta plantilla

> Qué principio se aplica, **dónde** está en el código, **cómo** seguirlo al agregar algo y
> **qué verifica la guarda automática**.
>
> La arquitectura sigue siendo la misma: `routes → controllers → services → repositories → Sequelize`,
> con `packages/shared` como infraestructura sin negocio. SOLID no la cambia: la deja lista para
> migrar a hexagonal si algún dominio lo pide (ver [§ Camino a hexagonal](#camino-a-hexagonal)).

## La idea en una frase

**La lógica de negocio no importa infraestructura: la recibe.** Un service no sabe que la base es
Postgres con Sequelize, que el correo sale por SES, que la contraseña se hashea con bcrypt ni que el
email de un usuario se pide a iam por HTTP. Sabe que tiene un repositorio, un `EmailSender`, un
`PasswordHasher` y un `UserDirectory`. Cambiar cualquiera de esos es escribir otro adaptador.

| Principio | Idea | Dónde se ve acá |
| --- | --- | --- |
| **S** Responsabilidad única | Un módulo, una razón de cambio | `notification.service` / `notification-delivery` / `notification-inbox`; `login-lockout.policy`; `internal-user.service` |
| **O** Abierto/cerrado | Sumar una variante sin modificar lo estable | `createEmailSender` (proveedores), adaptadores del `EventBus` (memory / redis-streams / sns-sqs) |
| **L** Sustitución de Liskov | Un hijo sirve donde se espera al padre | `BaseRepository` sin CRUD genérico; `AuditLogRepository` append-only sin sobreescribir nada |
| **I** Segregación de interfaces | No depender de métodos que no se usan | Puertos chicos (`EmailSender.send`); repositorios con métodos de negocio; `deps` documentado método por método |
| **D** Inversión de dependencias | Depender de abstracciones inyectadas | `constructor(deps = {})` en todos los services; puertos en `src/infra/` |

Todo esto se verifica en `tests/guards/solid-architecture.test.ts` (`pnpm run test:arch`).

---

## D — Inversión de dependencias

Es el principio que motivó este refactor, así que va primero.

### 1. Inyección por constructor, con la implementación real por defecto

Todos los services reciben sus dependencias volátiles —repositorios, puertos de infraestructura,
otros services, el bus de eventos— por constructor, con el objeto real como default:

```js
class NotificationDeliveryService {
  constructor(deps = {}) {
    this.notifications = deps.notificationRepository ?? notificationRepository;
    this.emailSender = deps.emailSender ?? emailSender;      // puerto, no SES
    this.userDirectory = deps.userDirectory ?? userDirectory; // puerto, no HTTP
  }

  async deliver(notification, channels) {
    await this.emailSender.send({ to, subject, body }); // ← this., nunca el import directo
  }
}

// instancia para la app + clase para tests y composición
module.exports = Object.assign(new NotificationDeliveryService(), { NotificationDeliveryService });
```

**Beneficio:** el negocio se prueba sin base de datos, sin AWS y sin `jest.mock`:

```js
const { NotificationDeliveryService } = require('#modules/notifications/services/notification-delivery.service');

const service = new NotificationDeliveryService({
  notificationRepository: { createPendingEmail: jest.fn(), markSent: jest.fn(), /* … */ },
  emailSender: { send: jest.fn().mockResolvedValue({ messageId: 'x' }) }
});
```

**Costo:** una línea por dependencia en el constructor y recordar el `this.`. Es el nivel más barato
de inversión: no hay interfaces que mantener ni un contenedor de dependencias.

> Lo puro y estable se sigue importando directo: `AppError`, `logger`/`logAudit`, `PaginationHelper`,
> los DTOs, `EncryptionUtil`, `HashUtil`. Una abstracción para una función que formatea texto no
> protege de nada. D apunta a lo que **toca infraestructura o cambia por motivos ajenos al negocio**.

### 2. Puertos para los proveedores externos

Un service **no importa el SDK de un proveedor**. Cada capacidad externa tiene un puerto —una clase
con los métodos que el negocio necesita— y su adaptador al lado, en el `src/infra/` del servicio dueño:

| Puerto | Archivo | Adaptadores hoy | Lo usa |
| --- | --- | --- | --- |
| `EmailSender` | `notification-service/src/infra/email-sender.ts` | `ConsoleEmailSender` (dev/test), `SesEmailSender` | `notification-delivery.service` |
| `UserDirectory` | `notification-service/src/infra/user-directory.ts` | `IamUserDirectory` (HTTP `/internal`) | `notification-delivery.service` |
| `PasswordHasher` | `iam-service/src/infra/password-hasher.ts` | `BcryptPasswordHasher` | `auth.service` |

El reparto es el mismo en los tres casos:

- **El service decide QUÉ pasa**: a quién se le manda, con qué plantilla, si ya se mandó antes, qué se
  audita, qué se hace si falla.
- **El adaptador decide CÓMO se pone en la red**: el cliente del SDK, sus comandos, los encabezados,
  los límites del proveedor.

```js
// El negocio habla en sus términos; el adaptador traduce.
await this.emailSender.send({ to, subject, body }, { ref: notificationId });
```

**Cambiar de proveedor es escribir otro adaptador del mismo puerto.** Ningún service cambia y ningún
test de negocio cambia:

```js
// 1. nuevo adaptador en src/infra/email-sender.ts
class ResendEmailSender extends EmailSender {
  async send({ to, subject, body, html }, { ref } = {}) {
    const response = await callProvider({ product: 'resend', endpoint: 'Resend:send', ref }, abortSignal =>
      this.client.emails.send({ from: this._from, to, subject, text: body, html }, { abortSignal })
    );
    return { messageId: response.id ?? null };
  }
}

// 2. un case en createEmailSender()  →  EMAIL_PROVIDER=resend
// 3. nada más. notification-delivery.service.ts no se toca.
```

Lo mismo para el bus de eventos, que ya venía así: `EventBus` es la fachada y el transporte es un
adaptador (`memory.adapter`, `redis-streams.adapter`, `sns-sqs.adapter`) elegido por
`EVENT_BUS_DRIVER`. Esa es la razón por la que los adaptadores del bus viven en `events/adapters/`
y no en `infra/`: son el mismo patrón aplicado a un puerto transversal.

Toda llamada a un SDK pasa además por `packages/shared/src/infra/provider-call.util.ts`
(`callProvider`): timeout, reintentos acotados en errores transitorios y una línea de log. Si cada
integración implementara eso por su cuenta, cada una se equivocaría distinto.

### 3. La lógica de negocio no conoce el ORM

`sequelize` solo se importa en la capa de persistencia: `src/schemas/` de cada servicio y
`packages/shared/src/{repositories,database,config/database.config.ts}`.

Eso implica tres reglas concretas:

- **Los `where`, los `include` y los operadores viven en el repositorio.** Si un service necesita otro
  filtro, se agrega un método con nombre de negocio, no se arma la consulta en el service.
- **Los services no reciben instancias del ORM para escribirlas.** Antes había
  `await existing.update(changes)` y `await row.update({ status: 'SENT' })` dentro de los services: la
  lógica de negocio manipulaba objetos de Sequelize. Ahora el repositorio expone `updateProfile(id, …)`
  y `markSent(id)` y devuelve datos.
- **Los enums de dominio salen de `src/constants/domain-enums.ts`**, no del archivo del model. Antes,
  para leer `STATUS.SENT`, un service tenía que cargar el model de Sequelize.

| Antes (en el service) | Ahora |
| --- | --- |
| `notificationRepository.findOne({ source_event_id: id, channel: 'EMAIL' })` | `notificationRepository.findEmailBySourceEvent(id)` |
| `await row.update({ status: STATUS.SENT, sent_at: new Date() })` | `notificationRepository.markSent(id)` |
| `await existing.update(changes)` con columnas snake_case | `personRepository.updateProfile(personId, { firstName, nationalId })` |
| `await user.update({ status, failed_login_attempts: 0 })` | `userRepository.changeStatus(userId, status)` |
| `userRepository.create({ email_encrypted, email_hash, password_hash, role_id })` | `userRepository.createWithCredentials({ emailEncrypted, emailHash, passwordHash, roleId })` |
| `require('#schemas/models/user.model').USER_STATUS` | `require('#constants/domain-enums').USER_STATUS` |

Los repositorios también son los dueños del **formato at-rest de la PII**: `person.repository.ts` cifra
y hashea al escribir, porque "cómo se guarda un documento" es persistencia, no una regla de negocio.
El service pasa el documento en claro y pregunta `isNationalIdTakenByAnother(nationalId, …)`.

### 4. Qué NO se abstrae

Para que la plantilla no se llene de indirección:

- Funciones puras y utilidades estables (`AppError`, `logger`, paginación, DTOs, cifrado, hash).
- `jose` en `jwt.util`: es una primitiva criptográfica detrás de una utilidad compartida, no un
  proveedor intercambiable.
- Nada de contenedores de inyección ni *composition root*: el default en el constructor alcanza.
  El día que haya dos implementaciones reales elegidas por entorno o por tenant, ese es el momento.

---

## S — Responsabilidad única

La regla práctica: **si el nombre de un service necesita un "y" para describirlo, o pasa de ~400
líneas, se divide.** Lo que no se hace es partir por estética: dividir de más reparte una operación
simple entre cinco archivos.

Lo que se dividió y por qué:

```
notification-service/src/modules/notifications/services/
├── notification.service.ts            ← QUÉ se notifica y a quién (entrada única + admin)
├── notification-delivery.service.ts   ← CÓMO se entrega cada canal (idempotencia, proveedor, estado)
└── notification-inbox.service.ts      ← la bandeja del usuario (listar, contar, marcar leída)
```

Tres razones de cambio distintas: sumar un canal o cambiar de proveedor toca `delivery`; cambiar qué
ve el usuario toca `inbox`; sumar un tipo de aviso toca `notification.service` y las plantillas.

```
iam-service/src/modules/auth/
├── services/auth.service.ts                  ← orquesta registro, login, refresh, logout
├── services/session.service.ts               ← ciclo de vida de sesiones y emisión de tokens
└── policies/login-lockout.policy.ts          ← la política de bloqueo: FUNCIONES PURAS
```

```
iam-service/src/modules/internal/
├── controllers/internal-user.controller.ts   ← solo HTTP
└── services/internal-user.service.ts         ← descifrar el contacto + auditar quién lo pidió
```

### El caso que vale contarlo: una regla de negocio escondida en el repositorio

La política de bloqueo por intentos fallidos estaba partida en dos: el `if` de "cuenta bloqueada" en
`auth.service` y el cálculo de `locked_until` **dentro de `user.repository.ts`**:

```js
// ❌ antes, en el repositorio: una regla de negocio en la capa de datos
registerFailedLogin(user, { maxAttempts, lockMinutes }) {
  const attempts = user.failed_login_attempts + 1;
  return user.update({
    failed_login_attempts: attempts,
    locked_until: attempts >= maxAttempts ? new Date(Date.now() + lockMinutes * 60000) : user.locked_until
  });
}
```

La configuración expone `maxFailedAttempts`, no `maxAttempts`. O sea: `attempts >= undefined` era
siempre `false` y **la cuenta nunca se bloqueaba**. El test de integración que lo cubría estaba
fallando en `main`. Al mover la regla a una función pura, el bug quedó a la vista y hoy hay un test
unitario por caso (`tests/unit/login-lockout.policy.test.ts`):

```js
// ✅ ahora: pura, sin BD, sin reloj global
const nextStateAfterFailure = (user, { maxFailedAttempts, lockMinutes }, now = new Date()) => {
  const attempts = (user.failed_login_attempts ?? 0) + 1;
  return {
    attempts,
    lockedUntil: attempts >= maxFailedAttempts ? new Date(now.getTime() + lockMinutes * 60000) : (user.locked_until ?? null)
  };
};
```

Moraleja, y es el argumento más fuerte de todo este documento: **las reglas de negocio escondidas en
la infraestructura no se pueden testear, y lo que no se testea se rompe en silencio.**

---

## O — Abierto/cerrado

Se aplica donde las variantes **crecen de verdad**; donde el conjunto es chico y cerrado, gana lo simple.

**Sí, registro/estrategia:** proveedores de email (`createEmailSender`) y transportes del bus
(`createAdapter`). Sumar uno es una clase y un `case`, sin tocar a quien los usa.

**No, conjunto cerrado a propósito:** los canales de notificación son dos (`IN_APP`, `EMAIL`) y
`deliver()` despacha con dos `if`. Un registro dinámico de canales para dos casos fijos es ceremonia:
más difícil de leer que el `if` y sin beneficio. Si los canales empiezan a crecer (push, SMS,
WhatsApp), ese es el momento de volver a un registro —y el cambio es local a `delivery`.

---

## L — Sustitución de Liskov

`BaseRepository` **no expone un CRUD genérico**. Da los bloques de construcción (protegidos, con
prefijo `_`) y cada repositorio declara arriba de ellos **solo las operaciones que su tabla admite**:

```
BaseRepository  → _findByPk, _findOne, _findAll, _count, _exists, _create,
                  _updateWhere, _updateByPk, _destroyWhere, _bulkCreate,
                  _paginate, _searchWhere, _safeSortBy        (ninguno público)
├── NotificationRepository  → findInboxPaginated, markRead, createInAppOnce, markSent, markFailed…
├── UserRepository          → findByEmailHashWithPassword, changeStatus, applyLoginFailure…
├── PersonRepository        → findByUserId, updateProfile, isNationalIdTakenByAnother…
└── AuditLogRepository      → append + lecturas  (append-only: no existe update ni delete)
```

Antes, la base traía `findAll`, `findOne`, `create`, `update`, `delete`, `bulkUpdate`, `bulkDelete`…
públicos. Dos consecuencias:

1. `AuditLogRepository` **no podía extenderla** (y el archivo lo decía: *"NO extiende BaseRepository a
   propósito"*). Un rastro append-only que hereda `update`/`delete` tiene que sobreescribirlos para
   lanzar "no soportado", y ahí el hijo deja de poder reemplazar al padre. Hoy extiende la base como
   todos, sin heredar nada que no pueda cumplir.
2. Cualquier service podía escribir `repo.update(data, { status: { [Op.in]: [...] } })` y hablar el
   idioma de Sequelize.

**Regla práctica:** un override acepta los mismos argumentos que el padre y no lanza errores que el
padre no lanza. Si un hijo "no puede" hacer algo del padre, la jerarquía está mal.

---

## I — Segregación de interfaces

El contrato mínimo se declara con `Pick<typeof repo, 'a' | 'b'>` y se verifica en **dos lugares**:

1. **El tipo de cada dependencia nombra exactamente los métodos que el service usa**, y lo revisa
   `tsc`. Hasta la migración a TypeScript esto solo se podía documentar en el JSDoc del constructor;
   ahora es un tipo:

   ```ts
   // eslint-disable-next-line @typescript-eslint/no-namespace
   namespace NotificationDeliveryService {
     export type NotificationRepositoryPort = Pick<
       typeof notificationRepository,
       'createInAppOnce' | 'createPendingEmail' | 'findEmailBySourceEvent' | 'markSent' | 'markFailed'
     >;
     export type EmailSenderPort = Pick<typeof emailSender, 'send'>;
     export type UserDirectoryPort = Pick<typeof userDirectory, 'findContact'>;

     export interface Deps {
       notificationRepository?: NotificationRepositoryPort;
       emailSender?: EmailSenderPort;
       userDirectory?: UserDirectoryPort;
     }
   }
   ```

   Una guarda rechaza un campo anotado `: typeof xRepository`, o sea la forma COMPLETA del
   repositorio: si este cambia la firma de un método que el service ni usa, el service rompería igual.

2. **Los dobles de los tests son el contrato ejecutable.** Si el service empieza a usar un método que
   el doble no tiene, el test falla. Un doble de repositorio de cinco métodos es la prueba de que el
   service depende de cinco métodos y no de los treinta de la tabla.

Los **puertos son chicos a propósito**: `EmailSender` tiene un método. Un doble de test es
`{ send: jest.fn() }`.

Y los **repositorios hablan el idioma del negocio**, que es la otra mitad de I: `findEmailBySourceEvent(id)`
en vez de `findAll(where)`. Un `findAll(where)` genérico obliga al service a conocer el lenguaje de
consultas del ORM.

---

## Checklist para algo nuevo

- [ ] El service recibe repositorios, puertos y colaboradores por `constructor(deps = {})` y los usa
      con `this.`.
- [ ] El JSDoc de `deps` lista los métodos que realmente usa de cada dependencia.
- [ ] Exporta instancia **y** clase: `module.exports = Object.assign(new XService(), { XService });`
- [ ] Nada de `sequelize` ni de SDKs de proveedores en el service. Si falta un filtro o un `include`,
      se agrega un método con nombre de negocio al repositorio.
- [ ] El repositorio extiende `BaseRepository`, expone solo lo que su tabla admite y recibe/devuelve
      datos de dominio (camelCase): los nombres de columna no salen de ahí.
- [ ] Los estados y catálogos salen de `src/constants/domain-enums.ts`.
- [ ] Proveedor externo nuevo → puerto + adaptador en `src/infra/`, llamando por `callProvider`.
- [ ] Hay un test unitario del service con dobles (sin base de datos y sin `jest.mock`).
- [ ] Si el service mezcla responsabilidades, se divide y el original queda como fachada que delega.
- [ ] `pnpm test` en verde, incluidas las guardas (`pnpm run test:arch`).

---

## Cómo se verifica

`tests/guards/solid-architecture.test.ts` lee el código fuente (no lo carga) y falla si:

| Regla | Principio |
| --- | --- |
| `sequelize` se importa fuera de la capa de persistencia | D |
| La capa de aplicación importa un `*.model.ts` o `#schemas` | D |
| La capa de aplicación llama `findAll` / `findOne` / `findOrCreate` / `destroy` / `save` / `bulk*` | I, D |
| Alguien usa los helpers `_*` del repositorio base fuera de un repositorio | L |
| El SDK de un proveedor (`@aws-sdk/*`, `bcryptjs`, `ioredis`, `nodemailer`, `twilio`…) se importa fuera de un `infra/` o `adapters/` | D |
| Un service usa repositorios o puertos sin `constructor(deps = {})` | D |
| Un service exporta la instancia sin la clase | D |
| Un enum de dominio se declara en un `*.model.ts` | D |
| Un repositorio no extiende `BaseRepository` | L |
| `BaseRepository` expone algún método público (volvió el CRUD genérico) | L, I |
| Un repositorio lanza "no soportado" | L |
| Un controller importa un repositorio | capas |
| Un service toca `req` / `res` | capas |
| Un handler de eventos consulta la base en vez de delegar en un service | capas |
| `packages/shared` importa algo de `services/` | fronteras |
| Un servicio importa archivos de otro servicio | fronteras |

Cuando una guarda falla, la corrección casi siempre es **mover** el código a su capa. Relajar la
guarda es el último recurso y se discute aparte.

Lo que la guarda **no** puede medir (y queda a criterio de revisión): si un service mezcla
responsabilidades. Como referencia, hoy ninguno pasa de ~200 líneas.

---

## Camino a hexagonal

Con lo anterior, pasar a hexagonal o Clean es sobre todo **mover y renombrar**:

| Hoy (capas + SOLID) | Hexagonal |
| --- | --- |
| Sub-services de una fachada (`notification-delivery`) | `application/use-cases/` |
| Contrato del repositorio documentado en `deps` | `domain/ports/` (interfaces) |
| Repositorios (`extends BaseRepository`) | `infrastructure/adapters/sequelize/` |
| `EmailSender` / `UserDirectory` / `PasswordHasher` + sus adaptadores | Puertos de salida + `infrastructure/adapters/` (ya está así) |
| `Object.assign(new X(), { X })` con defaults en el constructor | *Composition root* que arma el grafo en un solo lugar |

No se adelanta ese paso sin una necesidad real: hoy el default en el constructor da testabilidad y
punto de reemplazo sin pagar el costo de mantener un composition root.

> **Lo que falta, y es deliberado:** no hay *Unit of Work* (puerto de transacciones). Los flujos
> actuales escriben en una sola tabla por operación, así que una abstracción de transacciones no
> resolvería un problema de hoy. Cuando aparezca una operación que tenga que escribir en dos tablas
> de forma atómica, el lugar es `packages/shared/src/database/unit-of-work.ts` con
> `this.unitOfWork.run(async () => …)` y el repositorio tomando la transacción activa por contexto
> asíncrono — no `transaction` pasado a mano por los services.
