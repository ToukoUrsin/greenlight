FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npx vite build
# the old product name in the shop-monitor terminal text: renamed in the built bundle only (same as world/tools/finale/ts-sync.sh)
RUN for f in dist/assets/*.js; do sed -i -e 's#greenlight/web#tomorrowstudio/web#g' -e 's#github.com:greenlight/#github.com:tomorrowstudio/#g' -e 's#greenlight[.]fly[.]dev#tomorrowstudio.fly.dev#g' "$f"; done

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
