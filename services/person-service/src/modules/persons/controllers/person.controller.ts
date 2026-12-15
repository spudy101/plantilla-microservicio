// services/person-service/src/modules/persons/controllers/person.controller.ts

import type { RequestHandler } from 'express';
import ApiResponse from '@plantilla/shared/utils/app-response.util';
import ErrorMiddleware from '@plantilla/shared/middlewares/error.middleware';
import { requireAuthUser } from '@plantilla/shared/http/auth-user.util';
import PersonService from '../services/person.service';

const { asyncHandler } = ErrorMiddleware;

class PersonController {
  /** GET /persons/me */
  getMe: RequestHandler = asyncHandler(async (req, res) => {
    const result = await PersonService.getMe(requireAuthUser(req).userId);
    return ApiResponse.success(res, 'Perfil obtenido', result);
  });

  /** PUT /persons/me */
  updateMe: RequestHandler = asyncHandler(async (req, res) => {
    const result = await PersonService.updateMe(
      requireAuthUser(req).userId,
      req.body as Parameters<typeof PersonService.updateMe>[1]
    );
    return ApiResponse.success(res, 'Perfil actualizado', result);
  });

  /** GET /admin/persons */
  adminList: RequestHandler = asyncHandler(async (req, res) => {
    const result = await PersonService.adminList(req.query, requireAuthUser(req).userId);
    return ApiResponse.success(res, 'Personas obtenidas exitosamente', result);
  });

  /** GET /admin/persons/:personId */
  adminGetById: RequestHandler = asyncHandler(async (req, res) => {
    const result = await PersonService.adminGetById(String(req.params.personId), requireAuthUser(req).userId);
    return ApiResponse.success(res, 'Persona obtenida exitosamente', result);
  });
}

const personController = new PersonController();

export = personController;
