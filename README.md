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

Para probar la imagen de producción en tu máquina: copiar `.env.example` a `.env`, completar y correr `docker compose up -d --build`.

### Cambios en la base

Editar `backend/prisma/schema.prisma` y crear la migración con `npx prisma migrate dev --name descripcion` (con la base local levantada). Las migraciones se aplican solas al arrancar el contenedor en producción.

## Despliegue

Cada push a `main` dispara `.github/workflows/deploy.yml`, que entra al VPS por SSH y corre `deploy.sh`:
`git reset --hard origin/main` + `docker compose up -d --build`. El build del front se hace en el VPS; no se suben archivos compilados.

Secrets del repositorio en GitHub: `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`.

En el VPS el proyecto vive en `/root/lomas-padel`, con su `.env` (no versionado). La app se expone en el puerto `APP_PORT` (3008); la base no se expone.
