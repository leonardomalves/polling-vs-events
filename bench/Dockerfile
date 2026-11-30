# @author      Leonardo Lima (KREV)
# @email       leonardomalvesg@gmail.com
# @github      https://github.com/leonardomalves
#
# @project     polling-vs-events
# @file        Dockerfile
# @description Benchmark image: Node 22 orchestrator (compiled) plus the k6 binary copied from the official grafana/k6 image.
#
# Copyright (c) 2026 Leonardo Lima

# The build context is the repository root (infra/docker-compose.yml: context "..").
ARG K6_VERSION=0.54.0
FROM grafana/k6:${K6_VERSION} AS k6

FROM node:22-slim AS build
RUN corepack enable
WORKDIR /repo
COPY . .
# Only @pve/bench and its dependencies are installed; "pnpm deploy" (pnpm 12) needs no extra flag here
# because @pve/bench has no workspace dependencies. The "files" field of the package limits the output to dist and k6.
RUN pnpm install --frozen-lockfile --filter @pve/bench... \
 && pnpm --filter @pve/bench run build \
 && pnpm --filter @pve/bench deploy --prod /out

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app/bench
COPY --from=k6 /usr/bin/k6 /usr/bin/k6
COPY --from=build /out/ ./
COPY bench/k6 ./k6
# The container runs as root on purpose: it reads /var/run/docker.sock (stats and chaos control), whose group varies per host.
ENTRYPOINT ["node", "dist/main.js"]
