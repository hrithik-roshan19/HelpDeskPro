# Multi-stage Dockerfile for HelpDesk Pro PERN Prototype
FROM node:24-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json tsconfig.client.json vite.config.ts prisma.config.ts ./
COPY prisma ./prisma
COPY assets ./assets
COPY src ./src
COPY index.html ./

RUN npx prisma generate
RUN npm run build

FROM builder AS migrator
ENV NODE_ENV=production
USER node

FROM node:24-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app/package.json /app/package-lock.json ./
COPY --from=builder /app/node_modules ./node_modules
RUN npm prune --omit=dev && npm cache clean --force
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/assets ./assets
COPY --from=builder /app/prisma.config.ts ./
COPY --from=builder /app/src ./src
COPY --from=builder /app/dist ./dist

RUN mkdir -p /app/data/attachments && chown -R node:node /app
USER node

EXPOSE 3001
HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:3001/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "src/server/index.ts"]
