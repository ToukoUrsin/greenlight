FROM oven/bun:1-debian
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY web/package.json web/package.json
RUN cd web && bun install --production
COPY . .
ENV DATA_DIR=/data PORT=8080 NODE_ENV=production
EXPOSE 8080
CMD ["bun", "web/server.ts"]
