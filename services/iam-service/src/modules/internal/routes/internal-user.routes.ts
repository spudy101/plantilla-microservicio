// services/iam-service/src/modules/internal/routes/internal-user.routes.ts
// Montado en /internal/v1 — SOLO servicio a servicio (el gateway no enruta /internal).

import express, { type Router } from 'express';
import AuthMiddleware from '@plantilla/shared/middlewares/auth.middleware';
import ValidatorUtil from '@plantilla/shared/utils/validators.util';
import BaseValidator from '@plantilla/shared/validators/base.validator';
import InternalUserController from '../controllers/internal-user.controller';

// Anotado a propósito: con el layout aislado de pnpm, el tipo inferido de Router referencia un
// paquete transitivo y la emisión de .d.ts no lo puede nombrar.
const router: Router = express.Router();

router.use(AuthMiddleware.internalOnly);

router.get(
  '/users/:userId',
  BaseValidator.uuidParam('userId', 'El usuario'),
  ValidatorUtil.handleValidationErrors,
  InternalUserController.getContact
);

export = router;
