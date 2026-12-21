FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && mkdir -p data && chown node:node data
COPY --from=build /app/dist ./dist
COPY server ./server
COPY openapi.yaml ./
USER node
ENV HOST=0.0.0.0 NODE_ENV=production
EXPOSE 3010
CMD ["node", "server/index.mjs"]
