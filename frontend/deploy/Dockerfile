# The online copy of the studio's site (https://tomorrowstudio.fly.dev): the built pages, the sheet service
# and the re-cut, the way frontend/tools/show.sh runs them on one machine. Built by frontend/deploy.sh from a staged copy.
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg chromium ca-certificates \
  && rm -rf /var/lib/apt/lists/*
RUN npm install -g bun @anthropic-ai/claude-code
WORKDIR /app
COPY frontend/package.json frontend/bun.lock frontend/
RUN cd frontend && bun install --frozen-lockfile
COPY contracts contracts
COPY brief brief
COPY recut recut
COPY sheets sheets
COPY editor editor
COPY frontend frontend
RUN cd frontend && node node_modules/.bin/vite build
COPY media /app/media-seed
COPY start.sh /app/start.sh
CMD ["bash", "/app/start.sh"]
