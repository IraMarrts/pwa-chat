FROM node:22-bookworm-slim AS dependencies
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY tsconfig.json vite.config.ts vitest.config.ts ./
COPY packages ./packages

FROM node:22-bookworm-slim AS backend
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY tsconfig.json ./
COPY packages ./packages
COPY server ./server
ENV NODE_ENV=production
USER node
CMD ["node", "--import", "tsx", "server/main.ts"]

FROM dependencies AS build-profile
COPY apps/profile-remote ./apps/profile-remote
RUN npm run build:profile

FROM dependencies AS build-shell
COPY apps/shell ./apps/shell
COPY server ./server
RUN npm run build:shell

FROM nginx:stable-alpine AS profile
COPY deploy/profile.conf /etc/nginx/conf.d/default.conf
COPY --from=build-profile /app/apps/profile-remote/dist/ /usr/share/nginx/html/

FROM nginx:stable-alpine AS shell
COPY deploy/shell.conf /etc/nginx/conf.d/default.conf
COPY --from=build-shell /app/apps/shell/dist/ /usr/share/nginx/html/
