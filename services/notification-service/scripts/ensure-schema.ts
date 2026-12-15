import '../src/config';
import { ensureSchema } from '@plantilla/shared/database/ensure-schema';
import { errorMessage } from '@plantilla/shared/utils/error-message.util';

ensureSchema('notification')
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    console.error('No se pudo crear el esquema:', errorMessage(error));
    process.exit(1);
  });
