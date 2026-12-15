// packages/shared/src/utils/validators.util.ts

import type { NextFunction, Request, Response } from 'express';
import { validationResult } from 'express-validator';
import AppError from './app-error.util';

/** Lo que un validator pone en `msg`: el objeto `{ message, hint }` del proyecto, o un string. */
type ValidatorMessage = string | { message: string; hint?: string | null };

class ValidatorUtil {
  /**
   * Cierra la cadena de express-validator: si hay errores lanza AppError 422 con
   * [{ field, message, hint, value }] para que el handler global responda (y agregue
   * correlationId). Usar SIEMPRE después de las reglas del validator en la route.
   */
  static handleValidationErrors(req: Request, _res: Response, next: NextFunction): void {
    const errors = validationResult(req);
    if (errors.isEmpty()) {
      return next();
    }

    const formatted: AppError.ValidationDetail[] = errors.array().map(err => {
      // `path`/`value` solo existen en los errores de campo; los demás (alternativas, grupos) no.
      const campo = 'path' in err ? err.path : err.type;
      const valor = 'value' in err ? err.value : undefined;
      const { msg } = err as { msg: ValidatorMessage };
      const detalle = typeof msg === 'object' && msg !== null ? msg : { message: String(msg) };
      return {
        field: campo,
        message: detalle.message,
        hint: detalle.hint ?? null,
        value: valor
      };
    });

    return next(AppError.unprocessableEntity('Error de validación', formatted));
  }

  static isValidUUID(value: unknown): boolean {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value));
  }
}

export = ValidatorUtil;
