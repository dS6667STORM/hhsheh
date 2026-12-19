# Which Wisp setup should I use?

| Setup | Good for | Limits |
|---|---|---|
| **Built-in Worker Wisp** (default, no setup) | Trying HALO out, a handful of users, demos | Cloudflare Workers can't open TCP to most Cloudflare-hosted sites or CDNs, so logos/images/some sites will be missing. No UDP. Slower. |
| **Your own Node Wisp on a VPS** (`Deploy/`) | Anything real: a class, a friend group, a public site | Costs a few dollars a month. You maintain one box. |

**For production, always use the VPS.** The Worker still serves the site; it just forwards `/wisp/` to your server.

## 10-minute setup

1. On a small VPS (1 vCPU / 1 GB is fine to start; pick the region closest to your users):
   ```
   cd Deploy
   export WISP_SHARED_SECRET="$(openssl rand -hex 32)"   # keep this value
   docker compose up -d --build
   ```
2. Put TLS in front of it. Edit `Caddyfile` with your domain; Caddy gets the certificate automatically.
3. Tell the Worker where it is (secrets are never committed):
   ```
   npx wrangler secret put WISP_ORIGIN          # wss://wisp.yourdomain.com/
   npx wrangler secret put WISP_SHARED_SECRET   # the same value as step 1
   ```
4. Pin dependencies, then deploy:
   ```
   npm install && npm run pin      # locks the exact engine versions you tested
   npm run deploy                  # refuses to deploy while anything is still "latest"
   ```
5. Check it: open the site, Settings shows your Wisp server; `npm run bench` measures throughput.

## Production checklist

- [ ] `WISP_SHARED_SECRET` set on both sides, port 4200 **not** exposed publicly (compose binds it to 127.0.0.1; Caddy fronts it)
- [ ] `npm run pin` done and `package.json` + `package-lock.json` committed
- [ ] `TMDB_READ_ACCESS_TOKEN` set if you want Cinema (`wrangler secret put TMDB_READ_ACCESS_TOKEN`)
- [ ] Global rate limit: `WISP_LIMITER` is enabled in `wrangler.jsonc`; confirm the deploy accepts it and `namespace_id` is unique on your account
- [ ] `npm test` passes; `npm run test:e2e` passes (needs `npm i -D playwright && npx playwright install chromium`)
- [ ] You've read the terms of your host: proxies and third-party game mirrors can get an account suspended, and you are responsible for what your users load through it
- [ ] Tuning: see `TUNING.md` (BBR, fast open, port speed)
