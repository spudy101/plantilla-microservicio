// tests/guards/solid-architecture.test.ts
//
// Guardas de arquitectura: analizan el CÓDIGO FUENTE (no lo cargan) y fallan si alguien
// rompe una de las fronteras que documenta docs/solid.md.
//
// Están acá y no en cada paquete porque son una regla del monorepo entero.
//
// Si una guarda falla, la corrección casi siempre es MOVER el código a su capa:
// la consulta al repositorio, el enum a constants/, la llamada al SDK a un infra/.
// Relajar la guarda es el último recurso y se discute aparte.
//
// Todo `src/` es TypeScript (ver docs/typescript.md) y hay una guarda que lo verifica. El `walk`
// sigue aceptando `.js` A PROPÓSITO: si alguien agrega uno, se analiza igual y además la guarda de
// "no queda JavaScript en src/" lo señala con nombre y apellido, en vez de ignorarlo en silencio.
// Por lo mismo, las regex siguen reconociendo las dos sintaxis de import y de export.

import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');

// dist: salida de `tsc`. generated: cliente del ORM generado — no es código del proyecto.
const IGNORED_DIRS = new Set(['node_modules', 'coverage', 'dist', 'generated', 'migrations', 'seeders', 'docs', '.git']);

/** Archivos de código del proyecto: `.js` o `.ts`, sin tests ni declaraciones de tipos sueltas. */
const isSourceName = (name: string): boolean =>
  /\.(js|ts)$/.test(name) && !/\.test\.(js|ts)$/.test(name) && !name.endsWith('.d.ts');

const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return IGNORED_DIRS.has(entry.name) ? [] : walk(full);
    }
    return isSourceName(entry.name) ? [full] : [];
  });

const rel = (file: string): string => path.relative(ROOT, file).split(path.sep).join('/');
const read = (file: string): string => fs.readFileSync(file, 'utf8');

// Todo el código de producción del monorepo: los src de packages y de services.
const sourceFiles = [...walk(path.join(ROOT, 'packages')), ...walk(path.join(ROOT, 'services'))].filter(file =>
  rel(file).includes('/src/')
);

// ─── Clasificación por capa (por el sufijo del archivo y su carpeta) ─────────

/** `.service.js` o `.service.ts`. */
const hasLayerSuffix = (file: string, layer: string): boolean => new RegExp(`\\.${layer}\\.(?:js|ts)$`).test(file);

const isService = (file: string): boolean => hasLayerSuffix(file, 'service');
const isRepository = (file: string): boolean =>
  hasLayerSuffix(file, 'repository') && !/repositories\/base\.repository\.(?:js|ts)$/.test(rel(file));
const isController = (file: string): boolean => hasLayerSuffix(file, 'controller');

/** Capa de aplicación: lo que NO debe conocer el ORM ni el SDK de un proveedor. */
const APPLICATION_LAYER = /\.(service|controller|validator|middleware|worker|policy|dto|templates)\.(?:js|ts)$/;
const isApplicationLayer = (file: string): boolean => APPLICATION_LAYER.test(file);

/** Capa de persistencia: lo único que puede hablar Sequelize. */
const PERSISTENCE_PATHS = [
  /\/src\/schemas\//,
  /^packages\/shared\/src\/repositories\/base\.repository\.(?:js|ts)$/,
  /^packages\/shared\/src\/database\//,
  /^packages\/shared\/src\/config\/database\.config\.(?:js|ts)$/
];
const isPersistenceLayer = (file: string): boolean => PERSISTENCE_PATHS.some(pattern => pattern.test(rel(file)));

/** Adaptadores de infraestructura: lo único que puede importar el SDK de un proveedor. */
const isInfraAdapter = (file: string): boolean => rel(file).includes('/src/infra/') || rel(file).includes('/adapters/');

// ─── Extracción de imports ──────────────────────────────────────────────────

// Solo imports de VALOR: `import type` queda fuera a propósito, porque trae tipos (las formas de las
// filas) y no acopla en tiempo de ejecución.
const SPECIFIER_PATTERNS: RegExp[] = [
  /require\(\s*['"]([^'"]+)['"]\s*\)/g, // CommonJS y cargas diferidas
  /^\s*import\s+(?!type[\s{])[^;]*?\sfrom\s+['"]([^'"]+)['"]/gm, // import de valor
  /^\s*import\s+['"]([^'"]+)['"]/gm, // import con solo efecto de borde
  /^\s*export\s+(?!type[\s{])[^;]*?\sfrom\s+['"]([^'"]+)['"]/gm, // re-export (barrel)
  /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g // import dinámico
];

const requiresOf = (source: string): string[] =>
  SPECIFIER_PATTERNS.flatMap(pattern => [...source.matchAll(pattern)].map(match => match[1] as string));

const list = (files: string[]): string[] => files.map(rel).sort();

describe('guardas — fronteras del monorepo', () => {
  it('hay código para analizar (si esto falla, el walk está mal)', () => {
    expect(sourceFiles.length).toBeGreaterThan(40);
  });

  it('no queda JavaScript en src/: toda la app es TypeScript', () => {
    // Las excepciones vivas están FUERA de src/: los config de herramientas (jest.config.js,
    // jest.preset.js, .eslintrc.js, que Node carga directo) y migrations/seeders de sequelize-cli,
    // que se van con la migración a Prisma.
    const offenders = sourceFiles.filter(file => file.endsWith('.js'));
    expect(list(offenders)).toEqual([]);
  });

  it('packages/shared no importa nada de services/ (es infraestructura sin negocio)', () => {
    const offenders = sourceFiles.filter(
      file =>
        rel(file).startsWith('packages/shared/') &&
        requiresOf(read(file)).some(
          spec => spec.includes('services/') || (spec.startsWith('@plantilla/') === false && spec.includes('-service'))
        )
    );
    expect(list(offenders)).toEqual([]);
  });

  it('un servicio no importa archivos de otro servicio (se hablan por eventos o ServiceClient)', () => {
    const offenders: string[] = [];
    for (const file of sourceFiles) {
      const own = rel(file).match(/^services\/([^/]+)\//)?.[1];
      if (!own) {
        continue;
      }
      for (const spec of requiresOf(read(file))) {
        const target = spec.startsWith('.') ? rel(path.resolve(path.dirname(file), spec)) : spec;
        const other = target.match(/services\/([^/]+)\//)?.[1] ?? target.match(/@plantilla\/([a-z-]+-service)/)?.[1];
        if (other && other !== own) {
          offenders.push(`${rel(file)} → ${spec}`);
        }
      }
    }
    expect(offenders.sort()).toEqual([]);
  });
});

describe('guardas SOLID — D (inversión de dependencias)', () => {
  it('sequelize solo se importa en la capa de persistencia', () => {
    const offenders = sourceFiles.filter(file => !isPersistenceLayer(file) && requiresOf(read(file)).includes('sequelize'));
    expect(list(offenders)).toEqual([]);
  });

  it('la capa de aplicación no importa models ni el índice de schemas (solo repositorios)', () => {
    const offenders = sourceFiles.filter(
      file =>
        isApplicationLayer(file) &&
        !isPersistenceLayer(file) &&
        requiresOf(read(file)).some(spec => spec === '#schemas' || spec.includes('schemas/models/') || spec.includes('/models/'))
    );
    expect(list(offenders)).toEqual([]);
  });

  it('la capa de aplicación no llama métodos genéricos del ORM (los `where` viven en el repositorio)', () => {
    // Si un service necesita otro filtro, se agrega un método con nombre de negocio al
    // repositorio; no se arma la consulta acá.
    const GENERIC_ORM_CALL =
      /\.(findAll|findOne|findAndCountAll|findByPk|findOrCreate|bulkCreate|bulkUpdate|bulkDelete|destroy|save)\(/;
    const offenders = sourceFiles.filter(file => isApplicationLayer(file) && GENERIC_ORM_CALL.test(read(file)));
    expect(list(offenders)).toEqual([]);
  });

  it('nadie usa los helpers protegidos del repositorio base fuera de un repositorio', () => {
    const PROTECTED_CALL =
      /this\._(findByPk|findOne|findAll|count|exists|create|updateWhere|updateByPk|destroyWhere|bulkCreate|paginate|searchWhere|safeSortBy)\(/;
    const offenders = sourceFiles.filter(
      file => !isRepository(file) && !isPersistenceLayer(file) && PROTECTED_CALL.test(read(file))
    );
    expect(list(offenders)).toEqual([]);
  });

  it('el SDK de un proveedor externo solo se importa en un adaptador de infraestructura', () => {
    // Correo, SMS, colas, cache, hash de contraseñas: detrás de un puerto. El negocio
    // depende del puerto, no del paquete.
    const PROVIDER_PACKAGES =
      /^(@aws-sdk\/|@sendgrid\/|@azure\/|nodemailer$|twilio$|ioredis$|bcryptjs$|bcrypt$|argon2$|firebase-admin$|@google-cloud\/)/;
    const offenders = sourceFiles.filter(
      file => !isInfraAdapter(file) && requiresOf(read(file)).some(spec => PROVIDER_PACKAGES.test(spec))
    );
    expect(list(offenders)).toEqual([]);
  });

  it('los services que usan repositorios o puertos los reciben por constructor(deps = {})', () => {
    const NEEDS_INJECTION = /(?:require\(\s*|\sfrom\s+)['"][^'"]*(?:\.repository|#infra\/)[^'"]*['"]/;
    // Acepta la anotación de tipo de TypeScript: constructor(deps: XService.Deps = {})
    const CONSTRUCTOR_DEPS = /constructor\(\s*deps(?:\s*:\s*[^=)]+)?\s*=\s*\{\}\s*\)/;
    const offenders = sourceFiles.filter(file => {
      const source = read(file);
      return isService(file) && NEEDS_INJECTION.test(source) && !CONSTRUCTOR_DEPS.test(source);
    });
    expect(list(offenders)).toEqual([]);
  });

  it('los services exportan la instancia Y la clase (para inyectar dobles en los tests)', () => {
    // module.exports = Object.assign(new XService(), { XService });
    // export default Object.assign(new XService(), { XService });
    const BARE_INSTANCE_EXPORT = /module\.exports\s*=\s*new\s+\w+\(|export\s+default\s+new\s+\w+\(/;
    const offenders = sourceFiles.filter(file => isService(file) && BARE_INSTANCE_EXPORT.test(read(file)));
    expect(list(offenders)).toEqual([]);
  });

  it('los enums de dominio no se declaran en los models (viven en constants/domain-enums)', () => {
    const DOMAIN_ENUM_IN_MODEL = /^(?:export\s+)?const\s+[A-Z][A-Z0-9_]*\s*=\s*(?:Object\.freeze\(|\{[^}]*\}\s*as const)/m;
    const offenders = sourceFiles.filter(
      file => hasLayerSuffix(file, 'model') && DOMAIN_ENUM_IN_MODEL.test(read(file))
    );
    expect(list(offenders)).toEqual([]);
  });
});

describe('guardas SOLID — L e I (sustitución y contratos mínimos)', () => {
  it('todo repositorio extiende BaseRepository', () => {
    const offenders = sourceFiles.filter(file => isRepository(file) && !/extends\s+BaseRepository\b/.test(read(file)));
    expect(list(offenders)).toEqual([]);
  });

  it('el repositorio base no expone un CRUD genérico público (cada tabla declara lo que admite)', () => {
    const baseRepository = ['js', 'ts']
      .map(ext => path.join(ROOT, `packages/shared/src/repositories/base.repository.${ext}`))
      .find(candidate => fs.existsSync(candidate));
    expect(baseRepository).toBeDefined();

    // Miembros de la clase (dos espacios de indentación) que son públicos: los `_`-prefijados y los
    // marcados `protected`/`private` quedan fuera del patrón a propósito.
    const PUBLIC_MEMBER = /^ {2}(?!(?:protected|private)\b)(?:(?:public|static|async|override|readonly|get|set)\s+)*([a-zA-Z]\w*)\s*\(/gm;
    const publicMethods = [...read(baseRepository as string).matchAll(PUBLIC_MEMBER)].map(match => match[1] as string);
    expect(publicMethods.filter(name => name !== 'constructor')).toEqual([]);
  });

  it('los services tipan cada repositorio con el contrato mínimo que usan, no con la implementación', () => {
    // `users: typeof userRepository` ata el service a la forma COMPLETA del repositorio: si este
    // cambia una firma que el service ni usa, el service rompe igual. El contrato mínimo es
    // `Pick<typeof userRepository, 'findById' | …>` — solo los métodos que llama.
    //
    // Es la guarda que reemplaza al JSDoc de `deps`: en JavaScript el contrato mínimo solo se podía
    // documentar (ver docs/solid.md §I); acá lo verifica tsc.
    const offenders: string[] = [];

    for (const file of sourceFiles.filter(isService)) {
      const source = read(file);

      // Identificadores importados de un *.repository (default o con nombre).
      const repoIds = new Set<string>();
      for (const [, names] of source.matchAll(/^import\s+(?!type\s)(.+?)\s+from\s+['"][^'"]*\.repository['"]/gm)) {
        for (const part of (names ?? '').replace(/[{}]/g, '').split(',')) {
          const id = part.split(/\s+as\s+/).pop()?.trim();
          if (id) {
            repoIds.add(id);
          }
        }
      }

      for (const id of repoIds) {
        // Cualquier campo anotado `: typeof <repositorio>` (sea cual sea el nombre del campo).
        if (new RegExp(`:\\s*typeof\\s+${id}\\s*[;,)]`).test(source)) {
          offenders.push(`${rel(file)} (${id})`);
        }
      }
    }

    expect(offenders.sort()).toEqual([]);
  });

  it('los repositorios no lanzan "no soportado" (si un hijo no puede cumplir, la jerarquía está mal)', () => {
    const offenders = sourceFiles.filter(
      file => isRepository(file) && /throw new Error\((?:'|")(?:no soportado|not supported|unsupported)/i.test(read(file))
    );
    expect(list(offenders)).toEqual([]);
  });
});

describe('guardas de capas', () => {
  it('los controllers no importan repositorios (la capa HTTP no habla con la base)', () => {
    const offenders = sourceFiles.filter(
      file => isController(file) && requiresOf(read(file)).some(spec => spec.includes('.repository'))
    );
    expect(list(offenders)).toEqual([]);
  });

  it('los services no conocen HTTP (ni req, ni res, ni códigos de estado sueltos)', () => {
    const offenders = sourceFiles.filter(
      file => isService(file) && /\bres\.(status|json|send)\(|\breq\.(body|params|query)\b/.test(read(file))
    );
    expect(list(offenders)).toEqual([]);
  });

  it('los handlers de eventos delegan en un service (no consultan la base)', () => {
    const offenders = sourceFiles.filter(
      file => /\/src\/events\/index\.(?:js|ts)$/.test(rel(file)) && requiresOf(read(file)).some(spec => spec.includes('.repository'))
    );
    expect(list(offenders)).toEqual([]);
  });
});
