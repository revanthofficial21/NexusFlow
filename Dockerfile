# One image, one process: the client is built and then served by the API, so a
# deployment is a single URL with no CORS to configure between two hosts.

# ---------------------------------------------------------------- client build
FROM node:20-alpine AS client

WORKDIR /app/client

COPY client/package*.json ./
RUN npm ci

COPY client/ ./

# An empty base means "same origin" - see client/src/services/apiBase.js.
ENV VITE_API_URL=""
RUN npm run build

# ---------------------------------------------------------------- server runtime
FROM node:20-alpine AS runtime

ENV NODE_ENV=production
WORKDIR /app

# Production dependencies only.
COPY server/package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server/ ./

# The built client, where server/src/app.js looks for it.
COPY --from=client /app/client/dist ./client-dist
ENV CLIENT_DIST=/app/client-dist

# The API writes nothing to disk, so it can run unprivileged.
USER node

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 5000) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "src/index.js"]
