// services/iam-service/src/modules/auth/controllers/auth.controller.ts

import type { RequestHandler, Response } from 'express';
import ApiResponse from '@plantilla/shared/utils/app-response.util';
import ErrorMiddleware from '@plantilla/shared/middlewares/error.middleware';
import { requireAuthUser } from '@plantilla/shared/http/auth-user.util';
import AuthService from '../services/auth.service';

const { asyncHandler } = ErrorMiddleware;

/** ip y user-agent del request, desde el contexto que abrió audit-context.middleware. */
function _clientInfo(res: Response): { ip: string | null; userAgent: string | null } {
  const context = res.locals.auditContext as Express.AuditContext | undefined;
  return { ip: context?.ip ?? null, userAgent: context?.userAgent ?? null };
}

class AuthController {
  /** POST /auth/register */
  register: RequestHandler = asyncHandler(async (req, res) => {
    const result = await AuthService.register(req.body as Parameters<typeof AuthService.register>[0]);
    return ApiResponse.created(res, 'Cuenta creada exitosamente', result);
  });

  /** POST /auth/login */
  login: RequestHandler = asyncHandler(async (req, res) => {
    const result = await AuthService.login(req.body as Parameters<typeof AuthService.login>[0], _clientInfo(res));
    return ApiResponse.success(res, 'Inicio de sesión exitoso', result);
  });

  /** POST /auth/refresh */
  refresh: RequestHandler = asyncHandler(async (req, res) => {
    const { refreshToken } = req.body as { refreshToken: string };
    const result = await AuthService.refresh(refreshToken);
    return ApiResponse.success(res, 'Sesión renovada', result);
  });

  /** POST /auth/logout */
  logout: RequestHandler = asyncHandler(async (req, res) => {
    await AuthService.logout(requireAuthUser(req));
    return ApiResponse.success(res, 'Sesión cerrada');
  });

  /** GET /auth/me */
  me: RequestHandler = asyncHandler(async (req, res) => {
    const result = await AuthService.me(requireAuthUser(req));
    return ApiResponse.success(res, 'Usuario obtenido', result);
  });
}

const authController = new AuthController();

export = authController;
