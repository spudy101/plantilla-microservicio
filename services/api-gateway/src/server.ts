// services/api-gateway/src/server.ts
//
// Sin BD y sin handlers de eventos: el gateway solo enruta.

import config from './config';
import BaseServer from '@plantilla/shared/base/base.server';
import GatewayApp from './app';

void new BaseServer({
  serviceName: 'api-gateway',
  port: config.server.port,
  createApp: () => new GatewayApp().getApp()
}).start();
