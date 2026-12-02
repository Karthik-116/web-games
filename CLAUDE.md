# Shadow Council: project guide for Claude Code

Hidden-role social deduction game (same mechanics as Secret Hitler, original theme so no name/art issues). 5-10 players on phones, rooms via link, bots fill seats.

## Run / test
- `npm install && npm start` -> http://localhost:3000
- `npm test` runs `test/rules.js` (300 bot games + targeted rule tests). Run after ANY change to `sc.js`.
- Faster manual testing: `SC_VOTE_SHOW_MS=1500 SC_BOT_MIN_MS=250 SC_BOT_VAR_MS=250 npm start`

## Architecture
- `sc.js`: authoritative rules engine (Room class), no networking. `view(playerId)` builds a PRIVATE per-player state; never send roles, hands or peeks to the wrong player.
- `server.js`: static files + WebSocket `/ws` + rooms. Players get a reconnect token (stored in localStorage) so a phone that sleeps rejoins the same seat.
- `public/`: vanilla JS client (`app.js`), no build step.

## Theme mapping
Council (blue, good) vs Syndicate (red) with a hidden Kingpin. Mayor = president, Deputy = chancellor. Reform / Corrupt decrees. Aye / Nay votes. Gridlock = election tracker.

## Rules implemented
Roles per player count, Kingpin knows agents only at 5-6 players. Term limits (last mayor eligible when 5 or fewer alive). 6 Reform + 11 Corrupt deck with reshuffle. Powers by size (peek / investigate / special election / eliminate). Veto after 5 Corrupt. Three failed elections force the top decree and clear term limits. Wins: 5 Reform, Kingpin eliminated, 6 Corrupt, Kingpin elected Deputy after 3 Corrupt.

## Conventions
- Phone first: test at 390x844 in headless Chrome or Playwright MCP; use separate browser contexts per player (they share localStorage otherwise).
- Validate every client message on the server. Keep `ws` the only runtime dependency.
- Keep the original theme. Do not use the "Secret Hitler" name, art or rulebook text.

## Ideas backlog
Turn timers (optional), claims UI ("I got R R B"), animated board shuffle, spectator mode, custom role names per friend group.
