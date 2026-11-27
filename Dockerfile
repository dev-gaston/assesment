# syntax=docker/dockerfile:1.7
#
# Three stages:
#   build   compile client + server (all dev deps; glibc for the bundler's native bindings)
#   deps    production node_modules for the server only
#   runtime alpine + node + tini, no npm, non-root, read-only friendly
#
ARG NODE_VERSION=24

# ---- build -----------------------------------------------------------------
FROM node:${NODE_VERSION}-slim AS build
WORKDIR /app
# Manifests first so the dependency layer is cached until a lockfile changes.
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY client/package.json client/
RUN --mount=type=cache,target=/root/.npm \
    npm ci --no-audit --no-fund --ignore-scripts
COPY server server
COPY client client
RUN npm run build

# ---- deps (production only) -----------------------------------------------
FROM node:${NODE_VERSION}-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY client/package.json client/
RUN --mount=type=cache,target=/root/.npm \
    npm ci --omit=dev --workspace server --include-workspace-root=false \
      --no-audit --no-fund --ignore-scripts

# ---- runtime ---------------------------------------------------------------
FROM node:${NODE_VERSION}-alpine AS runtime
# npm/yarn/corepack are not needed at runtime: removing them saves space and
# leaves fewer binaries to patch. tini reaps zombies and forwards signals.
RUN apk add --no-cache tini \
 && rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx \
           /usr/local/bin/corepack /opt/yarn* /usr/local/bin/yarn /usr/local/bin/yarnpkg \
 && mkdir -p /data && chown node:node /data

ENV NODE_ENV=production \
    PORT=8080 \
    DATABASE_PATH=/data/ajaia-docs.db \
    CLIENT_DIST=/app/client/dist

WORKDIR /app
COPY --from=deps  --chown=node:node /app/node_modules     ./node_modules
COPY --from=build --chown=node:node /app/server/package.json ./server/package.json
COPY --from=build --chown=node:node /app/server/dist      ./server/dist
COPY --from=build --chown=node:node /app/client/dist      ./client/dist

USER node
EXPOSE 8080
VOLUME ["/data"]
# busybox wget: no second Node process (about 40 MB) spawned every 30 s.
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/api/health" >/dev/null || exit 1

WORKDIR /app/server
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "--disable-warning=ExperimentalWarning", "dist/index.js"]
