#!/bin/bash
# Build the keel workload base on a fresh Boat sandbox (same as keel-base, without Firecracker).
set -e
cd ~
if [ ! -d excalidraw ]; then git clone -q https://github.com/excalidraw/excalidraw.git; fi
cd excalidraw && git checkout -q 548eff0c3dedbee7a1839f66940098e65d9446a2
node -v
(sudo corepack enable >/dev/null 2>&1 && corepack prepare pnpm@11.28.12 --activate >/dev/null 2>&1) || sudo npm i -g pnpm@11.28.12 >/dev/null 2>&1
pnpm -v
time pnpm install --frozen-lockfile 2>&1 | tail -5
du -sh node_modules | cut -f1
