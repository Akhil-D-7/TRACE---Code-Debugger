FROM node:24-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 openjdk-17-jdk-headless ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json ./package.json
COPY server ./server
COPY web ./web

ENV HOST=0.0.0.0
ENV NODE_ENV=production

EXPOSE 7331

CMD ["node", "server/index.js"]
