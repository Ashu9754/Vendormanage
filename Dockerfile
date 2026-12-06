# syntax=docker/dockerfile:1.7
# Multi-stage image with three targets:
#   web     - Next.js standalone server (port 3000)
#   worker  - BullMQ import worker + email dispatcher
#   migrate - one-shot `prisma migrate deploy` (run before each release)
# No secrets are baked in: every setting comes from the runtime environment.

FROM node:24-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && apt-get clean
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS deps
COPY package.json package-lock.json ./
COPY prisma ./prisma
COPY prisma.config.ts ./
RUN npm ci

FROM deps AS build
COPY . .
# Build-time placeholders only (no connection is made during the build).
RUN DATABASE_URL="postgresql://build:build@localhost:5432/build" APP_URL="https://build.invalid" npm run build

FROM base AS web
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
RUN groupadd -r app && useradd -r -g app app
COPY --from=build --chown=app:app /app/.next/standalone ./
COPY --from=build --chown=app:app /app/.next/static ./.next/static
COPY --from=build --chown=app:app /app/public ./public
USER app
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]

FROM deps AS worker
ENV NODE_ENV=production
RUN groupadd -r app && useradd -r -g app app
COPY --chown=app:app src ./src
COPY --chown=app:app tsconfig.json ./
USER app
CMD ["npm", "run", "worker:prod"]

FROM deps AS migrate
ENV NODE_ENV=production
CMD ["npx", "prisma", "migrate", "deploy"]
