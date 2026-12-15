// packages/shared/src/utils/app-response.util.ts

import type { Response } from 'express';
import { HTTP_STATUS } from '../constants/http';

/** Lo que devuelve un DTO de lista: `{ data, metadata }`. Se aplana al nivel raíz. */
const esRespuestaDeLista = (data: unknown): data is { data: unknown; metadata: unknown } =>
  data !== null && typeof data === 'object' && 'data' in data && 'metadata' in data;

/**
 * Respuestas HTTP estandarizadas. Toda respuesta de la API pasa por aquí.
 *
 * Éxito: { success: true, statusCode, message, data, metadata, timestamp }
 * Error: { success: false, statusCode, message, errorCode?, errors?, timestamp }
 */
class ApiResponse {
  readonly success: boolean;
  readonly statusCode: number;
  readonly message: string;
  readonly data: unknown;
  readonly metadata: unknown;
  readonly timestamp: string;
  errorCode?: string;
  errors?: unknown;

  constructor(success: boolean, statusCode: number, message: string, data: unknown = null, metadata: unknown = null) {
    this.success = success;
    this.statusCode = statusCode;
    this.message = message;
    this.data = data;
    this.metadata = metadata;
    this.timestamp = new Date().toISOString();
  }

  // ─── Success ──────────────────────────────────────────────────────────────

  static success(
    res: Response,
    message: string,
    data: unknown = null,
    statusCode: number = HTTP_STATUS.OK,
    metadata: unknown = null
  ): Response {
    // Si el DTO ya viene como { data, metadata } (listas paginadas), se aplana al nivel raíz.
    const isListResponse = esRespuestaDeLista(data);

    const finalData = isListResponse ? data.data : data;
    const finalMetadata = isListResponse ? data.metadata : metadata;

    return res.status(statusCode).json(new ApiResponse(true, statusCode, message, finalData, finalMetadata));
  }

  static created(res: Response, message: string, data: unknown = null, metadata: unknown = null): Response {
    return ApiResponse.success(res, message, data, HTTP_STATUS.CREATED, metadata);
  }

  static accepted(res: Response, message: string, data: unknown = null, metadata: unknown = null): Response {
    return ApiResponse.success(res, message, data, HTTP_STATUS.ACCEPTED, metadata);
  }

  static noContent(res: Response): Response {
    return res.status(HTTP_STATUS.NO_CONTENT).send();
  }

  // ─── Errors ───────────────────────────────────────────────────────────────

  static error(
    res: Response,
    message: string,
    statusCode: number = HTTP_STATUS.INTERNAL_SERVER_ERROR,
    errorCode: string | null = null,
    errors: unknown = null
  ): Response {
    const response = new ApiResponse(false, statusCode, message);
    if (errorCode) {
      response.errorCode = errorCode;
    }
    if (errors) {
      response.errors = errors;
    }
    return res.status(statusCode).json(response);
  }

  static badRequest(res: Response, message: string, errors: unknown = null): Response {
    return ApiResponse.error(res, message, HTTP_STATUS.BAD_REQUEST, 'BAD_REQUEST', errors);
  }

  static unauthorized(res: Response, message = 'No autorizado'): Response {
    return ApiResponse.error(res, message, HTTP_STATUS.UNAUTHORIZED, 'UNAUTHORIZED');
  }

  static forbidden(res: Response, message = 'Acceso denegado'): Response {
    return ApiResponse.error(res, message, HTTP_STATUS.FORBIDDEN, 'FORBIDDEN');
  }

  static notFound(res: Response, message = 'Recurso no encontrado'): Response {
    return ApiResponse.error(res, message, HTTP_STATUS.NOT_FOUND, 'NOT_FOUND');
  }

  static conflict(res: Response, message: string): Response {
    return ApiResponse.error(res, message, HTTP_STATUS.CONFLICT, 'CONFLICT');
  }

  static tooManyRequests(res: Response, message = 'Demasiadas peticiones'): Response {
    return ApiResponse.error(res, message, HTTP_STATUS.TOO_MANY_REQUESTS, 'RATE_LIMIT');
  }

  static validationError(res: Response, errors: unknown): Response {
    return ApiResponse.error(res, 'Error de validación', HTTP_STATUS.UNPROCESSABLE_ENTITY, 'VALIDATION_ERROR', errors);
  }
}

export = ApiResponse;
