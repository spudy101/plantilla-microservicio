// services/notification-service/src/constants/domain-enums.ts
//
// Única puerta a los valores de dominio del servicio (canales, estados, categorías).
//
// Antes vivían en el modelo de Sequelize y los services los importaban de ahí: para leer
// `STATUS.SENT`, la lógica de negocio tenía que cargar el archivo del ORM. Acá no hay ORM,
// así que el negocio puede depender de estos valores sin arrastrar la persistencia
// (SOLID: D). El modelo los importa desde acá, no al revés.

export const CHANNELS = Object.freeze({ IN_APP: 'IN_APP', EMAIL: 'EMAIL' } as const);
export const STATUS = Object.freeze({ PENDING: 'PENDING', SENT: 'SENT', FAILED: 'FAILED' } as const);
export const CATEGORIES = Object.freeze({
  WELCOME: 'WELCOME',
  SECURITY: 'SECURITY',
  ACCOUNT: 'ACCOUNT',
  GENERAL: 'GENERAL'
} as const);

export type Channel = (typeof CHANNELS)[keyof typeof CHANNELS];
export type Status = (typeof STATUS)[keyof typeof STATUS];
export type Category = (typeof CATEGORIES)[keyof typeof CATEGORIES];
