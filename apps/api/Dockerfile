# syntax=docker/dockerfile:1
# API image (NestJS). Node 24 LTS (we do not use odd/non-LTS versions).
# Multi-stage: deps (workspace install + @sextante/core) -> prod-deps (`pnpm deploy --prod`:
# a self-contained production node_modules) and build (compiles the API) -> slim runtime.

# ---- Shared base ----
# Exact Node patch (same in the runtime stage): the deploy runs `compose build` without
# `--pull`, so a floating `24-slim` would keep the cached base and never get runtime fixes.
FROM node:24.23.0-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f AS base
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
#
# Then the files Node never loads are dropped from it, about half of its size (~160 → ~80 MB):
# TypeScript sources and declarations (`.ts`/`.mts`/`.cts`, which covers `.d.ts`; Node refuses to
# run TypeScript from node_modules anyway), source maps (only read with --enable-source-maps,
# which the image does not use) and Markdown docs. Licence files are kept, whatever their
# extension. Same step as the deploy, so the dropped files never reach a layer.
FROM deps AS prod-deps
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm --config.inject-workspace-packages=true --filter @sextante/api deploy --prod /app/deploy \
    && find /app/deploy/node_modules -type f \
       \( -name '*.ts' -o -name '*.mts' -o -name '*.cts' -o -name '*.map' -o -name '*.tsbuildinfo' \
          -o \( -name '*.md' ! -iname 'licen[cs]e*' \) \) -delete

# ---- Build ----
# `build:src` and not `build`: @sextante/core is already compiled above, and `build` would
# compile it again before every API build.
FROM deps AS build
COPY apps/api ./apps/api
RUN pnpm --filter @sextante/api build:src

# ---- Runtime ----
FROM node:24.23.0-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f AS runtime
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
