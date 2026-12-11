// Contrato del puerto PasswordHasher + el adaptador de bcrypt.

const passwordHasherModule = require('#infra/password-hasher');

const { PasswordHasher, BcryptPasswordHasher } = passwordHasherModule;

describe('Puerto PasswordHasher', () => {
  it('el puerto sin implementar falla de forma explícita', () => {
    const port = new PasswordHasher();
    expect(() => port.hash('x')).toThrow(/debe implementar el puerto/);
    expect(() => port.verify('x', 'y')).toThrow(/debe implementar el puerto/);
  });

  it('el adaptador de bcrypt cumple el contrato', async () => {
    const hasher = new BcryptPasswordHasher({ rounds: 4 });

    expect(hasher).toBeInstanceOf(PasswordHasher);
    const hash = await hasher.hash('secreta');
    expect(hash).not.toBe('secreta');
    expect(await hasher.verify('secreta', hash)).toBe(true);
    expect(await hasher.verify('otra', hash)).toBe(false);
  });

  it('verifyDummy no lanza y no depende de un usuario real', async () => {
    await expect(new BcryptPasswordHasher({ rounds: 4 }).verifyDummy('cualquiera')).resolves.toBeUndefined();
  });
});
