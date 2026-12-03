#!/usr/bin/env bash
# Starts the sheet service and the page server. Sheets, orders and films (with the owners' takes) live on the
# volume at /data, so a restart or a new deploy keeps what owners have done.
set -euo pipefail
mkdir -p /data/store /data/media
# newer films in the image replace the ones on the volume; the owners' takes there are left alone
cp -ru /app/media-seed/. /data/media/
rm -rf /app/frontend/public/media
ln -sfn /data/media /app/frontend/public/media
cd /app
bun sheets/server.ts &
cd /app/frontend
exec node node_modules/.bin/vite preview --config deploy/vite.online.config.ts
