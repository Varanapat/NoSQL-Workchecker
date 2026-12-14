# สร้าง image เดียวที่มีทั้ง backend (Express) และหน้าเว็บ (React build) -- build context = โฟลเดอร์ TA-NoSql
FROM node:24-slim AS web
WORKDIR /web
COPY neo4j-homework-grader-frontend/package*.json ./
RUN npm ci
COPY neo4j-homework-grader-frontend/ ./
RUN npm run build

FROM node:24-slim AS api
WORKDIR /api
COPY neo4j-homework-grader-backend/package*.json ./
RUN npm ci
COPY neo4j-homework-grader-backend/tsconfig.json ./
COPY neo4j-homework-grader-backend/src ./src
RUN npx tsc && npm prune --omit=dev

FROM node:24-slim
ENV NODE_ENV=production PORT=4000 DB_PATH=/data/app.db STATIC_DIR=/app/public
WORKDIR /app
COPY --from=api /api/node_modules ./node_modules
COPY --from=api /api/dist ./dist
COPY --from=api /api/package.json ./
COPY --from=web /web/dist ./public
RUN mkdir -p /data /backups && chown node:node /data /backups
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --start-period=15s CMD node -e "fetch('http://127.0.0.1:4000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server.js"]
