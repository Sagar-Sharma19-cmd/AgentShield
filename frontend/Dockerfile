# ============================================================
# AgentShield Frontend — Dockerfile (multi-stage, Next.js standalone output)
#
#   docker build --build-arg BACKEND_URL=http://backend:8081 -t agentshield-frontend .
#
# BACKEND_URL is a build argument, not a runtime variable: next.config.ts rewrites are resolved by `next build`
# and stored in the output. Changing the backend address therefore needs a rebuild.
# ============================================================

# ---- deps: exact versions from package-lock.json ----
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# ---- builder ----
FROM node:24-alpine AS builder
WORKDIR /app
ARG BACKEND_URL=http://backend:8081
# NEXT_OUTPUT=standalone is read by next.config.ts. It is set only here, so local builds and `npm start` are unchanged.
ENV BACKEND_URL=$BACKEND_URL \
    NEXT_OUTPUT=standalone \
    NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# ---- runtime: traced files only, non-root ----
FROM node:24-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000
RUN addgroup -S -g 10001 nextjs \
 && adduser -S -D -H -u 10001 -G nextjs nextjs
# The standalone server does not include public/ or .next/static; they are copied next to it.
COPY --from=builder --chown=10001:10001 /app/.next/standalone ./
COPY --from=builder --chown=10001:10001 /app/.next/static ./.next/static
COPY --from=builder --chown=10001:10001 /app/public ./public
USER 10001:10001
EXPOSE 3000
CMD ["node", "server.js"]
