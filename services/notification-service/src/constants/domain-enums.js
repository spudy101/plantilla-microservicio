// services/notification-service/src/constants/domain-enums.js
//
// Única puerta a los valores de dominio del servicio (canales, estados, categorías).
//
// Antes vivían en el modelo de Sequelize y los services los importaban de ahí: para leer
// `STATUS.SENT`, la lógica de negocio tenía que cargar el archivo del ORM. Acá no hay ORM,
// así que el negocio puede depender de estos valores sin arrastrar la persistencia
// (SOLID: D). El modelo los importa desde acá, no al revés.

const CHANNELS = Object.freeze({ IN_APP: 'IN_APP', EMAIL: 'EMAIL' });
const STATUS = Object.freeze({ PENDING: 'PENDING', SENT: 'SENT', FAILED: 'FAILED' });
const CATEGORIES = Object.freeze({ WELCOME: 'WELCOME', SECURITY: 'SECURITY', ACCOUNT: 'ACCOUNT', GENERAL: 'GENERAL' });

module.exports = { CHANNELS, STATUS, CATEGORIES };
