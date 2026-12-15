// Reglas del perfil, sin base de datos y sin cifrado real: el repositorio es un doble.

import personService from '#modules/persons/services/person.service';

const { PersonService } = personService;

/** Los dobles son parciales a propósito: cada caso implementa solo lo que usa. */
type Deps = ConstructorParameters<typeof PersonService>[0];

const A_PERSON = { person_id: 'person-1', user_id: 'user-1', first_name: 'Ana', last_name: 'P' };

const build = (overrides: Record<string, unknown> = {}) => {
  const deps = {
    personRepository: {
      findById: jest.fn().mockResolvedValue(A_PERSON),
      findByUserId: jest.fn().mockResolvedValue(A_PERSON),
      isNationalIdTakenByAnother: jest.fn().mockResolvedValue(false),
      searchPaginated: jest.fn().mockResolvedValue({ rows: [A_PERSON], count: 1 }),
      createProfile: jest.fn().mockResolvedValue(A_PERSON),
      updateProfile: jest.fn().mockResolvedValue(A_PERSON),
      findOrCreateByUserId: jest.fn().mockResolvedValue([A_PERSON, true])
    },
    eventBus: { publishSafe: jest.fn().mockResolvedValue(null) },
    ...overrides
  };
  return { service: new PersonService(deps as unknown as Deps), deps };
};

describe('PersonService.updateMe', () => {
  it('solo manda al repositorio los campos que llegaron (en claro, sin columnas)', async () => {
    const { service, deps } = build();

    await service.updateMe('user-1', { firstName: 'Ana María', phone: undefined, nationalId: '12345678' });

    expect(deps.personRepository.updateProfile).toHaveBeenCalledWith('person-1', {
      firstName: 'Ana María',
      nationalId: '12345678'
    });
  });

  it('documento tomado por otra persona: 409 y no escribe', async () => {
    const { service, deps } = build({
      personRepository: {
        findByUserId: jest.fn().mockResolvedValue(A_PERSON),
        isNationalIdTakenByAnother: jest.fn().mockResolvedValue(true),
        updateProfile: jest.fn()
      }
    });

    await expect(service.updateMe('user-1', { nationalId: '12345678' })).rejects.toMatchObject({ statusCode: 409 });
    expect(deps.personRepository.updateProfile).not.toHaveBeenCalled();
  });

  it('sin perfil previo lo crea, exigiendo nombre y apellido', async () => {
    const { service, deps } = build({
      personRepository: {
        findByUserId: jest.fn().mockResolvedValue(null),
        isNationalIdTakenByAnother: jest.fn().mockResolvedValue(false),
        createProfile: jest.fn().mockResolvedValue(A_PERSON)
      }
    });

    await expect(service.updateMe('user-1', { phone: '+56900000000' })).rejects.toMatchObject({ statusCode: 400 });

    await service.updateMe('user-1', { firstName: 'Ana', lastName: 'P' });
    expect(deps.personRepository.createProfile).toHaveBeenCalledWith({
      userId: 'user-1',
      firstName: 'Ana',
      lastName: 'P'
    });
  });

  it('publica person.updated con los campos que cambiaron', async () => {
    const { service, deps } = build();

    await service.updateMe('user-1', { firstName: 'Ana', birthDate: '1990-01-01' });

    expect(deps.eventBus.publishSafe).toHaveBeenCalledWith(
      'person.person.updated',
      expect.objectContaining({ personId: 'person-1', changedFields: ['firstName', 'birthDate'] })
    );
  });
});

describe('PersonService.createFromRegistration', () => {
  it('perfil nuevo: publica person.created', async () => {
    const { service, deps } = build();

    await service.createFromRegistration({ userId: 'user-1', firstName: 'Ana', lastName: 'P' });

    expect(deps.eventBus.publishSafe).toHaveBeenCalledWith('person.person.created', expect.any(Object));
  });

  it('reentrega del evento: si ya existía no publica nada', async () => {
    const { service, deps } = build({
      personRepository: { findOrCreateByUserId: jest.fn().mockResolvedValue([A_PERSON, false]) }
    });

    await service.createFromRegistration({ userId: 'user-1', firstName: 'Ana', lastName: 'P' });

    expect(deps.eventBus.publishSafe).not.toHaveBeenCalled();
  });
});

describe('PersonService.getMe', () => {
  it('sin perfil: 404', async () => {
    const { service } = build({ personRepository: { findByUserId: jest.fn().mockResolvedValue(null) } });

    await expect(service.getMe('user-1')).rejects.toMatchObject({ statusCode: 404 });
  });
});
