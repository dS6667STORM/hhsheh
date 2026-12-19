FROM node:22-slim
WORKDIR /app
# DNS lookups use libuv's thread pool (default size 4); a page opening many connections to new hosts
# would queue behind it. 32 removes that bottleneck at negligible memory cost.
ENV UV_THREADPOOL_SIZE=64
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY server.mjs safe-net.mjs ./
USER node
EXPOSE 4200
# ipv4first: a VPS without working IPv6 would otherwise wait for an IPv6 attempt to fail before using IPv4.
CMD ["node", "--max-old-space-size=1024", "--dns-result-order=ipv4first", "server.mjs"]
