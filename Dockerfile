# Imagen única: compila el front (React) y el back (Express) y los sirve juntos.

# ---- 1. Front ----
FROM node:22-alpine AS frontend
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# ---- 2. Back ----
FROM node:22-alpine AS backend
RUN apk add --no-cache openssl
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci
COPY backend/ ./
RUN npx prisma generate && npm run build && npm prune --omit=dev

# ---- 3. Imagen final ----
FROM node:22-alpine
RUN apk add --no-cache openssl
ENV NODE_ENV=production PORT=3000 PUBLIC_DIR=/app/public
WORKDIR /app
COPY --from=backend /app/backend/node_modules ./node_modules
COPY --from=backend /app/backend/dist ./dist
COPY --from=backend /app/backend/prisma ./prisma
COPY --from=backend /app/backend/package.json ./
COPY --from=frontend /app/frontend/dist ./public
USER node
EXPOSE 3000
# aplica migraciones pendientes y arranca
CMD ["sh", "-c", "./node_modules/.bin/prisma migrate deploy && node dist/index.js"]
