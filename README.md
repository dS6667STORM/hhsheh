# HALO OS

A browser and desktop-style web OS that runs on Cloudflare Workers. Web pages load through the **ProxyKit API**, called server-side by the Worker (the key never reaches the browser); Scramjet and Ultraviolet remain selectable in Settings. It also includes chat, a play-money casino, games, cinema, AI search, files and a terminal.

## Run locally
    npm ci
    npm run dev          # http://localhost:8787

## Test
    npm test             # 240 unit tests
    npm run check        # config and asset checks (add --strict before deploying)

## Deploy (Cloudflare Workers)
Needs a Cloudflare account. It will not run on a plain server: it uses Durable Objects and Workers sockets.

    npx wrangler login
    npm run deploy

### Automatic deploys from GitHub
`.github/workflows/deploy.yml` tests every push and deploys `main` to Cloudflare. Add two repository secrets (Settings > Secrets and variables > Actions):

- `CLOUDFLARE_API_TOKEN`: a token with the "Edit Cloudflare Workers" template
- `CLOUDFLARE_ACCOUNT_ID`: shown on the Workers & Pages overview page

Custom domain: uncomment `routes` in `wrangler.jsonc` and put your domain in it (the zone must be on your Cloudflare account).

## Secrets (never commit these)
Set with `npx wrangler secret put NAME`:

| Name | Purpose |
|---|---|
| `PROXYKIT_KEY` | **Required.** ProxyKit API key (from studykit.win) for the default proxy engine. The Worker calls `https://studykit.win/api/v1/fetch` with it; the key stays in the Worker (`env.PROXYKIT_KEY`). |
| `CHAT_OWNER_KEY` | Owner crown in Chat (pin, delete, post in read-only channels) |
| `GIPHY_API_KEY` or `TENOR_API_KEY` | GIF search in Chat (optional) |
| `WISP_ORIGIN`, `WISP_SHARED_SECRET` | Use your own Wisp server from `Deploy/` — only needed for the Scramjet / Ultraviolet engines (optional) |

For local development, put `PROXYKIT_KEY=your_key` in a `.dev.vars` file in the project root (never commit it).
Check the Worker's state with `GET /api/proxykit/status` (`{configured, engine, provider, keyEnv}`) or `GET /healthz`
(`proxy: "proxykit"`, `proxyConfigured`); neither ever returns the key.
ProxyKit handles HTTP(S) pages and requests only: WebSocket-only features and sites that refuse proxies may not load
through it. If a site breaks, switch the engine in Settings.

`npm run new-secret` generates a random value.

## Updating the proxy engines
Versions are pinned in `package.json` and `package-lock.json`. To upgrade on purpose: `npm run update-engines` (it re-pins and runs the tests).

## Notes
- Only use this where you have the right to. A public proxy can be abused; keep the link private or put Cloudflare Access in front of it.
- See `THIRD_PARTY.md` for bundled third-party content.
