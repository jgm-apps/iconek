# Production image: builds the web client and server, then runs one Node process
# that serves both the API and the client on port 3001.
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY client/package.json client/
COPY lite/package.json lite/
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
# LibreOffice converts PowerPoint/Word files; FFmpeg converts older video formats.
# The font packages provide same-size replacements for Calibri, Cambria, Arial, Times New Roman etc.
RUN apt-get update && apt-get install -y --no-install-recommends \
      libreoffice-impress libreoffice-writer ffmpeg fontconfig \
      fonts-crosextra-carlito fonts-crosextra-caladea fonts-liberation2 fonts-dejavu fonts-noto-core \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app/server
ENV NODE_ENV=production DATA_DIR=/data PORT=3001
COPY --from=build /app/node_modules /app/node_modules
COPY --from=build /app/server/package.json ./
COPY --from=build /app/server/dist ./dist
COPY --from=build /app/server/assets ./assets
COPY --from=build /app/client/dist /app/client/dist
# Run as the unprivileged "node" user; it owns the data and backup folders.
RUN mkdir -p /data /backups && chown node:node /data /backups
USER node
VOLUME /data
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3001)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "dist/index.js"]
