FROM node:24-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production PORT=4173
COPY --from=build /app/package.json /app/server.mjs /app/rooms.mjs /app/driving.js /app/units.js /app/transmission.js /app/cash-run.js /app/route.js /app/route-geometry.js /app/mountain-route.js ./
COPY --from=build /app/dist ./dist
COPY --from=build /app/node_modules ./node_modules
USER node
RUN node --input-type=module -e "import './rooms.mjs'"
EXPOSE 4173
CMD ["node","server.mjs"]
