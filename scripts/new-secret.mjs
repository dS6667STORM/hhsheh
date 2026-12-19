// Prints a fresh random secret and the commands to install it. Nothing is stored or sent anywhere.
//   npm run new-secret
import { randomBytes } from "node:crypto";
const s = () => randomBytes(32).toString("base64url");
const wisp = s(), owner = s();
console.log(`WISP_SHARED_SECRET = ${wisp}\nCHAT_OWNER_KEY     = ${owner}\n`);
console.log("1. Worker:      npx wrangler secret put WISP_SHARED_SECRET   (paste the value)");
console.log("                npx wrangler secret put CHAT_OWNER_KEY");
console.log("2. Wisp server: set the same WISP_SHARED_SECRET in Deploy/ (.env or compose) and restart it.");
console.log("3. Do both within a few minutes: until they match, requests to your own Wisp server are refused");
console.log("   (the Worker falls back to its built-in Wisp meanwhile).");
console.log("Other keys (TMDB_READ_ACCESS_TOKEN, GIPHY_API_KEY) are rotated on those sites, then re-put the same way.");
