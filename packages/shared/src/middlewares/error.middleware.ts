// packages/shared/src/middlewares/error.middleware.ts

import type { NextFunction, Request, RequestHandler, Response } from 'express';
import ApiResponse from '../utils/app-response.util';
import AppError from '../utils/app-error.util';
import env from '../config/env';
import { errorMessage } from '../utils/error-message.util';
import { logger, logAudit, sanitizeForLog } from '../utils/logger.util';
import { HTTP_STATUS, ERROR_CODES, ERROR_MESSAGES, FIELD_LABELS, DEFAULT_FIELD_LABEL } from '../constants/http';

const { server } = env;

/**
 * Lo que el handler global lee de un error. Llega como `unknown`: puede ser un AppError, un error
 * de Sequelize, uno de body-parser o cualquier cosa que alguien haya lanzado.
 */
interface ErrorLike {
  name?: string;
  message?: string;
  stack?: string;
  statusCode?: number;
  code?: string;
  /** body-parser: 'entity.parse.failed'. */
  type?: string;
  /** Sequelize: los errores por campo. */
  errors?: { path?: string; message?: string; value?: unknown }[];
}

const asErrorLike = (err: unknown): ErrorLike => (err && typeof err === 'object' ? (err as ErrorLike) : {});

// Mapeo error → acción de auditoría genérica (cuando la route no declaró una).
const resolveAuditAction = (err: ErrorLike): string => {
  const status = err.statusCode || HTTP_STATUS.INTERNAL_SERVER_ERROR;
  if (status === HTTP_STATUS.UNAUTHORIZED) {
    return 'AUTH_FAILURE';
  }
  if (status === HTTP_STATUS.FORBIDDEN) {
    return 'ACCESS_DENIED';
  }
  if (
    status === HTTP_STATUS.BAD_REQUEST ||
    status === HTTP_STATUS.UNPROCESSABLE_ENTITY ||
    err.name === 'SequelizeValidationError'
  ) {
    return 'VALIDATION_FAILURE';
  }
  if (status === HTTP_STATUS.NOT_FOUND) {
    return 'RESOURCE_NOT_FOUND';
  }
  if (status === HTTP_STATUS.CONFLICT || status === HTTP_STATUS.TOO_MANY_REQUESTS) {
    return 'BUSINESS_RULE_VIOLATION';
  }
  return 'SYSTEM_ERROR';
};

// 400/404/422 los resuelve el usuario solo → info. El resto de 4xx → warn.
const USER_RESOLVABLE = new Set<number>([HTTP_STATUS.BAD_REQUEST, HTTP_STATUS.NOT_FOUND, HTTP_STATUS.UNPROCESSABLE_ENTITY]);

class ErrorMiddleware {
  /** Wrapper para controllers async: elimina el try/catch en cada uno. */
  static asyncHandler(fn: RequestHandler): RequestHandler {
    return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  }

  /** Handler global — registrar al final del pipeline. */
  static handleError(error: unknown, req: Request, res: Response, _next: NextFunction): Response {
    const err = asErrorLike(error);
    const statusCode = err.statusCode || HTTP_STATUS.INTERNAL_SERVER_ERROR;
    const errorCode = err.code || ERROR_CODES.INTERNAL_ERROR;

    ErrorMiddleware.#logError(error, req, statusCode, errorCode);

    const declared = res.locals.auditAction as Express.DeclaredAuditAction | undefined;
    logAudit(
      declared?.action ?? resolveAuditAction(err),
      req.user?.userId ?? null,
      { path: req.path, method: req.method },
      {
        outcome: 'failure',
        httpStatus: statusCode,
        errorCode,
        errorMessage: errorMessage(error),
        entityType: declared?.entityType ?? null
      }
    );

    if (error instanceof AppError) {
      return ErrorMiddleware.#handleAppError(error, req, res);
    }
    if (err.name?.startsWith('Sequelize')) {
      return ErrorMiddleware.#handleSequelizeError(err, req, res);
    }
    if (err.type === 'entity.parse.failed') {
      return ApiResponse.error(
        res,
        'El cuerpo de la solicitud contiene JSON inválido',
        HTTP_STATUS.BAD_REQUEST,
        'INVALID_JSON_BODY'
      );
    }

    return ApiResponse.error(
      res,
      server.isProduction ? ERROR_MESSAGES.INTERNAL_ERROR : errorMessage(error),
      HTTP_STATUS.INTERNAL_SERVER_ERROR,
      ERROR_CODES.INTERNAL_ERROR,
      { correlationId: req.correlationId }
    );
  }

  /** 404 de ruta — registrar antes de handleError. */
  static handleNotFound(req: Request, res: Response): Response {
    logger.warn('Ruta no encontrada', { method: req.method, path: req.path });
    return ApiResponse.notFound(res, `Ruta no encontrada: ${req.method} ${req.path}`);
  }

  // ─── Private ────────────────────────────────────────────────────────────────

  static #handleAppError(err: AppError, req: Request, res: Response): Response {
    if (err.code === 'UNPROCESSABLE_ENTITY' && Array.isArray(err.details)) {
      return ApiResponse.validationError(res, err.details);
    }
    if (err.retryAfter) {
      res.set('Retry-After', String(err.retryAfter));
    }
    return ApiResponse.error(res, err.message, err.statusCode, err.code, {
      ...err.details,
      correlationId: req.correlationId
    });
  }

  static #handleSequelizeError(err: ErrorLike, req: Request, res: Response): Response {
    switch (err.name) {
      case 'SequelizeValidationError':
        return ApiResponse.validationError(
          res,
          (err.errors ?? []).map(e => ({ field: e.path, message: e.message, hint: null, value: e.value }))
        );
      case 'SequelizeUniqueConstraintError': {
        const campo = err.errors?.[0]?.path;
        const label = (campo && FIELD_LABELS[campo]) || DEFAULT_FIELD_LABEL;
        return ApiResponse.conflict(res, `Ya existe un registro con ese ${label}`);
      }
      case 'SequelizeForeignKeyConstraintError':
        return ApiResponse.badRequest(res, 'Referencia inválida');
      default:
        return ApiResponse.error(res, 'Error de base de datos', HTTP_STATUS.INTERNAL_SERVER_ERROR, ERROR_CODES.DATABASE_ERROR, {
          correlationId: req.correlationId
        });
    }
  }

  static #logError(error: unknown, req: Request, statusCode: number, errorCode: string): void {
    if (error instanceof AppError && !error.isOperational) {
      const level = USER_RESOLVABLE.has(statusCode) ? 'info' : 'warn';
      logger[level]('Error de negocio', {
        message: error.message,
        statusCode,
        code: errorCode,
        path: req.path,
        userId: req.user?.userId
      });
      return;
    }
    const { stack } = asErrorLike(error);
    logger.error(error instanceof AppError ? 'Error operacional' : 'Error inesperado', {
      message: errorMessage(error),
      stack: server.isProduction ? stack?.split('\n')[1]?.trim() : stack,
      statusCode,
      code: errorCode,
      path: req.path,
      method: req.method,
      userId: req.user?.userId,
      body: req.method === 'GET' ? undefined : sanitizeForLog(req.body),
      query: sanitizeForLog(req.query)
    });
  }
}

export = ErrorMiddleware;
