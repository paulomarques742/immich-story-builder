# syntax=docker/dockerfile:1
# One image: the server (API and pages) and the built web app.
#   docker build -f casaos/Dockerfile -t memoire .

FROM --platform=$BUILDPLATFORM node:24-alpine AS web
WORKDIR /web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
# Map place logic, shared with the server.
COPY server/src/lib/places.ts /server/src/lib/places.ts
RUN npm run build

FROM node:24-alpine AS deps
WORKDIR /app
COPY server/package*.json ./
RUN npm ci --omit=dev

FROM node:24-alpine
RUN apk add --no-cache su-exec
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY server/package.json ./
COPY server/src ./src
COPY --from=web /web/dist ./web
ENV NODE_ENV=production PORT=8080 DATABASE_PATH=/data/db.sqlite WEB_DIST=/app/web
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
# Docker creates the data folder as root; the app itself runs without privileges.
CMD ["sh", "-c", "chown -R node:node /data && exec su-exec node node src/index.ts"]
