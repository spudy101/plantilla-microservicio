// services/audit-service/src/modules/audit-logs/controllers/audit-log.controller.ts

import type { RequestHandler } from 'express';
import ApiResponse from '@plantilla/shared/utils/app-response.util';
import ErrorMiddleware from '@plantilla/shared/middlewares/error.middleware';
import { requireAuthUser } from '@plantilla/shared/http/auth-user.util';
import AuditLogService from '../services/audit-log.service';

const { asyncHandler } = ErrorMiddleware;

class AuditLogController {
  /** GET /admin/audit-logs */
  list: RequestHandler = asyncHandler(async (req, res) => {
    const result = await AuditLogService.list(req.query, requireAuthUser(req).userId);
    return ApiResponse.success(res, 'Registros de auditoría obtenidos', result);
  });

  /** GET /admin/audit-logs/:auditId */
  getById: RequestHandler = asyncHandler(async (req, res) => {
    const result = await AuditLogService.getById(String(req.params.auditId), requireAuthUser(req).userId);
    return ApiResponse.success(res, 'Registro de auditoría obtenido', result);
  });
}

const auditLogController = new AuditLogController();

export = auditLogController;
