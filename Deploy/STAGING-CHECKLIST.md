# Staging test and usage watch (do these on your phone)

## Fastest check: one tap
Open the site on your phone > Connection report > **Run self-test**. It runs the YouTube, Google, image and Wisp checks below in about 30 seconds and copies a report. Send me that report if anything says FAIL. The manual table is for what it can't see (touch, video playback, games).

## One pass on a staging deploy (about 15 minutes)
Deploy with `npm run deploy`, open the workers.dev address on iPhone Safari and on Android Chrome. For each row note pass / fail and open **Connection report > Copy diagnostics** right after a failure.

| Try | Passes when | If it fails, look at |
|---|---|---|
| google.com, search something | results page loads, logo shows | Recent requests: is the logo on "Image path" or "Local cache"? |
| youtube.com, play a video | page loads, video plays, no endless spinner | Last error; Routes used (Fallback count rising = Wisp can't reach it) |
| A site with many logos (a news front page) | most images load | Image path vs Wisp split; any "error" rows |
| A browser game from Games | loads and responds to touch | Active requests stuck above 0 |
| Switch app for 1 minute, come back | page still works, or says it switched servers | Last error; reload once |
| Settings > Proxy & network > switch engine, repeat google.com | still loads | Report > Switch engine |

Paste the diagnostics JSON and the row that failed and the cause is usually visible in "Recent requests".

## Watching the 100,000/day Worker limit (a few days)
Cloudflare dashboard > Workers & Pages > halo-browser > Metrics > Requests.
- Under about 60,000/day: fine.
- 60,000 to 100,000: lower `imageBudget` in `public/js/hybrid-transport.js` (default 1000 per tab) or set `localStorage halo:imagesFirst` to "0" in Settings.
- Hitting the cap: images-first off, then consider the paid plan.
Each page load is many requests (page, scripts, images), so a few hundred daily users can reach the limit.

## Second Wisp server (only if you get one later)
Add its `wss://.../wisp/` URL to `public/wisp-servers.json`; the picker fails over to it automatically.
