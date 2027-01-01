# syntax=docker/dockerfile:1

# Build from the repository root so the bun workspace is available:
#   docker build -f apps/web/Dockerfile -t postlotl-web .

FROM oven/bun:1.5.0-alpine AS bun

FROM node:22-alpine AS base
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /repo

FROM base AS deps
COPY package.json bun.lock ./
COPY apps/web/package.json apps/web/
COPY apps/tracker/package.json apps/tracker/
COPY packages/math/package.json packages/math/
RUN --mount=type=cache,id=bun-cache,target=/root/.bun/install/cache \
  bun install --frozen-lockfile --filter web

FROM deps AS build
COPY apps/web apps/web
RUN bun run --filter web build

FROM node:22-alpine AS runtime
ENV NODE_ENV=production \
  PORT=5100 \
  DATA_DIR=/data
WORKDIR /app
RUN mkdir -p /data && chown node:node /data
COPY --from=build --chown=node:node /repo/apps/web/.output ./
USER node
VOLUME /data
EXPOSE 5100
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/api/health || exit 1
CMD ["node", "server/index.mjs"]
