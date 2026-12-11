// services/iam-service/src/infra/password-hasher.js
//
// Hash de contraseñas: el PUERTO (`PasswordHasher`) y su adaptador de bcrypt.
//
// Por qué un puerto para esto (SOLID: D): el algoritmo de hash es una decisión de
// infraestructura que cambia por motivos ajenos al negocio —bcrypt hoy, argon2id mañana
// cuando se migre, o un KMS externo—. La regla de negocio es "la contraseña tiene que
// coincidir"; cuál es el algoritmo, no.
//
// Migrar a argon2 = `class Argon2PasswordHasher extends PasswordHasher` y elegirlo en
// `createPasswordHasher`. auth.service no se toca.

const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const config = require('#config/index');

const DUMMY_ROUNDS = 4;

/** PUERTO: lo único que el negocio necesita para manejar contraseñas. */
class PasswordHasher {
  /** @returns {Promise<string>} */
  hash(_plain) {
    throw new Error(`${this.constructor.name}.hash: debe implementar el puerto PasswordHasher`);
  }

  /** @returns {Promise<boolean>} */
  verify(_plain, _storedHash) {
    throw new Error(`${this.constructor.name}.verify: debe implementar el puerto PasswordHasher`);
  }

  /**
   * Compara contra un hash descartable para que un email inexistente tarde lo mismo que
   * uno existente (evita enumerar usuarios por tiempo de respuesta).
   * @returns {Promise<void>}
   */
  verifyDummy(_plain) {
    throw new Error(`${this.constructor.name}.verifyDummy: debe implementar el puerto PasswordHasher`);
  }
}

class BcryptPasswordHasher extends PasswordHasher {
  /**
   * @param {{ rounds?: number }} [deps]
   */
  constructor(deps = {}) {
    super();
    this._rounds = deps.rounds ?? config.auth.bcryptRounds;
    this._dummyHash = null;
  }

  // Perezoso: no gastar un hash al cargar el módulo (y menos en los tests).
  get dummyHash() {
    this._dummyHash ??= bcrypt.hashSync(crypto.randomUUID(), DUMMY_ROUNDS);
    return this._dummyHash;
  }

  hash(plain) {
    return bcrypt.hash(plain, this._rounds);
  }

  verify(plain, storedHash) {
    return bcrypt.compare(plain, storedHash);
  }

  async verifyDummy(plain) {
    await bcrypt.compare(plain, this.dummyHash);
  }
}

const createPasswordHasher = (deps = {}) => new BcryptPasswordHasher(deps);

module.exports = Object.assign(createPasswordHasher(), {
  PasswordHasher,
  BcryptPasswordHasher,
  createPasswordHasher
});
