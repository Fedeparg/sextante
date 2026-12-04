# syntax=docker/dockerfile:1
# API image (NestJS). Node 24 LTS (we do not use odd/non-LTS versions).
# Multi-stage: deps (workspace install + @sextante/core) -> prod-deps (`pnpm deploy --prod`:
# a self-contained production node_modules) and build (compiles the API) -> slim runtime.

# ---- Shared base ----
# Exact Node patch (same in the runtime stage): the deploy runs `compose build` without
# `--pull`, so a floating `24-slim` would keep the cached base and never get runtime fixes.
FROM node:24.22.1-slim@sha256:be8204d4bd327363357f532187b752ff62759c31bedf98e9e18fc08c9cbd605c AS base
ENV CI=true
RUN corepack enable
# No `pnpm` command may run in this stage: without a package.json in sight, corepack
# would download and run whatever pnpm is LATEST on npm. pnpm only runs after the
# manifests are copied, so corepack uses the hash-pinned `packageManager` version.
WORKDIR /app

# ---- Dependencies (workspace install for compiling) ----
FROM base AS deps
# Manifests first (caches the install).
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY apps/api/package.json ./apps/api/package.json
COPY packages/core/package.json ./packages/core/package.json
# pnpm store at a fixed path so it can be mounted as a BuildKit cache: that way
# `pnpm install` does not re-download the whole tree when the lockfile changes. The
# version check fails the build if corepack ever resolves anything but the pinned pnpm.
RUN pnpm config set store-dir /pnpm/store \
    && test "$(pnpm -v)" = "$(node -p "require('./package.json').packageManager.split('@')[1].split('+')[0]")"
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter @sextante/api...

# @sextante/core (logic shared with the frontend), compiled to its `dist/`. Both the API build
# and the production dependencies below start from here.
COPY packages/core ./packages/core
RUN pnpm --filter @sextante/core build

# ---- Production dependencies ----
# Only depends on the manifests and @sextante/core, so an API source change reuses it.
# `pnpm deploy --prod` writes a SELF-CONTAINED node_modules (no symlinks to the root store)
# into /app/deploy; here apps/api holds only its package.json, so that is all it copies
# besides node_modules. `inject-workspace-packages` is set for this command only: without it
# pnpm 10+ needs `--legacy`, whose node_modules also carries the workspace ROOT's dependencies
# (Next, Recharts, sharp, the SWC binaries, TypeScript, Vitest: ~390 MB the API never loads).
# With it, deploy prunes the lockfile to the API's production closure (React stays: resend
# renders its emails with it), and @sextante/core is copied in (its `dist/` + package.json)
# instead of linked. Development keeps the default (symlinked workspace packages): the
# setting is not written to pnpm-workspace.yaml.
FROM deps AS prod-deps
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm --config.inject-workspace-packages=true --filter @sextante/api deploy --prod /app/deploy

# ---- Build ----
FROM deps AS build
COPY apps/api ./apps/api
RUN pnpm --filter @sextante/api build

# ---- Runtime ----
FROM node:24.22.1-slim@sha256:be8204d4bd327363357f532187b752ff62759c31bedf98e9e18fc08c9cbd605c AS runtime
WORKDIR /app
ENV NODE_ENV=production

# Unprivileged: the Node base image ships the `node` user (uid 1000). Running as root would
# give an RCE in the app full permissions inside the container (and over any mounted volume).
# `--chown` on the COPY avoids an extra `chown` layer that would duplicate files.
# Allowlist: the image only needs what `node dist/main.js` and `node dist/db/migrate.js`
# load. package.json carries `"type": "module"` and the version /api/health reports; the
# one-shot `migrate` service applies the .sql files in `drizzle/`. Dependencies first and the
# compiled code last, so a source-only change leaves the node_modules layer untouched.
COPY --from=prod-deps --chown=node:node /app/deploy/package.json ./
COPY --from=prod-deps --chown=node:node /app/deploy/node_modules ./node_modules
COPY --from=build --chown=node:node /app/apps/api/drizzle ./drizzle
COPY --from=build --chown=node:node /app/apps/api/dist ./dist
USER node

EXPOSE 3001
CMD ["node", "dist/main.js"]
