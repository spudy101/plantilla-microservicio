// tests/guards/solid-architecture.test.js
//
// Guardas de arquitectura: analizan el CÓDIGO FUENTE (no lo cargan) y fallan si alguien
// rompe una de las fronteras que documenta docs/solid.md.
//
// Están acá y no en cada paquete porque son una regla del monorepo entero.
//
// Si una guarda falla, la corrección casi siempre es MOVER el código a su capa:
// la consulta al repositorio, el enum a constants/, la llamada al SDK a un infra/.
// Relajar la guarda es el último recurso y se discute aparte.

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../..');
const IGNORED_DIRS = new Set(['node_modules', 'coverage', 'migrations', 'seeders', 'docs', '.git']);

const walk = dir =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return IGNORED_DIRS.has(entry.name) ? [] : walk(full);
    }
    return entry.name.endsWith('.js') && !entry.name.endsWith('.test.js') ? [full] : [];
  });

const rel = file => path.relative(ROOT, file).split(path.sep).join('/');
const read = file => fs.readFileSync(file, 'utf8');

// Todo el código de producción del monorepo: los src de packages y de services.
const sourceFiles = [
  ...walk(path.join(ROOT, 'packages')),
  ...walk(path.join(ROOT, 'services'))
].filter(file => rel(file).includes('/src/'));

// ─── Clasificación por capa (por el sufijo del archivo y su carpeta) ─────────

const isService = file => file.endsWith('.service.js');
const isRepository = file => file.endsWith('.repository.js') && !rel(file).endsWith('repositories/base.repository.js');
const isController = file => file.endsWith('.controller.js');

/** Capa de aplicación: lo que NO debe conocer el ORM ni el SDK de un proveedor. */
const APPLICATION_LAYER = /\.(service|controller|validator|middleware|worker|policy|dto|templates)\.js$/;
const isApplicationLayer = file => APPLICATION_LAYER.test(file);

/** Capa de persistencia: lo único que puede hablar Sequelize. */
const isPersistenceLayer = file => {
  const r = rel(file);
  return (
    r.includes('/src/schemas/') ||
    r === 'packages/shared/src/repositories/base.repository.js' ||
    r.startsWith('packages/shared/src/database/') ||
    r === 'packages/shared/src/config/database.config.js'
  );
};

/** Adaptadores de infraestructura: lo único que puede importar el SDK de un proveedor. */
const isInfraAdapter = file => rel(file).includes('/src/infra/') || rel(file).includes('/adapters/');

const requiresOf = source => [...source.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)].map(match => match[1]);

const list = files => files.map(rel).sort();

describe('guardas — fronteras del monorepo', () => {
  it('hay código para analizar (si esto falla, el walk está mal)', () => {
    expect(sourceFiles.length).toBeGreaterThan(40);
  });

  it('packages/shared no importa nada de services/ (es infraestructura sin negocio)', () => {
    const offenders = sourceFiles.filter(
      file =>
        rel(file).startsWith('packages/shared/') &&
        requiresOf(read(file)).some(spec => spec.includes('services/') || spec.startsWith('@plantilla/') === false && spec.includes('-service'))
    );
    expect(list(offenders)).toEqual([]);
  });

  it('un servicio no importa archivos de otro servicio (se hablan por eventos o ServiceClient)', () => {
    const offenders = [];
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
    const offenders = sourceFiles.filter(
      file => !isPersistenceLayer(file) && requiresOf(read(file)).includes('sequelize')
    );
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
    const GENERIC_ORM_CALL = /\.(findAll|findOne|findAndCountAll|findByPk|findOrCreate|bulkCreate|bulkUpdate|bulkDelete|destroy|save)\(/;
    const offenders = sourceFiles.filter(file => isApplicationLayer(file) && GENERIC_ORM_CALL.test(read(file)));
    expect(list(offenders)).toEqual([]);
  });

  it('nadie usa los helpers protegidos del repositorio base fuera de un repositorio', () => {
    const PROTECTED_CALL = /this\._(findByPk|findOne|findAll|count|exists|create|updateWhere|updateByPk|destroyWhere|bulkCreate|paginate|searchWhere|safeSortBy)\(/;
    const offenders = sourceFiles.filter(
      file => !isRepository(file) && !isPersistenceLayer(file) && PROTECTED_CALL.test(read(file))
    );
    expect(list(offenders)).toEqual([]);
  });

  it('el SDK de un proveedor externo solo se importa en un adaptador de infraestructura', () => {
    // Correo, SMS, colas, cache, hash de contraseñas: detrás de un puerto. El negocio
    // depende del puerto, no del paquete.
    const PROVIDER_PACKAGES = /^(@aws-sdk\/|@sendgrid\/|@azure\/|nodemailer$|twilio$|ioredis$|bcryptjs$|bcrypt$|argon2$|firebase-admin$|@google-cloud\/)/;
    const offenders = sourceFiles.filter(
      file => !isInfraAdapter(file) && requiresOf(read(file)).some(spec => PROVIDER_PACKAGES.test(spec))
    );
    expect(list(offenders)).toEqual([]);
  });

  it('los services que usan repositorios o puertos los reciben por constructor(deps = {})', () => {
    const NEEDS_INJECTION = /require\(\s*['"][^'"]*(\.repository|#infra\/)[^'"]*['"]\s*\)/;
    const CONSTRUCTOR_DEPS = /constructor\(deps\s*=\s*\{\}\)/;
    const offenders = sourceFiles.filter(file => {
      const source = read(file);
      return isService(file) && NEEDS_INJECTION.test(source) && !CONSTRUCTOR_DEPS.test(source);
    });
    expect(list(offenders)).toEqual([]);
  });

  it('los services exportan la instancia Y la clase (para inyectar dobles en los tests)', () => {
    // module.exports = Object.assign(new XService(), { XService });
    const BARE_INSTANCE_EXPORT = /module\.exports\s*=\s*new\s+\w+\(/;
    const offenders = sourceFiles.filter(file => isService(file) && BARE_INSTANCE_EXPORT.test(read(file)));
    expect(list(offenders)).toEqual([]);
  });

  it('los enums de dominio no se declaran en los models (viven en constants/domain-enums)', () => {
    const offenders = sourceFiles.filter(
      file => file.endsWith('.model.js') && /^const [A-Z_]+ = Object\.freeze\(/m.test(read(file))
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
    const base = read(path.join(ROOT, 'packages/shared/src/repositories/base.repository.js'));
    const publicMethods = [...base.matchAll(/^ {2}(?:async )?([a-zA-Z]\w*)\(/gm)].map(match => match[1]);
    expect(publicMethods.filter(name => name !== 'constructor')).toEqual([]);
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
    const offenders = sourceFiles.filter(file => isService(file) && /\bres\.(status|json|send)\(|\breq\.(body|params|query)\b/.test(read(file)));
    expect(list(offenders)).toEqual([]);
  });

  it('los handlers de eventos delegan en un service (no consultan la base)', () => {
    const offenders = sourceFiles.filter(
      file => rel(file).includes('/src/events/index.js') && requiresOf(read(file)).some(spec => spec.includes('.repository'))
    );
    expect(list(offenders)).toEqual([]);
  });
});
