# Build from the repository root: docker build -f apps/grudge-rooms/Dockerfile .
# The room server runs Build a Grudge's own simulation and checks sign-ins the way the Grudge Hub does, so it
# takes those two apps' code alongside its own.
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8790
COPY apps/grudge-rooms/package.json apps/grudge-rooms/package-lock.json ./apps/grudge-rooms/
RUN cd apps/grudge-rooms && npm ci --omit=dev --no-audit --no-fund
COPY apps/grudge-rooms/server ./apps/grudge-rooms/server
COPY apps/build-a-grudge/js/sim.js apps/build-a-grudge/js/worldspec.js ./apps/build-a-grudge/js/
COPY apps/build-a-grudge/vendor/rapier ./apps/build-a-grudge/vendor/rapier
COPY apps/grudge-hub/server ./apps/grudge-hub/server
USER node
EXPOSE 8790
HEALTHCHECK CMD wget -qO- http://127.0.0.1:8790/health || exit 1
CMD ["node", "apps/grudge-rooms/server/index.js"]
