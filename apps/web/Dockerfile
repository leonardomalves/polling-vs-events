# @author      Leonardo Lima (KREV)
# @email       leonardomalvesg@gmail.com
# @github      https://github.com/leonardomalves
#
# @project     polling-vs-events
# @file        Dockerfile
# @description Builds the Vite SPA with the VITE_* build arguments, runs the bundle gate and serves dist/ from nginx without source maps (docs/07, section 7.5).
#
# Copyright (c) 2026 Leonardo Lima

FROM node:22-alpine AS build
# pnpm is pinned to the version of the root package.json "packageManager" field
RUN npm install --global pnpm@12.23.0
WORKDIR /repo
COPY . .
# core-js (pulled in by the root tooling) has an install script that pnpm 12 blocks; deny it explicitly
RUN pnpm install --frozen-lockfile --filter @pve/web... --allow-build='!core-js'

# VITE_* values are baked into the bundle at build time (docs/03, section 8.2)
ARG VITE_API_BASE_URL=http://localhost:3000
ARG VITE_POLLING_INTERVAL_MS=2000
ARG VITE_TELEMETRY_INTERVAL_MS=2000
ARG VITE_EVENTS_RESYNC_SECONDS=0
ARG VITE_RESET_JITTER_MS=2000
ARG VITE_SNAPSHOT_LIMIT=100
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL \
    VITE_POLLING_INTERVAL_MS=$VITE_POLLING_INTERVAL_MS \
    VITE_TELEMETRY_INTERVAL_MS=$VITE_TELEMETRY_INTERVAL_MS \
    VITE_EVENTS_RESYNC_SECONDS=$VITE_EVENTS_RESYNC_SECONDS \
    VITE_RESET_JITTER_MS=$VITE_RESET_JITTER_MS \
    VITE_SNAPSHOT_LIMIT=$VITE_SNAPSHOT_LIMIT
# the build also runs the bundle gate (initial JS and CSS budgets, cascade layer order, no source maps)
RUN pnpm --filter @pve/web build

FROM nginx:stable-alpine
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/apps/web/dist/ /usr/share/nginx/html/
# US-007-CA-08: the final image must not carry source maps; fail the build if one slipped in
RUN if [ -n "$(find /usr/share/nginx/html -name '*.map')" ]; then echo 'source maps found in the image' >&2; exit 1; fi
EXPOSE 80
HEALTHCHECK --interval=10s --timeout=3s --retries=5 \
  CMD wget -q -O /dev/null http://127.0.0.1/healthz || exit 1
