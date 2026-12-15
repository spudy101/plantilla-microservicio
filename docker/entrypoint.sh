#!/bin/sh
# IMPORTANTE: guardar con LF (Unix), no CRLF.
#
# 1. (opcional) migraciones del servicio — RUN_MIGRATIONS=true
# 2. (opcional) seeders                — RUN_SEEDS=true
# 3. arranca el servidor compilado (exec → recibe SIGTERM directo)
#
# Las migraciones y los seeders corren con los scripts del package.json (`npm run db:*`), que
# invocan sequelize-cli a través de tsx porque el config y el script del esquema son TypeScript.
# Por eso `tsx` y `sequelize-cli` son dependencies y no devDependencies en los servicios con BD.
#
# En AWS las variables llegan como env vars del task de ECS (Secrets Manager →
# "secrets" del task definition), no hace falta leerlas acá.
set -e

echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "  ${SERVICE_NAME:-servicio} — iniciando (${NODE_ENV:-development})"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

if [ "$RUN_MIGRATIONS" = "true" ] && [ -d migrations ]; then
  echo "🗄️  Migraciones..."
  npm run db:migrate
fi

if [ "$RUN_SEEDS" = "true" ] && [ -d seeders ]; then
  echo "🌱 Seeders..."
  npm run db:seed
fi

exec node dist/server.js
