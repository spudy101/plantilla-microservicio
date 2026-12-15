// services/iam-service/src/modules/internal/controllers/internal-user.controller.ts

import type { RequestHandler } from 'express';
import ApiResponse from '@plantilla/shared/utils/app-response.util';
import ErrorMiddleware from '@plantilla/shared/middlewares/error.middleware';
import InternalUserService from '../services/internal-user.service';

const { asyncHandler } = ErrorMiddleware;

class InternalUserController {
  /** GET /internal/v1/users/:userId — contacto del usuario para otros servicios. */
  getContact: RequestHandler = asyncHandler(async (req, res) => {
    const contact = await InternalUserService.getContact(String(req.params.userId), req.sourceService ?? null);
    return ApiResponse.success(res, 'Usuario obtenido', contact);
  });
}

const internalUserController = new InternalUserController();

export = internalUserController;
