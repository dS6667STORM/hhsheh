FROM node:22-slim
WORKDIR /app
# DNS lookups use libuv's thread pool (default size 4); a page opening many connections to new hosts
# would queue behind it. 32 removes that bottleneck at negligible memory cost.
ENV UV_THREADPOOL_SIZE=32
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY server.mjs safe-net.mjs ./
USER node
EXPOSE 4200
CMD ["node", "--max-old-space-size=768", "server.mjs"]
