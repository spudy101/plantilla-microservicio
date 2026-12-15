// services/iam-service/src/modules/admin-users/validators/admin-user.validator.ts

import { body, query, type ValidationChain } from 'express-validator';
import BaseValidator from '@plantilla/shared/validators/base.validator';
import { USER_STATUS } from '#constants/domain-enums';

const STATUSES: string[] = Object.values(USER_STATUS);

class AdminUserValidator {
  static listQuery(): ValidationChain[] {
    return [
      ...BaseValidator.pagination(),
      ...BaseValidator.optionalUuidQuery('roleId', 'El rol'),
      query('status')
        .optional()
        .isIn(STATUSES)
        .withMessage({ message: 'Estado inválido', hint: `Valores permitidos: ${STATUSES.join(', ')}` })
    ];
  }

  static getById(): ValidationChain[] {
    return [...BaseValidator.uuidParam('userId', 'El usuario')];
  }

  static updateStatus(): ValidationChain[] {
    return [
      ...BaseValidator.uuidParam('userId', 'El usuario'),
      body('status')
        .isIn(STATUSES)
        .withMessage({ message: 'Estado inválido', hint: `Valores permitidos: ${STATUSES.join(', ')}` }),
      body('reason')
        .optional()
        .trim()
        .isLength({ max: 255 })
        .withMessage({ message: 'El motivo no puede superar 255 caracteres', hint: 'Resumí el motivo' })
    ];
  }
}

export = AdminUserValidator;
