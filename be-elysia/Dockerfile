FROM oven/bun:1-alpine
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production
COPY . .
EXPOSE 3001
CMD ["sh", "-c", "bun run db:init && bun src/index.ts"]
