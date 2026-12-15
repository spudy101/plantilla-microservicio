# Plantilla Microservicio — Node.js + TypeScript (monorepo pnpm)

> Plantilla base para arrancar sistemas en **microservicios** con el núcleo transversal ya resuelto:
> **API Gateway, identidad propia (JWT RS256 + sesiones con refresh rotativo), RBAC, eventos
> durables (Redis Streams / SNS+SQS), auditoría centralizada, notificaciones y cifrado de PII**.
>
> Es la versión distribuida de [`plantilla-base`](https://github.com/spudy101/plantilla-base): mismas
> convenciones (capas, DTOs, `AppError`/`ApiResponse`, `logAudit`, kebab-case), partidas en servicios
> independientes que se comunican por eventos.

[![Node.js](https://img.shields.io/badge/Node.js-v24+-green.svg)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-blue.svg)](https://www.typescriptlang.org/)
[![pnpm](https://img.shields.io/badge/pnpm-workspaces-orange.svg)](https://pnpm.io/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-v16-blue.svg)](https://www.postgresql.org/)
[![Redis](https://img.shields.io/badge/Redis-Streams-red.svg)](https://redis.io/)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

## 📋 Tabla de contenidos

- [Arquitectura](#️-arquitectura)
- [Servicios](#-servicios)
- [Estructura](#-estructura)
- [Puesta en marcha](#-puesta-en-marcha)
- [Flujo de ejemplo](#-flujo-de-ejemplo)
- [SOLID y dependencias](#-solid-y-dependencias)
- [Testing y calidad](#-testing-y-calidad)
- [Documentación](#-documentación)
- [Qué falta / próximos pasos](#-qué-falta--próximos-pasos)

---

## 🏛️ Arquitectura

```
                         ┌──────────────────────────┐
  Cliente / Front  ───▶  │       api-gateway :4000  │  JWT (pública) · rate limit · correlationId
                         └────────────┬─────────────┘  bloquea /internal
          ┌─────────────────┬─────────┴───────┬────────────────────┐
          ▼                 ▼                 ▼                    ▼
   iam-service:4001  person-service:4002  notification:4003   audit-service:4004
   (emite JWT)       (PII cifrada)        (in-app + email)    (append-only)
          │                 │                 ▲                    ▲
          └──── publica ────┴──── eventos ────┴──── audit.log.recorded (todos) ──┘
                        Redis Streams (local) │ SNS + SQS (AWS)

   PostgreSQL: una instancia, UN ESQUEMA POR SERVICIO (iam, person, notification, audit)
```

**Principios**

| Principio | Cómo se aplica |
| --- | --- |
| Cada servicio es dueño de sus datos | Esquema propio; nunca JOIN contra tablas de otro servicio. Las referencias cruzadas (`user_id`) son lógicas, sin FK. |
| Eventos antes que llamadas síncronas | Lo que "pasó" se publica (`iam.user.registered`); quien le interesa reacciona. HTTP interno solo cuando hace falta la respuesta. |
| Zero-trust | El gateway valida el JWT para cortar temprano, **y cada servicio lo vuelve a verificar** con la clave pública. |
| Solo IAM firma tokens | Clave privada RS256 únicamente en `iam-service`; el resto solo tiene la pública. |
| Trazabilidad de punta a punta | `X-Correlation-Id` viaja gateway → servicio → evento → handler → auditoría. |
| Idempotencia | El bus entrega "al menos una vez"; los consumidores deduplican por `eventId` (Redis) y con restricciones `UNIQUE` en BD. |
| La lógica de negocio no importa infraestructura | La recibe por `constructor(deps = {})`. Base de datos, correo, hash de contraseñas y llamadas a otros servicios viven detrás de puertos; cambiar el proveedor no toca un service. Verificado por `pnpm run test:arch`. |

Detalle: [`docs/architecture.md`](docs/architecture.md).

---

## 🧩 Servicios

| Servicio | Puerto | Responsabilidad | Publica | Consume |
| --- | --- | --- | --- | --- |
| **api-gateway** | 4000 | Entrada única, ruteo por prefijo, JWT, rate limit | — | — |
| **iam-service** | 4001 | Registro, login, refresh rotativo con detección de reuso, logout, bloqueo de usuarios, roles | `iam.user.registered`, `iam.user.logged-in`, `iam.user.status-changed`, `iam.session.revoked` | — |
| **person-service** | 4002 | Perfil personal (documento y teléfono cifrados) | `person.person.created`, `person.person.updated` | `iam.user.registered` |
| **notification-service** | 4003 | Bandeja in-app + email (SES o consola) | — | `iam.user.registered`, `iam.session.revoked`, `iam.user.status-changed`, `notification.notification.requested` |
| **audit-service** | 4004 | Rastro de auditoría centralizado e inmutable | — | `audit.log.recorded` (de todos) |
| **@plantilla/shared** | — | BaseApp/BaseServer, middlewares, utils, event bus, cliente HTTP interno | | |

### Endpoints (vía gateway `http://localhost:4000`)

| Método | Ruta | Acceso |
| --- | --- | --- |
| POST | `/api/v1/auth/register` · `/login` · `/refresh` | público |
| POST/GET | `/api/v1/auth/logout` · `/api/v1/auth/me` | autenticado |
| GET/PATCH | `/api/v1/admin/users[/:id[/status]]`, `/api/v1/admin/roles` | RBAC `users` / `roles` |
| GET/PUT | `/api/v1/persons/me` | autenticado (dueño) |
| GET | `/api/v1/admin/persons[/:id]` | RBAC `persons:read` (PII enmascarada) |
| GET/PATCH | `/api/v1/notifications`, `/unread-count`, `/:id/read`, `/read-all` | autenticado (dueño) |
| POST | `/api/v1/admin/notifications` | RBAC `notifications:create` |
| GET | `/api/v1/admin/audit-logs[/:id]` | RBAC `audit:read` |

Cada servicio publica su OpenAPI en `GET /docs` (p.ej. `http://localhost:4001/docs` en desarrollo).

---

## 📁 Estructura

```
.
├── packages/
│   └── shared/                     # @plantilla/shared — infraestructura transversal
│       └── src/
│           ├── base/               # BaseApp (pipeline Express + /health + /docs), BaseServer (arranque/apagado)
│           ├── config/             # env.ts (fail-fast), database.config.ts
│           ├── constants/          # http, rbac (matriz), events (catálogo de eventos)
│           ├── database/           # createDatabase (carga *.model.ts), ensure-schema
│           ├── events/             # EventBus + adapters (memory | redis-streams | sns-sqs), idempotencia
│           ├── http/               # ServiceClient (llamadas internas con correlationId + API key + retries)
│           ├── infra/              # callProvider (timeout/reintentos/log de todo SDK externo), cliente Redis
│           ├── middlewares/        # correlation, security, auth, rbac, rate-limit, audit-context, error…
│           ├── repositories/       # BaseRepository (sin CRUD genérico: solo helpers protegidos)
│           ├── utils/              # app-error, app-response, logger(+logAudit), jwt, encryption, hash, masking…
│           ├── validators/         # BaseValidator
│           └── dtos/               # MetadataDTO / ListResponseDTO
├── services/
│   ├── api-gateway/
│   └── <x>-service/
│       ├── src/
│       │   ├── config/             # index.ts (carga .env — SIEMPRE el primer import), database.ts (sequelize-cli)
│       │   ├── constants/          # domain-enums.ts: estados y catálogos del dominio (única puerta)
│       │   ├── infra/              # PUERTOS + adaptadores: email-sender, user-directory, password-hasher
│       │   ├── schemas/            # CAPA DE DATOS: models/ + repositories/ + index.ts (conexión)
│       │   ├── modules/<dominio>/  # controllers/ services/ routes/ dtos/ validators/ policies/
│       │   ├── events/index.ts     # handlers de eventos que consume
│       │   ├── docs/openapi.ts
│       │   ├── app.ts              # extiende BaseApp: monta rutas
│       │   └── server.ts           # BaseServer: Redis → BD → bus → workers → HTTP
│       ├── migrations/ · seeders/ · scripts/ensure-schema.ts
│       ├── tests/                  # jest: SQLite en memoria + bus en memoria + claves efímeras
│       └── .env.example
├── docker/                         # service.Dockerfile (uno para todos) + entrypoint.sh
├── docker-compose.yml              # Postgres + Redis + 5 servicios
├── scripts/generate-keys.util.ts   # genera claves y crea services/*/.env
├── tests/guards/                   # guardas de arquitectura del monorepo (pnpm run test:arch)
└── docs/
```

Los imports internos usan **subpath imports** de Node (`#schemas/...`, `#modules/...`, `#config/...`)
en vez de `../../../../`, y el paquete compartido se importa por ruta: `@plantilla/shared/utils/app-error.util`.

---

## 🚀 Puesta en marcha

**Requisitos:** Node 24+, pnpm 9+ (`corepack enable`), Docker.

```bash
# 1. Dependencias (la primera vez genera pnpm-lock.yaml: versiónalo)
pnpm install

# 2. Claves y .env de cada servicio (RSA, AES, pepper, API key interna, password del admin)
pnpm keys:generate
```

### Opción A — todo en Docker

```bash
docker compose up -d --build        # migra y siembra automáticamente
curl http://localhost:4000/health   # estado del gateway + cada servicio
```

### Opción B — servicios en local con hot-reload

```bash
pnpm docker:infra     # solo Postgres + Redis
pnpm db:migrate       # crea esquemas y tablas de cada servicio
pnpm db:seed          # roles + admin inicial
pnpm dev              # los 5 servicios con nodemon (o pnpm dev:iam, dev:gateway, …)
```

Credenciales del admin inicial: `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` en `services/iam-service/.env`.

---

## 🔁 Flujo de ejemplo

```bash
# Registro → iam publica iam.user.registered
curl -X POST localhost:4000/api/v1/auth/register -H 'Content-Type: application/json' \
  -d '{"email":"ana@example.com","password":"Segura#2026x","firstName":"Ana","lastName":"Pérez"}'

#   person-service      → crea el perfil
#   notification-service→ bienvenida in-app + email
#   audit-service       → guarda USER_REGISTERED (mismo correlationId en todo)

TOKEN=$(curl -s -X POST localhost:4000/api/v1/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"ana@example.com","password":"Segura#2026x"}' | jq -r .data.accessToken)

curl localhost:4000/api/v1/persons/me      -H "Authorization: Bearer $TOKEN"
curl localhost:4000/api/v1/notifications   -H "Authorization: Bearer $TOKEN"
```

---

## 🧩 SOLID y dependencias

La regla que ordena todo el código: **la lógica de negocio no importa infraestructura, la recibe.**

```js
class NotificationDeliveryService {
  constructor(deps = {}) {
    this.notifications = deps.notificationRepository ?? notificationRepository;
    this.emailSender = deps.emailSender ?? emailSender;      // puerto EmailSender, no SES
    this.userDirectory = deps.userDirectory ?? userDirectory; // puerto, no una llamada HTTP
  }
}
module.exports = Object.assign(new NotificationDeliveryService(), { NotificationDeliveryService });
```

Un service no sabe que la base es Postgres con Sequelize, que el correo sale por SES, que la
contraseña se hashea con bcrypt ni que el email de un usuario se pide a iam por HTTP. Cada una de
esas capacidades tiene un **puerto** y su **adaptador** en el `src/infra/` del servicio dueño:

| Puerto | Adaptadores hoy | Cambiar de proveedor = |
| --- | --- | --- |
| `EmailSender` | `ConsoleEmailSender`, `SesEmailSender` | otra clase `extends EmailSender` + un `case` en `createEmailSender` |
| `UserDirectory` | `IamUserDirectory` (HTTP `/internal`) | otro adaptador (cache local, gRPC…) |
| `PasswordHasher` | `BcryptPasswordHasher` | otro adaptador (argon2, KMS) |
| `EventBus` (transporte) | memory · redis-streams · sns-sqs | `EVENT_BUS_DRIVER` |

**Ningún service y ningún test de negocio cambia en ninguno de esos casos.** Por eso los services se
testean con dobles de tres líneas, sin base de datos, sin AWS y sin `jest.mock`.

Las fronteras no dependen de la buena voluntad: `pnpm run test:arch` analiza el código fuente y
falla si alguien importa `sequelize` en un service, llama a un SDK fuera de un `infra/`, usa un
repositorio sin inyectarlo o esconde una regla de negocio en la capa de datos.

Detalle completo, con el antes/después de cada principio: [`docs/solid.md`](docs/solid.md).

---

## 🧪 Testing y calidad

```bash
pnpm typecheck   # compila el monorepo y revisa los tipos en modo estricto
pnpm test        # guardas de arquitectura + todos los paquetes (sin Postgres/Redis: SQLite + bus en memoria)
pnpm run test:arch  # solo las guardas SOLID / de capas (análisis estático, <2 s)
pnpm lint        # mismas reglas que plantilla-base (kebab-case, require-await, no-process-env…)
pnpm format
```

CI (`.github/workflows/ci.yml`): lint, typecheck, guardas, tests y build de la imagen Docker de cada servicio.

---

## 📚 Documentación

| Documento | Contenido |
| --- | --- |
| [`docs/architecture.md`](docs/architecture.md) | Decisiones, límites de cada servicio, datos, comunicación |
| [`docs/events.md`](docs/events.md) | Bus de eventos, sobre estándar, garantías, idempotencia, DLQ, catálogo |
| [`docs/auth.md`](docs/auth.md) | JWT RS256, sesiones, refresh rotativo, revocación, RBAC, llamadas internas |
| [`docs/conventions.md`](docs/conventions.md) | Capas, nombres, plantillas de código, **cómo agregar un endpoint o un servicio nuevo** |
| [`docs/solid.md`](docs/solid.md) | **Inversión de dependencias, puertos y adaptadores**, responsabilidad única, qué verifica cada guarda |

---

## 🗺️ Qué falta / próximos pasos

Esta plantilla prioriza el núcleo. Quedan fuera a propósito (y están en `plantilla-base` para portarlos
cuando un proyecto los necesite):

- **MFA** (TOTP/SMS) y login biométrico.
- **Doble aprobación (maker-checker)**.
- **Transactional outbox**: hoy los eventos se publican después del commit con `publishSafe`; si el
  broker cae justo ahí el evento se pierde (queda logueado). Para flujos críticos, guardar el evento
  en una tabla `outbox` dentro de la misma transacción y publicarlo con un worker.
- **Unit of Work** (puerto de transacciones): hoy cada operación escribe en una sola tabla, así que
  no hace falta. Ver el cierre de [`docs/solid.md`](docs/solid.md) para dónde iría cuando aparezca.
- Rate limit distribuido (store Redis) y tracing distribuido (OpenTelemetry).
- Infraestructura (Terraform): se adapta desde [`terraform-base`](https://github.com/spudy101/terraform-base)
  con un servicio ECS + ECR por microservicio, un topic SNS y una cola SQS (con DLQ) por consumidor.

## 📄 Licencia

MIT — ver [LICENSE](LICENSE).
