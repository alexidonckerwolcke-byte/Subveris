# syntax=docker/dockerfile:1

# Builder stage: install dependencies and build the Vite client.
FROM node:22-alpine AS builder
WORKDIR /app

# Copy package metadata and install all dependencies for the build.
COPY package.json package-lock.json* ./
RUN npm ci || npm install --no-audit --no-fund --legacy-peer-deps

# Copy the full repo and build the client.
COPY . ./
RUN npm run build && \
    rm -rf /app/public && \
    mv /app/dist/public /app/public && \
    npm prune --production


# Runtime stage: use the built static assets and the root server.
FROM node:22-alpine AS runtime
WORKDIR /app

RUN apk add --no-cache dumb-init curl

ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0

COPY --from=builder /app/package.json /app/package-lock.json* ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/server.js ./server.js
COPY --from=builder /app/server ./server
COPY --from=builder /app/shared ./shared
COPY --from=builder /app/public ./public

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD /bin/sh -c 'curl -f http://localhost:${PORT:-3000}/api/health || exit 1'

ENTRYPOINT ["dumb-init", "--"]
CMD ["node", "server.js"]
