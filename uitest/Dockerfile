FROM node:20-alpine
WORKDIR /app
COPY uitest/package.json ./
RUN --mount=type=cache,target=/root/.npm npm install --no-audit --no-fund
# mã nguồn frontend được copy vào để node_modules ở /app/node_modules phân giải được
COPY frontend/src ./src
COPY frontend/public ./public
COPY uitest/vitest.config.js uitest/setup.js ./
COPY uitest/tests ./tests
CMD ["npx", "vitest", "run", "--reporter=verbose"]
