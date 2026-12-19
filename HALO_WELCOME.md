# HALO Welcome: completion report
Added: `public/os/halo-welcome.js` (one script tag in `public/os/index.html`).
- Done: first-run setup, guest mode, local PIN (PBKDF2, retry delay, change, reset), name and accent color, guided tour with replay, Ctrl/Cmd+K app search.
- Not built: passkeys, HALO Account, service connections, cloud sync, App Store, Files 2.0, Command Center, notifications, diagnostics, and Parts 4, 9, 10, 13, 14 (existing behavior unchanged).
- Checked: JavaScript syntax only. Not tested in a browser.
Run: `npm install`, then `npm run dev`. Deploy: `npm run deploy`. Open `/os`.
To see setup again, remove the `halo-welcome` key from the browser's local storage.
