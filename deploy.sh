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

# la app no expone puertos (solo Caddy): el chequeo se hace desde adentro del contenedor
echo "Esperando que la app responda..."
for i in $(seq 1 30); do
  if docker compose exec -T app node -e "fetch('http://localhost:3000/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" >/dev/null 2>&1; then
    echo "Deploy OK"
    exit 0
  fi
  sleep 2
done

echo "La app no respondió a tiempo. Últimos logs:" >&2
docker compose logs --tail=50 app >&2
exit 1
