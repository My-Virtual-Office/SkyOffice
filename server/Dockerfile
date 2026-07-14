# =============================================================================
# SkyOffice realtime office server (Colyseus / Node).
#
# Build context is the SkyOffice repo ROOT (it needs the shared `types`
# package alongside `server/`), so build with:
#
#   docker build -f server/Dockerfile .
#
# In docker-compose this is expressed as:
#   build: { context: ./SkyOffice, dockerfile: server/Dockerfile }
# =============================================================================
FROM node:18-alpine AS run
WORKDIR /app
RUN apk add --no-cache python3 make g++
COPY package.json yarn.lock ./
RUN yarn install --network-timeout 600000
COPY . .
# Install the shared `types` package if present (provides @colyseus/schema).
RUN if [ -f types/package.json ]; then cd types && yarn install --network-timeout 600000; fi
ENV PORT=2567
EXPOSE 2567
CMD ["yarn", "start"]
