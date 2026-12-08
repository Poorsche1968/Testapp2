FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && mkdir -p /srv/werkraum-uploads && chown node:node /srv/werkraum-uploads
COPY server.mjs ./
COPY lib ./lib
COPY migrations ./migrations
COPY public ./public
USER node
EXPOSE 8080
CMD ["node","server.mjs"]