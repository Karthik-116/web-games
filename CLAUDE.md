# Neon Turf: project guide for Claude Code

Mobile-first multiplayer territory game (paper.io style, original name/theme). Players share a link, bots fill empty seats.

## Run / test
- `npm install && npm start` -> http://localhost:3000 (PORT env overrides)
- `npm test` runs `test/sim.js` (rules + bot-round simulation). Run it after ANY change to `game.js`.
- Short rounds for manual testing: `NT_ROUND_MS=25000 NT_RESULTS_MS=8000 npm start`

## Architecture (keep it this simple)
- `game.js`: authoritative game logic (Room class). No networking. Grid 60x60, one cell per 120 ms tick.
- `server.js`: static file server + WebSocket (`/ws`) + room registry. One Node process serves the page and the sockets, so deploy is a single Render web service.
- `public/`: vanilla Canvas 2D client (`game.js`, `style.css`, `index.html`). No build step, no framework.
- Protocol: client sends `join`, `dir`, `respawn`, `ping`. Server sends `welcome`, `s` (snapshot), `round`, `results`, `roster`, `pong`.
- Server decides everything; client only renders and interpolates (see `posOf`).

## Rules of the game
- Leave your turf -> you drop a trail. Re-enter your turf -> loop closes, enclosed area is claimed (flood fill).
- Head enters someone's trail -> that player is eliminated. Own trail, walls and head-on crashes eliminate you.
- 3-minute rounds, most turf wins, 10 s results screen, then a fresh map.

## Conventions
- Phones first: test at 390x844 (use headless Chrome / Playwright MCP, 2 tabs as 2 players). Check touch swipe, safe areas, no scroll/zoom.
- Never trust the client; validate every message on the server (rate limit is in `server.js`).
- Do not add heavy dependencies. Keep `ws` as the only runtime dependency unless there is a strong reason.
- Visual polish matters: every capture, kill and death needs feedback (particles, sound, vibration, text).
- Do not use the "Paper.io" name or Voodoo assets. Name is Neon Turf.

## Deploy
- Render web service from this repo (`render.yaml`: `npm install` / `npm start`, health check `/health`).
- Free tier sleeps when idle (first load ~30 s). Use a paid instance for game night.

## Ideas backlog
- Background music + more sfx, skins/trails, power-ups (speed, shield), reconnect keeping your slot, public quick-play lobby, PWA install icon set.
- Secret Hitler is a SEPARATE project (own repo). Reuse this room-code + WebSocket + Render setup. Its rules are CC BY-NC-SA, so keep it non-commercial or re-theme it.
