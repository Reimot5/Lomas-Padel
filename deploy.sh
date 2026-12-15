#!/usr/bin/env bash
# Despliegue en el VPS: trae los últimos cambios y reconstruye la app.
# Lo ejecuta GitHub Actions por SSH en cada push a main; también se puede correr a mano.
set -euo pipefail

cd "$(dirname "$0")"

if [ ! -f .env ]; then
  echo "Falta el archivo .env (copiar .env.example y completarlo)." >&2
  exit 1
fi

git fetch --prune origin
git reset --hard origin/main

docker compose up -d --build --remove-orphans
docker image prune -f >/dev/null

PORT=$(grep -E '^APP_PORT=' .env | cut -d= -f2 | tr -d '[:space:]')
PORT=${PORT:-3008}

echo "Esperando que la app responda en el puerto $PORT..."
for i in $(seq 1 30); do
  if curl -fsS "http://localhost:$PORT/api/health" >/dev/null 2>&1; then
    echo "Deploy OK"
    exit 0
  fi
  sleep 2
done

echo "La app no respondió a tiempo. Últimos logs:" >&2
docker compose logs --tail=50 app >&2
exit 1
