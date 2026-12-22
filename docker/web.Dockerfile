# syntax=docker/dockerfile:1
# Frontend image (Next.js 16, App Router + BFF). Node 24 LTS.
# Multi-stage: build (installs the frontend deps + `next build` in standalone mode)
# -> slim runtime that only carries the self-contained output (server.js + the
# minimal node_modules that Next traces). See `output: "standalone"` in next.config.
#
# Build context = repo root (pnpm monorepo). The root `.dockerignore` keeps the
# context small and any `.env` out.

# ---- Common base ----
# Exact Node patch (same in the runtime stage): the deploy runs `compose build` without
# `--pull`, so a floating `24-slim` would keep the cached base and never get runtime fixes.
FROM node:24.23.0-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f AS base
ENV CI=true
RUN corepack enable
# No `pnpm` command may run in this stage: without a package.json in sight, corepack
# would download and run whatever pnpm is LATEST on npm. pnpm only runs after the
# manifests are copied, so corepack uses the hash-pinned `packageManager` version.
WORKDIR /app

# ---- Build ----
FROM base AS build
# Manifests first (caches the install). The workspace ones (apps/api, packages/core)
# are copied too so that `--frozen-lockfile` validates the whole lockfile. The
# `sextante...` filter installs the root (the frontend) and its workspace
# dependencies (@sextante/core), not the API.
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY apps/api/package.json ./apps/api/package.json
COPY packages/core/package.json ./packages/core/package.json
# pnpm store at a fixed path so it can be mounted as a BuildKit cache: that way
# `pnpm install` does not re-download the whole tree when the lockfile changes. The
# version check fails the build if corepack ever resolves anything but the pinned pnpm.
RUN pnpm config set store-dir /pnpm/store \
    && test "$(pnpm -v)" = "$(node -p "require('./package.json').packageManager.split('@')[1].split('+')[0]")"
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter "sextante..."

# API URL. CRITICAL: next.config's /api/* rewrite is evaluated at BUILD TIME and
# frozen into the manifest (the standalone server does NOT recompute it at
# runtime). That is why API_URL must be present during `next build`, not just as
# a runtime env var. In production Compose's internal network (http://api:3001) is
# baked in: the Next server resolves the destination on each request, already
# inside that network.
ARG API_URL=http://api:3001
ENV API_URL=$API_URL

# Canonical public URL of the site. Next inlines it (metadataBase, canonical,
# hreflang) and sitemap.xml and robots.txt use it to emit absolute URLs. It is baked
# in at BUILD TIME (NEXT_PUBLIC_*), so it MUST be present during `next build`: if
# missing, the code falls back to http://localhost:3000 and the sitemap becomes
# useless to Google. The local default only covers a standalone `docker build`; in
# prod the compose file requires it (see docker-compose.prod.yml).
ARG NEXT_PUBLIC_SITE_URL="http://localhost:3000"
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL

# PUBLIC donations switch ("buy me a coffee"): inlined at BUILD TIME (like every
# NEXT_PUBLIC_). "1" shows the button/section; empty hides it. Not a secret (the
# Stripe secret key lives only in the backend, see the `api` service).
ARG NEXT_PUBLIC_DONATIONS_ENABLED=""
ENV NEXT_PUBLIC_DONATIONS_ENABLED=$NEXT_PUBLIC_DONATIONS_ENABLED

# Self-hosted analytics (Umami). ANALYTICS_URL is internal (like API_URL, the
# /stats/* rewrites are frozen at build time); the site ID is PUBLIC and inlined at
# build time. Empty = no analytics: neither rewrites nor script.
ARG ANALYTICS_URL=""
ENV ANALYTICS_URL=$ANALYTICS_URL
ARG NEXT_PUBLIC_ANALYTICS_WEBSITE_ID=""
ENV NEXT_PUBLIC_ANALYTICS_WEBSITE_ID=$NEXT_PUBLIC_ANALYTICS_WEBSITE_ID

# Frontend code and build. `pnpm build` builds @sextante/core first (its `dist/`
# is not in the context: .dockerignore excludes it). `output: "standalone"`
# produces .next/standalone (server.js + minimal node_modules) and .next/static separately.
# Only what `next build` reads is copied, not the whole context: with `COPY . .` a change to
# the API, the docs or CI invalidated this layer and re-ran the whole Next build on every
# deploy. The list must be kept complete by hand, and a missing input does not always fail
# the build: an optional one (a root `instrumentation.ts`, `mdx-components.tsx`, a new
# content directory read through `fs`, which counts as empty when absent) just drops out of
# the image. `src/web-dockerfile.test.ts` fails when a tracked root-level entry is neither
# copied here nor listed there as not needed by the build.
COPY packages/core ./packages/core
COPY next.config.ts next-env.d.ts tsconfig.json postcss.config.mjs ./
COPY messages ./messages
COPY content ./content
COPY public ./public
COPY src ./src
RUN pnpm build

# ---- Runtime ----
FROM node:24.23.0-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f AS runtime
WORKDIR /app
ENV NODE_ENV=production
# The server listens on 0.0.0.0:3000 by default (Next standalone).
ENV HOSTNAME=0.0.0.0
ENV PORT=3000

# Self-contained output: server.js + traced node_modules. Copied already owned by
# the `node` user so it can run unprivileged (see USER below).
COPY --from=build --chown=node:node /app/.next/standalone ./
# Static files and public assets (Next standalone does NOT include them).
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public

# Unprivileged: if someone manages to run code in the container, it does not run
# as root. The `node` image already ships the `node` user (uid 1000). The server
# listens on 3000, which is not privileged, so root is not needed for anything.
USER node

EXPOSE 3000
CMD ["node", "server.js"]
