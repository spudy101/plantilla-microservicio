# plantilla-microservicio

Monorepo pnpm de microservicios **Node 24+ / TypeScript estricto / Express / Sequelize (Postgres)**: api-gateway, iam,
person, notification y audit, más `packages/shared` (infraestructura transversal sin negocio).

El criterio general de diseño está en `.claude/CLAUDE.md` y en el skill `layered-backend`. Este
archivo cubre solo lo propio de este repositorio.

## Comandos

| Qué | Comando |
| --- | --- |
| Desarrollo (todos los servicios) | `pnpm dev` |
| Un servicio | `pnpm dev:iam` · `dev:person` · `dev:notification` · `dev:audit` · `dev:gateway` |
| **Guardas de arquitectura** (rápido, sin BD) | `pnpm run test:arch` |
| Tipos | `pnpm typecheck` (compila y revisa todo el monorepo) |
| Build | `pnpm build` |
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
- `docs/typescript.md`: cómo corre y se compila TypeScript, la condición `development` de los
  `exports`/`imports`, y las reglas del código (por qué `export =` y por qué un `require` en config).
- `docs/events.md`, `docs/auth.md`: bus de eventos y autenticación.

Si el código contradice un documento, uno de los dos está mal: se arregla en el mismo cambio.

## Reglas de este repo (verificadas por `tests/guards/solid-architecture.test.ts`)

- **`sequelize` solo en la capa de persistencia**: `src/schemas/` de cada servicio y
  `packages/shared/src/{repositories,database,config/database.config.ts}`.
- **Los `where`, los `include` y los nombres de columna no salen del repositorio.** Si un service
  necesita otro filtro, se agrega un método con **nombre de negocio** al repositorio. Los repositorios
  reciben y devuelven datos de dominio en camelCase.
- **Todo repositorio extiende `BaseRepository`**, que no tiene CRUD genérico público: solo helpers
  protegidos (`_findOne`, `_paginate`, `_updateByPk`…). Cada tabla declara únicamente las operaciones
  que admite (`audit_logs` es append-only y no declara ningún update).
- **Los services reciben repositorios y puertos por `constructor(deps = {})`** con el real como
  default, y exportan instancia + clase:
  `export = Object.assign(new XService(), { XService });`
- **Cada service tipa cada dependencia con el contrato mínimo**: `Pick<typeof xRepository, 'a' | 'b'>`,
  solo los métodos que llama. Lo verifica una guarda (antes era un JSDoc, porque en JS no había tipos).
- **El SDK de un proveedor externo solo se importa en un `src/infra/` o en un `adapters/`.** Correo,
  SMS, push, hash de contraseñas, cache y llamadas a otros servicios van detrás de un puerto; el
  adaptador es quien llama a `callProvider` (`packages/shared/src/infra/provider-call.util.ts`).
- **Los enums de dominio viven en `src/constants/domain-enums.ts`**, no en los `*.model.ts`.
- Los controllers no importan repositorios; los services no tocan `req`/`res`; los handlers de
  eventos delegan en un service.
- `packages/shared` no importa nada de `services/`, y un servicio no importa archivos de otro
  (se hablan por eventos o por `ServiceClient` contra `/internal`).

Si una guarda falla, la corrección es **mover** el código a su capa. Relajar la guarda se discute aparte.

## Convenciones

- Un test unitario del service con dobles (`new XService({ xRepository: { … } })`) por cada regla
  nueva: sin base de datos y **sin `jest.mock`**.
- `process.env` solo en `config/`; `import './config'` es el primer import de `app.ts`/`server.ts` (y en
  `config/index.ts` shared se carga con `require`, porque los `import` se izan: ver `docs/typescript.md`).
- Entrada con `express-validator` (`{ message, hint }`); salida con DTOs campo por campo, nunca spread
  de instancias; PII enmascarada para admin/operador.
- Éxito con `ApiResponse`, error con `throw AppError.x(...)` (el handler global traduce a HTTP).
- Eventos después del commit, con `publishSafe` para efectos no críticos.
- Documentación, comentarios y mensajes de commit **en español**. Commits `tipo(área): descripción`.
- Archivos kebab-case con sufijo de capa; los de `src/infra/` nombran la capacidad, no el proveedor.
