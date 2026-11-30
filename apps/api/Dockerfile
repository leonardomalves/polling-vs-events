# @author      Leonardo Lima (KREV)
# @email       leonardomalvesg@gmail.com
# @github      https://github.com/leonardomalves
#
# @project     polling-vs-events
# @file        Dockerfile
# @description Multi-stage image of the API: pnpm workspace build, pnpm deploy of production dependencies, non-root runtime.
#
# Copyright (c) 2026 Leonardo Lima
# Build context is the repository root: docker build -f apps/api/Dockerfile .
FROM node:26-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile --filter @pve/api... \
 && pnpm --filter @pve/api run build \
 && pnpm --filter @pve/api deploy --prod /out

FROM node:26-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out/ ./
COPY apps/api/migrations ./migrations
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
