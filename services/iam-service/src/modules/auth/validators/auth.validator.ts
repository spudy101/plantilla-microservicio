// services/iam-service/src/modules/auth/validators/auth.validator.ts

import type { ValidationChain } from 'express-validator';
import BaseValidator from '@plantilla/shared/validators/base.validator';

class AuthValidator {
  static register(): ValidationChain[] {
    return [
      ...BaseValidator.email('email'),
      ...BaseValidator.password('password'),
      ...BaseValidator.personName('firstName', 'El nombre'),
      ...BaseValidator.personName('lastName', 'El apellido')
    ];
  }

  static login(): ValidationChain[] {
    return [...BaseValidator.email('email'), ...BaseValidator.requiredString('password', 'La contraseña')];
  }

  static refresh(): ValidationChain[] {
    return [...BaseValidator.requiredString('refreshToken', 'El refresh token')];
  }
}

export = AuthValidator;
