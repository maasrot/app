# build: install production deps (better-sqlite3 may need to compile)
FROM node:22-bookworm-slim AS deps
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# runtime: just node, the deps and the API
FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY api ./api
COPY tsconfig.api.json ./
EXPOSE 8080
CMD ["node_modules/.bin/tsx", "api/src/server.ts"]
