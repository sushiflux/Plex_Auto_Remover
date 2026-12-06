# Manual screenshots

These scripts create every screenshot of the two manuals and the two pictures for the README and the Unraid template.
They run against a throw-away demo instance with made-up data only: a fake Plex server (`fake-plex.js`) with public-domain and invented titles, invented users and a temporary config folder. Nothing comes from a real library.

Rerun them after every change to the web UI, then rebuild the PDFs with `node scripts/build-docs.mjs`.

```
node docs/handbuch/capture/capture.mjs <published-app-dir> [de|en|both]
```

- `<published-app-dir>`: output of `dotnet publish` with the built web UI in `wwwroot`.
- Needs Node 22 or newer, the .NET runtime and Docker. Playwright runs inside the official image `mcr.microsoft.com/playwright:v1.65.1-noble` and reaches the app through `host.docker.internal`. The app listens on `127.0.0.1` only (ports 5280 German, 5281 English; override with `CAPTURE_PORT_DE` / `CAPTURE_PORT_EN`).
- German screenshots use the German UI, English ones the English UI, light theme, 1440 x 900 at device scale 2.
- Which pictures are used is decided by the `![...](bilder/<name>.png)` lines in the manuals; only those are copied. `dashboard.png` and `candidates.png` of the English run also go to `docs/screenshots/`.

Files: `capture.mjs` (orchestration), `1-setup.mjs` (first-time setup, Plex connection, scan), `2-shots.mjs` (the pictures, in parts A, B, C), `patch-db.mjs` (sets Home/Shared kinds and the PIN prompt in the demo database, because a fake server cannot answer plex.tv), `lib.mjs` (helpers and the texts of the buttons in both languages).
