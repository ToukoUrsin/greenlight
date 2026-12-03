FROM oven/bun:1 AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN bun install
COPY . .
RUN bunx vite build

FROM oven/bun:1
WORKDIR /app
COPY --from=build /app/dist dist
COPY media media
COPY server.ts .
ENV PORT=8080
EXPOSE 8080
CMD ["bun", "server.ts"]
