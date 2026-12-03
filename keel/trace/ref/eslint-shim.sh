#!/bin/sh
# memo/eslint-shim.sh: bind-mounted over node_modules/.bin/eslint inside a keeld call namespace
export NODE_PATH='/home/user/excalidraw/node_modules/.pnpm/eslint@7.32.0_supports-color@9.4.0/node_modules/eslint/node_modules:/home/user/excalidraw/node_modules/.pnpm/eslint@7.32.0_supports-color@9.4.0/node_modules:/home/user/excalidraw/node_modules/.pnpm/node_modules'${NODE_PATH:+:$NODE_PATH}
exec node /var/keel/lintshim.js "$@"
