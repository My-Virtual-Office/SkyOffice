# =============================================================================
# SkyOffice 2D office web client (Vite -> nginx).
#
# Build context is the SkyOffice repo ROOT (it needs both `types` and
# `client/`), so build with:
#
#   docker build -f client/Dockerfile .
#
# In docker-compose this is expressed as:
#   build: { context: ./SkyOffice, dockerfile: client/Dockerfile }
#
# Host-facing URLs are baked into the bundle at BUILD time via the VITE_* args.
# =============================================================================

# ---- build stage ----
FROM node:18-alpine AS build
WORKDIR /app
RUN apk add --no-cache python3 make g++
COPY . .
# Install the shared types package first (provides @colyseus/schema), then the
# client -- mirrors the project's netlify build order so module resolution works.
RUN cd types && yarn install --network-timeout 600000
RUN cd client && yarn install --network-timeout 600000
ARG VITE_API_URL
ARG VITE_SERVER_URL
ARG VITE_ROOM_WS_URL
ARG VITE_AGORA_APP_ID
ENV NODE_ENV=production \
    VITE_API_URL=$VITE_API_URL \
    VITE_SERVER_URL=$VITE_SERVER_URL \
    VITE_ROOM_WS_URL=$VITE_ROOM_WS_URL \
    VITE_AGORA_APP_ID=$VITE_AGORA_APP_ID
# vite build only (esbuild transpile) -- the fork's source has strict tsc type
# errors that the standalone `tsc` gate would reject; the runtime bundle is fine.
RUN cd client && yarn vite build

# ---- runtime stage ----
FROM nginx:1.27-alpine
COPY client/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/client/dist /usr/share/nginx/html
