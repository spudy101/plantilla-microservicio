// services/person-service/src/events/index.ts
//
// Eventos que CONSUME este servicio. Un handler por evento, delgado: valida lo
// mínimo y delega en el service. Si lanza, el bus reintenta.

import { EVENT_TYPES } from '@plantilla/shared/constants/events';
import type { EventBus } from '@plantilla/shared/events/event-bus';
import PersonService from '#modules/persons/services/person.service';

/** Lo que este handler lee del payload: llega de iam, nada está garantizado. */
interface UserRegistered {
  userId?: string;
  firstName?: string;
  lastName?: string;
}

export const registerPersonEventHandlers = (bus: EventBus): void => {
  bus.subscribe(EVENT_TYPES.USER_REGISTERED, async raw => {
    const payload = raw as UserRegistered;
    if (!payload.userId || !payload.firstName || !payload.lastName) {
      return; // evento incompleto: no reintentar algo que nunca va a funcionar
    }
    await PersonService.createFromRegistration({
      userId: payload.userId,
      firstName: payload.firstName,
      lastName: payload.lastName
    });
  });
};
