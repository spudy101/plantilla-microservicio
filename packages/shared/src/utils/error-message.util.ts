// packages/shared/src/utils/error-message.util.ts
//
// Con `strict`, lo que llega a un `catch` es `unknown`: no se puede leer `.message` sin verificar.
// Estos helpers son el único lugar donde se hace esa verificación.
//
// Es una función pura: no se inyecta ni se abstrae (ver .claude/CLAUDE.md).

/** El mensaje de un error, sea un Error o cualquier otra cosa que alguien haya lanzado. */
export const errorMessage = (error: unknown): string => {
  if (error instanceof Error) {
    return error.message;
  }
  return typeof error === 'string' ? error : String(error);
};

/** El nombre del error (`SequelizeUniqueConstraintError`, `TokenExpiredError`…), o ''. */
export const errorName = (error: unknown): string => (error instanceof Error ? error.name : '');

/** El stack, si lo hay. */
export const errorStack = (error: unknown): string | undefined => (error instanceof Error ? error.stack : undefined);
