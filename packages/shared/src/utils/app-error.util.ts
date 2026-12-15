// packages/shared/src/utils/app-error.util.ts

/**
 * Error centralizado de la aplicación. Extiende Error para conservar el stack.
 *
 * isOperational = true  → error grave/inesperado → logger.error (5xx)
 * isOperational = false → error de negocio esperado → logger.info/warn (4xx)
 */
class AppError extends Error {
  readonly statusCode: number;
  readonly code: string | null;
  /** Lo que la respuesta agrega al error: `[{ field, message, hint, value }]` en validación. */
  readonly details: AppError.Details;
  readonly isOperational: boolean;
  retryAfter: number | null;

  constructor(
    message: string,
    statusCode = 500,
    code: string | null = null,
    details: AppError.Details = null,
    isOperational = true
  ) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = isOperational;
    this.retryAfter = null;

    Error.captureStackTrace(this, this.constructor);
  }

  /** 400 — Parámetros incorrectos o faltantes */
  static badRequest(message: string, details: AppError.Details = null): AppError {
    return new AppError(message, 400, 'BAD_REQUEST', details, false);
  }

  /** 401 — No autenticado */
  static unauthorized(message = 'No autorizado', details: AppError.Details = null, code = 'UNAUTHORIZED'): AppError {
    return new AppError(message, 401, code, details, false);
  }

  /** 403 — Autenticado pero sin permiso */
  static forbidden(message = 'Acceso denegado', details: AppError.Details = null): AppError {
    return new AppError(message, 403, 'FORBIDDEN', details, false);
  }

  /** 404 — Recurso no encontrado */
  static notFound(message = 'Recurso no encontrado', details: AppError.Details = null): AppError {
    return new AppError(message, 404, 'NOT_FOUND', details, false);
  }

  /** 409 — Conflicto de estado */
  static conflict(message: string, details: AppError.Details = null): AppError {
    return new AppError(message, 409, 'CONFLICT', details, false);
  }

  /** 422 — Error de validación (details = [{ field, message, hint, value }]) */
  static unprocessableEntity(message: string, details: AppError.Details = null): AppError {
    return new AppError(message, 422, 'UNPROCESSABLE_ENTITY', details, false);
  }

  /** 429 — Rate limit excedido */
  static tooManyRequests(
    message = 'Demasiadas peticiones',
    details: AppError.Details = null,
    retryAfter: number | null = null
  ): AppError {
    const err = new AppError(message, 429, 'RATE_LIMIT', details, false);
    err.retryAfter = retryAfter;
    return err;
  }

  /** 500 — Error interno (bug real) */
  static internal(message = 'Error interno del servidor', details: AppError.Details = null): AppError {
    return new AppError(message, 500, 'INTERNAL_ERROR', details, true);
  }

  /** 502 — Un servicio downstream respondió con error */
  static badGateway(message = 'Error en un servicio interno', details: AppError.Details = null): AppError {
    return new AppError(message, 502, 'UPSTREAM_ERROR', details, true);
  }

  /** 503 — Servicio no disponible temporalmente */
  static serviceUnavailable(message = 'Servicio no disponible temporalmente', details: AppError.Details = null): AppError {
    return new AppError(message, 503, 'SERVICE_UNAVAILABLE', details, false);
  }
}

// eslint-disable-next-line @typescript-eslint/no-namespace
namespace AppError {
  /** Un ítem de validación, tal como lo arma ValidatorUtil y lo lee el handler global. */
  export interface ValidationDetail {
    field: string;
    message: string;
    hint: string | null;
    value?: unknown;
  }

  /** Lo que se puede adjuntar a un error: ítems de validación, un objeto libre, o nada. */
  export type Details = ValidationDetail[] | Record<string, unknown> | null;
}

export = AppError;
