# HALO Movies

HALO Movies is a built-in cinematic discovery screen. Open it from the sidebar, or enter `halo//movies` in the address bar.

- Search public-domain movie collections through Internet Archive.
- Open the supported streaming destinations from the provider shelf.
- Paste a URL for a streaming page you are authorized to use in the player field.
- Movie/provider/player navigation uses HALO's existing `navigate()` method and Scramjet frame, just like ordinary browser tabs.

The proxy engine rewrites supported page navigation and subresource requests. Some third-party sites use DRM, cross-origin restrictions, native applications, or independent pop-up flows that may not work inside a proxied frame. This integration does not promise that every external player will be compatible or that every request made by every site can be proxied.

The provided `movies-tv.html` included several unverified third-party embed hosts. Those embed endpoints were not carried over. Use official/authorized services and comply with their access rules.


## Proxied movie metadata and posters

Movie search uses the same-origin `/api/movies/search` Worker endpoint. The Worker calls TMDB using the server-side `TMDB_READ_ACCESS_TOKEN` secret using TMDB's Bearer authorization; the token is never sent to the browser. A v3 key can alternatively be supplied as `TMDB_API_KEY`. Poster files are fetched by `/api/movies/poster` from TMDB's image host and cached at the Worker edge.

Configure the secret before deploying:

```bash
npx wrangler secret put TMDB_READ_ACCESS_TOKEN
```

Paste the TMDB v4 Read Access Token (the long JWT-style token) when prompted. Never put it in `public/`, HTML, JavaScript, `wrangler.jsonc`, or GitHub. Without this secret, the rest of HALO remains usable but poster search reports that setup is required. For a v3 API key instead, use `npx wrangler secret put TMDB_API_KEY`.

Movie/provider/player navigation continues through `navigate()` and the Scramjet frame. This covers supported page and subresource requests; it cannot guarantee DRM playback, protected streams, pop-up-based players, or every site-specific media transport.
