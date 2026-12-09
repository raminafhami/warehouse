ARG REVAL_BASE_IMAGE_PREFIX=docker.io/library
FROM ${REVAL_BASE_IMAGE_PREFIX}/node:22.23.5-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --workspace @reval/web --no-audit --no-fund
COPY apps/web apps/web
RUN npm run build --workspace @reval/web

FROM ${REVAL_BASE_IMAGE_PREFIX}/nginx:1.28.0-alpine
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
