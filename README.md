# Lomas Padel

Web para organizar un torneo corto de pádel: parejas, canchas y horarios, zonas, fixture automático, resultados y llave.

- `backend/`: Node + Express + TypeScript + Prisma (PostgreSQL). Sirve la API en `/api` y el front compilado.
- `frontend/`: React + Vite + Tailwind.
- Producción: una sola imagen Docker (`app`) + `db` (PostgreSQL 16), con `docker compose`.

## Desarrollo local

Requiere Node 22+ y Docker.

```bash
# 1. Base de datos local en el puerto 5434
docker run -d --name lomas-padel-devdb -e POSTGRES_USER=lomas -e POSTGRES_PASSWORD=lomas \
  -e POSTGRES_DB=lomas_padel -p 5434:5432 postgres:16-alpine

# 2. Backend (http://localhost:3000)
cd backend
cp .env.example .env
npm install
npx prisma migrate deploy
npm run dev

# 3. Frontend (http://localhost:5173, reenvía /api al backend)
cd frontend
npm install
npm run dev
```

Admin inicial en desarrollo: `admin` / `admin1234` (definido en `backend/.env`).

Para probar la imagen de producción en tu máquina: copiar `.env.example` a `.env`, completar (con `DOMAIN=localhost`) y correr `docker compose up -d --build`; queda en https://localhost (o en el `HTTPS_PORT` que pongas).

### Datos de prueba

`backend/scripts/demo-data.mjs` genera SQL con 24 parejas (con disponibilidades variadas) y 2 canchas, para un torneo de jueves a domingo. Solo carga si no hay parejas ni canchas:

```bash
node backend/scripts/demo-data.mjs | docker exec -i lomas-padel-db psql -U <usuario> -d <base>
```

## Cómo se usa (admin, en orden)

1. **Torneo**: nombre, días, último día de zonas, duración de turno y descanso mínimo.
2. **Canchas** y **Parejas**: franjas horarias disponibles por día.
3. **Zonas**: armado por compatibilidad horaria, por cabezas de serie o al azar; zonas de 3 (y de 4 cuando no da justo).
4. **Programación**: fixture automático; problemas, sugerencias, ajuste a mano (arrastrar o tocar) y **Publicar**.
5. **Resultados**: marcador por set o W.O.; tablas de posiciones y sorteo de desempate.
6. **Llave**: se arma de antemano con sus horarios; al terminar las zonas, **Armar cruces**; cada resultado hace avanzar al ganador. Tiene su propio **Publicar**.

La parte pública (`/`, `/zonas`, `/fixture`, `/resultados`, `/llave`) solo muestra lo publicado y los resultados cargados, y se actualiza sola cada minuto.

### Cambios en la base

Editar `backend/prisma/schema.prisma` y crear la migración con `npx prisma migrate dev --name descripcion` (con la base local levantada). Las migraciones se aplican solas al arrancar el contenedor en producción.

## Despliegue

Cada push a `main` dispara `.github/workflows/deploy.yml`, que entra al VPS por SSH y corre `deploy.sh`:
`git reset --hard origin/main` + `docker compose up -d --build`. El build del front se hace en el VPS; no se suben archivos compilados.

Secrets del repositorio en GitHub: `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`.

En el VPS el proyecto vive en `/root/lomas-padel`, con su `.env` (no versionado). Ni la app ni la base exponen puertos: se entra solo por Caddy.

HTTPS: el contenedor `caddy` atiende los puertos 80 y 443 para el dominio `DOMAIN` del `.env`, saca y renueva solo el certificado de Let's Encrypt y redirige `http://` a `https://`. El dominio tiene que apuntar a la IP del VPS. Para cambiarlo, editar `DOMAIN` en el `.env` y correr `docker compose up -d caddy`.
