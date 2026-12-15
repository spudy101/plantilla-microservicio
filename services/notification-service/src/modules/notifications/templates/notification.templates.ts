// services/notification-service/src/modules/notifications/templates/notification.templates.ts
//
// Textos por tipo de notificación. Centralizados para poder moverlos a BD o a
// un CMS sin tocar los handlers.

import { CATEGORIES, type Category } from '#constants/domain-enums';

/** El contenido de una notificación, sin destinatario ni canal. */
interface NotificationContent {
  category: Category;
  title: string;
  body: string;
}

const NotificationTemplates = {
  welcome: ({ firstName }: { firstName?: string | null }): NotificationContent => ({
    category: CATEGORIES.WELCOME,
    title: '¡Bienvenido!',
    body: `Hola ${firstName ?? ''}, tu cuenta fue creada correctamente.`.replace('  ', ' ')
  }),

  refreshTokenReuse: (): NotificationContent => ({
    category: CATEGORIES.SECURITY,
    title: 'Cerramos una sesión por seguridad',
    body: 'Detectamos un uso sospechoso de tu sesión y la cerramos. Si no fuiste tú, cambia tu contraseña.'
  }),

  accountStatusChanged: ({ status }: { status?: string }): NotificationContent => ({
    category: CATEGORIES.ACCOUNT,
    title: status === 'BLOCKED' ? 'Tu cuenta fue bloqueada' : 'Tu cuenta fue reactivada',
    body:
      status === 'BLOCKED'
        ? 'Un administrador bloqueó tu cuenta. Contacta a soporte para más información.'
        : 'Ya puedes volver a iniciar sesión.'
  })
};

export = NotificationTemplates;
