# syntax=docker/dockerfile:1
# Production images of the API, the worker, the release tools and the web app (docs/ops/DEPLOYMENT.md,
# section 3), built from the repository root:
#   docker build -f docker/app/Dockerfile --target <api|worker|tools|web> --build-arg APP_VERSION=<tag> -t css-erp-<target>:<tag> .
# Every image runs as a user other than root. The development image is Dockerfile.dev beside this one.

# node:24.21.0-bookworm-slim, the same pinned base as the development image
ARG NODE_IMAGE=node@sha256:d6aa754f16b3197301076f047b5def2f02ea1dbbc2ca920407d46d7ec7f87b20
# caddy:2-alpine, Caddy 2.11.9
ARG CADDY_IMAGE=caddy@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0

FROM ${NODE_IMAGE} AS base
# OpenSSL for the Prisma CLI (migrate deploy); pnpm at the workspace's pinned version
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && npm install -g pnpm@12.10.1 && npm cache clean --force
ENV npm_config_store_dir=/pnpm-store CI=true
WORKDIR /app

# The dependencies from the lockfile alone, so a source change keeps this layer
FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=css-erp-pnpm,target=/pnpm-store pnpm fetch
COPY . .
RUN --mount=type=cache,id=css-erp-pnpm,target=/pnpm-store pnpm install --frozen-lockfile --offline

# The shared packages, the Prisma client, the API and the web app; then the API with its production
# dependencies only, under /prod/api (online: the lockfile's supply-chain check reads the
# registry's metadata of each package)
FROM deps AS build
# The release the web app names in its requests and problem reports: the image tag, given with
# --build-arg APP_VERSION=<tag>; without it the web app keeps its package version
ARG APP_VERSION=
RUN pnpm --filter "./packages/*" build \
  && pnpm --filter @css/api db:generate \
  && pnpm --filter @css/api build \
  && pnpm --filter @css/web build
RUN --mount=type=cache,id=css-erp-pnpm,target=/pnpm-store \
  pnpm --filter @css/api deploy --prod /prod/api \
  && cp -r apps/api/dist /prod/api/dist \
  && cd /prod/api \
  && rm -rf src seed scripts test prisma prisma.config.ts tsconfig*.json vitest*.mts

# The release tools: migrations, the reference syncs, the first Main Admin. They run the scripts
# through tsx and read the shipped data under docs/, so they keep the whole build.
FROM build AS tools
WORKDIR /app/apps/api
# The dependencies were installed from the frozen lockfile when the image was built, and they
# belong to root; pnpm's own check before a script would try to install them again and fail
ENV pnpm_config_verify_deps_before_run=false
USER node

# The API. Its code finds docs/security/permissions.yaml and the workflow templates four folders
# above its compiled modules, so it sits at apps/api beside docs/ as in the repository.
FROM ${NODE_IMAGE} AS api
ENV NODE_ENV=production
WORKDIR /app/apps/api
COPY --from=build /prod/api ./
COPY docs/security/permissions.yaml /app/docs/security/permissions.yaml
COPY docs/architecture/workflow-templates /app/docs/architecture/workflow-templates
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT ?? 4000}/api/v1/livez`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "dist/server.js"]

# The worker: the API's build with the Chromium that prints the PDFs, at the path the host's
# AppArmor profile (infra/apparmor/css-erp-chromium) names. Chromium runs inside its own sandbox,
# so the container needs the seccomp profile infra/seccomp/chromium.json and never --no-sandbox.
FROM api AS worker
USER root
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/css-erp/ms-playwright
RUN node node_modules/playwright-core/cli.js install --with-deps chromium \
  && rm -rf /var/lib/apt/lists/*
USER node
HEALTHCHECK NONE
CMD ["node", "dist/worker.js"]

# The web app: Caddy with the built PWA. It listens on 8080 and 8443 inside the container, so it
# needs no privilege to bind; the compose file publishes them on 80 and 443.
FROM ${CADDY_IMAGE} AS web
RUN addgroup -S caddy && adduser -S -G caddy -H -s /sbin/nologin caddy \
  && chown -R caddy:caddy /data /config
COPY infra/caddy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/apps/web/dist /srv
USER caddy
EXPOSE 8080 8443
