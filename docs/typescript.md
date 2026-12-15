# TypeScript en este monorepo

> Cómo corre, cómo se compila y las reglas del código. El criterio de diseño (capas, puertos,
> inversión de dependencias) no cambió: sigue en [`solid.md`](solid.md) y en
> [`conventions.md`](conventions.md).

Todo `src/` de los 6 paquetes es TypeScript en **modo estricto completo**, y hay una guarda que lo
verifica (`no queda JavaScript en src/`). Lo que sigue en `.js` está fuera de `src/` y es a propósito:

| Qué | Por qué |
| --- | --- |
| `.eslintrc.js`, `jest.config.js`, `jest.preset.js` | Node los carga directo, sin pasar por tsc |
| `services/*/migrations/`, `services/*/seeders/` | Son de `sequelize-cli` y desaparecen con la migración a Prisma; están fuera del programa de TS y de las guardas |

## Cómo corre

| Necesidad | Herramienta | Comando |
| --- | --- | --- |
| Desarrollo con hot-reload | `nodemon` + `tsx` (ejecuta los `.ts` sin compilar) | `pnpm dev` · `pnpm dev:iam` … |
| Revisar tipos | `tsc` sobre app + tests + scripts | `pnpm typecheck` |
| Build | `tsc -b` por paquete, en orden topológico | `pnpm build` |
| Producción | `node` sobre el build | `pnpm --filter @plantilla/x start` |
| Tests | Jest + `ts-jest` (solo transpila) | `pnpm test` |
| Migraciones / seeders | `sequelize-cli` a través de `tsx` | `pnpm db:migrate` · `pnpm db:seed` |
| Claves locales | `scripts/generate-keys.util.ts` vía `tsx` | `pnpm keys:generate` |

> `pnpm typecheck` compila antes (`pnpm build`): un servicio typechequea contra el **`.d.ts`** de
> `packages/shared`, no contra sus fuentes.

## Resolución de módulos: la condición `development`

Los imports del código **no cambiaron** con la migración: siguen siendo
`@plantilla/shared/utils/app-error.util` y `#schemas/repositories/user.repository`. Lo que cambió es a
qué apuntan, según quién resuelva:

```jsonc
// packages/shared/package.json
"exports": {
  "./*": {
    "types":       "./dist/*.d.ts",  // tsc
    "development": "./src/*.ts",     // tsx (dev) y ts-jest (tests)
    "default":     "./dist/*.js"     // node, en producción
  }
}
```

Los `imports` (`#config/*`, `#schemas/*`…) de cada servicio tienen la misma forma, con `types`
apuntando a las fuentes porque son del mismo paquete.

Quién activa cada condición:

- **dev**: `nodemon --exec "tsx --conditions development src/server"` → las fuentes `.ts`, sin build.
- **tests**: `testEnvironmentOptions.customExportConditions` en `jest.preset.js` → las fuentes, así que
  `pnpm test` **no** depende de haber compilado. Hay que repetir `'node'` y `'require'` en esa lista
  porque la opción reemplaza los valores por defecto.
- **producción**: `node dist/server.js` → sin condiciones extra, cae en `default` → `dist`.

`tsconfig.base.json` usa `module`/`moduleResolution` **`node16`** (y no `node10`, como la plantilla de
referencia, que es un solo paquete sin estos mapas): es lo que hace que tsc entienda `exports` e
`imports`. Emite CommonJS porque ningún `package.json` declara `"type": "module"`.

## Reglas del código

1. **`export =` y no `export default` en los módulos de un solo valor.** Un `export default` compila a
   `exports.default`, y acá hay dos consumidores que hacen `require()` crudo y esperan el valor
   directo: `sequelize-cli` con `src/config/database.ts`, y `database.factory` con cada
   `*.model.ts`. Los módulos que exportan varias cosas usan exports con nombre, que en CommonJS es
   exactamente lo mismo que antes. Pasar todo a `export default` se evalúa cuando se vaya
   sequelize-cli (migración a Prisma).
2. **`import x = require()` no se usa nunca** (lo prohíbe ESLint). Para una carga diferida va
   `require()` a secas, siempre con un cast explícito al tipo del módulo.
3. **Un `require` donde el orden importa.** `config/index.ts` carga `@plantilla/shared/config/env` con
   `require` a propósito: TypeScript **iza** todos los `import` al principio del archivo, así que un
   import se evaluaría ANTES de `dotenv.config()` y leería un `process.env` vacío. Lo mismo con
   `require('../package.json')`, que como import metería un archivo de fuera del `rootDir` al programa.
4. **Sin `any` salvo que esté justificado en un comentario.** En los tests la laxitud vive en un
   `as unknown as Deps` localizado: los dobles son parciales a propósito (cada caso implementa solo lo
   que usa, SOLID: I).
5. **Tipos asociados a una clase, en un `namespace` fusionado** (`XService.Deps`,
   `XService.XRepositoryPort`). Es lo que permite declarar el contrato mínimo al lado de quien lo usa.
6. **Las columnas de cada tabla se declaran a mano** en el namespace del modelo
   (`defineX.Attributes`, `.CreationAttributes`, `.Instance`). Dos cosas que hay que recordar:
   - con `underscored: true` la **columna** es `created_at` pero el **atributo** que devuelve Sequelize
     es `createdAt` (se verificó contra `getAttributes()`);
   - el `defaultScope` de `users` excluye `password_hash`: el tipo lo declara igual y el comentario
     dice que solo llega con el scope `withPassword`.
7. `pnpm typecheck && pnpm lint && pnpm test` en verde antes de commitear.

## Piezas nuevas que trajo la migración

- `packages/shared/src/types/express.d.ts` — lo que los middlewares agregan a `req` (`user`,
  `correlationId`, `sourceService`, `gatewayRoute`). Es una declaración **ambiente y autocontenida**:
  aplica a cualquier paquete que la sume a su `include`, y por eso cada `tsconfig.json` de servicio
  incluye `../../packages/shared/src/types/*.d.ts`. Un `.d.ts` no se emite a `dist`, así que no
  alcanza con que shared lo tenga.
- `packages/shared/src/utils/error-message.util.ts` — `errorMessage(e)`, `errorName(e)`,
  `errorStack(e)`. Con `strict`, lo que llega a un `catch` es `unknown`.
- `packages/shared/src/http/auth-user.util.ts` — `requireAuthUser(req)`: el usuario autenticado
  tipado, o 401 si a la ruta se le olvidó el middleware (antes era un `TypeError` → 500).
- `packages/shared/src/events/event-adapter.ts` — el puerto del transporte de eventos, solo tipos.
- `jest.preset.js` — los 5 `jest.config.js` de los servicios eran byte a byte idénticos y el plumbing
  de TypeScript habría quedado repetido cinco veces.

## Trampas que costaron un rato

- **`tsBuildInfoFile` tiene que estar DENTRO de `outDir`**, y declararse en el tsconfig de cada
  paquete y no en el base: un path relativo en un config extendido se resuelve contra **ese** archivo,
  o sea contra la raíz del repo. Sin esto, borrar `dist/` dejaba el `.tsbuildinfo` diciendo que estaba
  todo al día: `tsc -b` no volvía a emitir y quedaba un `dist` sin los `.d.ts`.
- **ESLint 8 no mira los `.ts` sin `--ext .js,.ts`** y no avisa: el lint pasaba sin haber analizado
  nada.
- **Un array en `exports`/`imports` NO hace fallback por existencia de archivo**: Node toma el primer
  elemento y falla si no está. Por eso el mapa de cada paquete cambió junto con sus archivos, en el
  mismo commit, y no con una lista `[".ts", ".js"]`.
- **El tipo inferido de `express.Router()` no se puede nombrar** al emitir `.d.ts` con el layout
  aislado de pnpm (referencia un paquete transitivo): por eso va anotado,
  `const router: Router = express.Router()`.

## Lo que queda fuera a propósito

- **El ORM.** Sequelize se mantiene; la migración a Prisma es la fase siguiente y, gracias a los
  repositorios, toca `src/schemas/` y `packages/shared/src/{repositories,database}` y nada más.
- **Migraciones y seeders**, que se van con sequelize-cli.
- **Pasar los módulos de un solo valor a `export default`** (ver regla 1).
