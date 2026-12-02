# Neon Turf

Fast multiplayer territory game for phones and browsers. Share a link, play with friends, bots fill empty seats.

- Run locally: `npm install && npm start` then open http://localhost:3000
- Rules/netcode live in `game.js` (authoritative server), client in `public/`
- Tests: `npm test`
- Deploy: Render web service (`render.yaml`), one URL serves the page and the WebSocket
