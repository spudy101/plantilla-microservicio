// services/iam-service/src/modules/admin-users/controllers/admin-user.controller.ts

import type { RequestHandler } from 'express';
import ApiResponse from '@plantilla/shared/utils/app-response.util';
import ErrorMiddleware from '@plantilla/shared/middlewares/error.middleware';
import { requireAuthUser } from '@plantilla/shared/http/auth-user.util';
import AdminUserService from '../services/admin-user.service';

const { asyncHandler } = ErrorMiddleware;

class AdminUserController {
  /** GET /admin/users */
  list: RequestHandler = asyncHandler(async (req, res) => {
    const result = await AdminUserService.list(req.query, requireAuthUser(req).userId);
    return ApiResponse.success(res, 'Usuarios obtenidos exitosamente', result);
  });

  /** GET /admin/users/:userId */
  getById: RequestHandler = asyncHandler(async (req, res) => {
    const result = await AdminUserService.getById(String(req.params.userId), requireAuthUser(req).userId);
    return ApiResponse.success(res, 'Usuario obtenido exitosamente', result);
  });

  /** PATCH /admin/users/:userId/status */
  updateStatus: RequestHandler = asyncHandler(async (req, res) => {
    const result = await AdminUserService.updateStatus(
      String(req.params.userId),
      req.body as Parameters<typeof AdminUserService.updateStatus>[1],
      requireAuthUser(req).userId
    );
    return ApiResponse.success(res, 'Estado del usuario actualizado', result);
  });

  /** GET /admin/roles */
  listRoles: RequestHandler = asyncHandler(async (req, res) => {
    const result = await AdminUserService.listRoles(requireAuthUser(req).userId);
    return ApiResponse.success(res, 'Roles obtenidos exitosamente', result);
  });
}

const adminUserController = new AdminUserController();

export = adminUserController;
