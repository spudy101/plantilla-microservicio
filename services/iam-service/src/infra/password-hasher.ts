// services/iam-service/src/infra/password-hasher.ts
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

import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import config from '#config/index';

const DUMMY_ROUNDS = 4;

/** PUERTO: lo único que el negocio necesita para manejar contraseñas. */
class PasswordHasher {
  hash(_plain: string): Promise<string> {
    throw new Error(`${this.constructor.name}.hash: debe implementar el puerto PasswordHasher`);
  }

  verify(_plain: string, _storedHash: string): Promise<boolean> {
    throw new Error(`${this.constructor.name}.verify: debe implementar el puerto PasswordHasher`);
  }

  /**
   * Compara contra un hash descartable para que un email inexistente tarde lo mismo que
   * uno existente (evita enumerar usuarios por tiempo de respuesta).
   */
  verifyDummy(_plain: string): Promise<void> {
    throw new Error(`${this.constructor.name}.verifyDummy: debe implementar el puerto PasswordHasher`);
  }
}

class BcryptPasswordHasher extends PasswordHasher {
  private readonly _rounds: number;
  private _dummyHash: string | null;

  constructor(deps: { rounds?: number } = {}) {
    super();
    this._rounds = deps.rounds ?? config.auth.bcryptRounds;
    this._dummyHash = null;
  }

  // Perezoso: no gastar un hash al cargar el módulo (y menos en los tests).
  get dummyHash(): string {
    this._dummyHash ??= bcrypt.hashSync(crypto.randomUUID(), DUMMY_ROUNDS);
    return this._dummyHash;
  }

  override hash(plain: string): Promise<string> {
    return bcrypt.hash(plain, this._rounds);
  }

  override verify(plain: string, storedHash: string): Promise<boolean> {
    return bcrypt.compare(plain, storedHash);
  }

  override async verifyDummy(plain: string): Promise<void> {
    await bcrypt.compare(plain, this.dummyHash);
  }
}

const createPasswordHasher = (deps: { rounds?: number } = {}): PasswordHasher => new BcryptPasswordHasher(deps);

const passwordHasher = Object.assign(createPasswordHasher(), {
  PasswordHasher,
  BcryptPasswordHasher,
  createPasswordHasher
});

export = passwordHasher;
