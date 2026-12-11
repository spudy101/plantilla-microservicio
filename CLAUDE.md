# plantilla-microservicio

Monorepo pnpm de microservicios **Node 20+ / Express / Sequelize (Postgres)**: api-gateway, iam,
person, notification y audit, más `packages/shared` (infraestructura transversal sin negocio).

El criterio general de diseño está en `.claude/CLAUDE.md` y en el skill `layered-backend`. Este
archivo cubre solo lo propio de este repositorio.

## Comandos

| Qué | Comando |
| --- | --- |
| Desarrollo (todos los servicios) | `pnpm dev` |
| Un servicio | `pnpm dev:iam` · `dev:person` · `dev:notification` · `dev:audit` · `dev:gateway` |
| **Guardas de arquitectura** (rápido, sin BD) | `pnpm run test:arch` |
| Tests (guardas + todos los paquetes) | `pnpm test` |
| Tests de un paquete | `pnpm --filter @plantilla/iam-service test` |
| Lint | `pnpm lint` |
| Infraestructura local | `pnpm docker:infra` (Postgres + Redis) |
| Migraciones / seeders | `pnpm db:migrate` · `pnpm db:seed` |

Los tests no necesitan Postgres ni Redis: SQLite en memoria, bus en memoria y claves RSA efímeras.

## Dónde mirar antes de cambiar algo

- `docs/solid.md`: **inversión de dependencias, puertos y adaptadores**, responsabilidad única y qué
  verifica cada guarda. Es el documento de criterio de este repo.
- `docs/conventions.md`: capas, plantillas de service / repositorio / puerto, cómo agregar un endpoint
  o un servicio nuevo.
- `docs/architecture.md`: por qué estos servicios, datos, comunicación, arranque.
- `docs/events.md`, `docs/auth.md`: bus de eventos y autenticación.

Si el código contradice un documento, uno de los dos está mal: se arregla en el mismo cambio.

## Reglas de este repo (verificadas por `tests/guards/solid-architecture.test.js`)

- **`sequelize` solo en la capa de persistencia**: `src/schemas/` de cada servicio y
  `packages/shared/src/{repositories,database,config/database.config.js}`.
- **Los `where`, los `include` y los nombres de columna no salen del repositorio.** Si un service
  necesita otro filtro, se agrega un método con **nombre de negocio** al repositorio. Los repositorios
  reciben y devuelven datos de dominio en camelCase.
- **Todo repositorio extiende `BaseRepository`**, que no tiene CRUD genérico público: solo helpers
  protegidos (`_findOne`, `_paginate`, `_updateByPk`…). Cada tabla declara únicamente las operaciones
  que admite (`audit_logs` es append-only y no declara ningún update).
- **Los services reciben repositorios y puertos por `constructor(deps = {})`** con el real como
  default, y exportan instancia + clase:
  `module.exports = Object.assign(new XService(), { XService });`
- **El JSDoc de `deps` lista los métodos que el service realmente usa** de cada dependencia (es el
  contrato mínimo; en JS no hay `Pick<>`).
- **El SDK de un proveedor externo solo se importa en un `src/infra/` o en un `adapters/`.** Correo,
  SMS, push, hash de contraseñas, cache y llamadas a otros servicios van detrás de un puerto; el
  adaptador es quien llama a `callProvider` (`packages/shared/src/infra/provider-call.util.js`).
- **Los enums de dominio viven en `src/constants/domain-enums.js`**, no en los `*.model.js`.
- Los controllers no importan repositorios; los services no tocan `req`/`res`; los handlers de
  eventos delegan en un service.
- `packages/shared` no importa nada de `services/`, y un servicio no importa archivos de otro
  (se hablan por eventos o por `ServiceClient` contra `/internal`).

Si una guarda falla, la corrección es **mover** el código a su capa. Relajar la guarda se discute aparte.

## Convenciones

- Un test unitario del service con dobles (`new XService({ xRepository: { … } })`) por cada regla
  nueva: sin base de datos y **sin `jest.mock`**.
- `process.env` solo en `config/`; `require('#config/index')` es el primer require de `app.js`/`server.js`.
- Entrada con `express-validator` (`{ message, hint }`); salida con DTOs campo por campo, nunca spread
  de instancias; PII enmascarada para admin/operador.
- Éxito con `ApiResponse`, error con `throw AppError.x(...)` (el handler global traduce a HTTP).
- Eventos después del commit, con `publishSafe` para efectos no críticos.
- Documentación, comentarios y mensajes de commit **en español**. Commits `tipo(área): descripción`.
- Archivos kebab-case con sufijo de capa; los de `src/infra/` nombran la capacidad, no el proveedor.
