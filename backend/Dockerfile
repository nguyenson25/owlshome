# syntax=docker/dockerfile:1
# --- deps: cài dependency production
FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json ./
RUN --mount=type=cache,target=/root/.npm \
    npm install --omit=dev --no-audit --no-fund

# --- runtime: alpine trơn + chỉ binary node (bỏ npm/yarn, ~50MB thay vì ~140MB)
FROM alpine:3.21
RUN apk add --no-cache libstdc++ \
 && addgroup -S app && adduser -S app -G app
COPY --from=deps /usr/local/bin/node /usr/local/bin/node
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY db ./db
RUN mkdir -p /app/uploads && chown app:app /app/uploads
USER app
EXPOSE 4000
CMD ["node", "src/server.js"]
