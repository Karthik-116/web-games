# ANIME WHO — Technical & Game Design Specification (`SPEC.md`)

## 1. Project Overview
A real-time, mobile-first multiplayer anime "Guess Who?" web game for **2–8 players** on phones or desktop, powered by live character rosters from the **AniList GraphQL API** (no API key required). Built to deploy as a single Node.js Web Service on **Render**.

### Tech Stack
- **Backend:** Node.js + Express + Socket.IO (serves both API/WebSockets and built React frontend from `client/dist`).
- **Frontend:** React + Vite + Tailwind CSS + Framer Motion (3D card flips & showdown animations) + Lucide Icons.
- **State Storage:** In-memory `Map` of rooms (auto-cleaned after 2 hours of inactivity) + in-memory AniList API cache (30-min TTL to avoid rate limits).
- **Audio:** Procedural Web Audio API synthesizer (card snap, turn chime, showdown tension, elimination boom — with mute toggle).

---

## 2. Game Modes & Pacing

### Board Size
- **Locked to 24 unique characters** (`4×6` grid on mobile, `6×4` grid on desktop). All players in a room share the exact same 24-character board. Each player is secretly assigned 1 unique character from the board.

### Player Modes
1. **Classic Duel (2 Players — Auto-selected at 2 players):**
   - Standard 1v1 head-to-head. First to correctly guess the opponent's secret character wins.
2. **Party Battle Royale (3–8 Players):**
   - Free-for-all hunt. Any player can question or guess any living opponent.
   - **Per-Opponent Board Tabs:** Top strip shows avatar pills for every living opponent. Tapping an opponent switches to your private 24-card flip-board and Q&A log for that specific player.
   - **Correct Guess:** Target is eliminated (their secret character is revealed to the room), and the guesser earns a **bonus turn**.
   - **Wrong Guess:** Guesser receives a **1-turn lockout** (skips their next turn) so players cannot spam guesses.
   - **Winner:** Last player standing.
3. **Target Ring (3–8 Players — Assassin Style):**
   - Server arranges all players into a secret circular ring (`P1 → P2 → P3 → ... → P1`).
   - Each player only sees **who their current Target is** (not who is hunting them) and only needs 1 flip-board.
   - On your turn, you question or guess **your assigned Target only**.
   - **Correct Guess:** Your Target is eliminated, and you automatically inherit **their** Target (your flip-board resets cleanly for the new Target).
   - **Wrong Guess:** 1-turn lockout; your Target gets a subtle alert that someone failed a guess on them.
   - **Winner:** Last player standing (or final 1v1 duel winner).

### Pacing Modes (Host Toggle in Lobby)
1. **Text Q&A Mode:** Active player types a Yes/No question for a target opponent → Target taps `YES`, `NO`, or `UNSURE` → Answer broadcasts to the room and saves to that opponent's Q&A History Drawer → Active player taps `End Turn` after flipping cards.
2. **Voice / In-Room Mode:** Skips typing. Players talk out loud (in-person or Discord), flip cards freely on their phones, and only tap `Lock In Final Guess` or `End Turn`.

---

## 3. Live Anime Roster (AniList GraphQL API)
- **Endpoint:** `POST https://graphql.anilist.co` (Free, no auth required).
- **Character Quality Rules:**
  - Fetch characters sorted by `FAVOURITES_DESC`, prioritizing `MAIN` then `SUPPORTING` roles so only recognizable characters appear.
  - Deduplicate by `character.id`. Always ensure exactly **24 characters** with valid `image.large` URLs, `name.full`, and `animeTitle` (prefer `title.english || title.romaji`).
  - Include a resilient client-side image fallback (styled manga monogram) if a CDN image fails to load.
- **Lobby Roster Builder (Host chooses one):**
  1. **Curated Presets** (server queries AniList by curated popular anime titles/IDs and caches the result):
     - *Shonen Legends* (Naruto, One Piece, Bleach, Dragon Ball Z, Hunter x Hunter, Fullmetal Alchemist: Brotherhood)
     - *Modern Hits* (Jujutsu Kaisen, Attack on Titan, Demon Slayer, Chainsaw Man, My Hero Academia, Solo Leveling)
     - *Mind Games & Seinen* (Death Note, Code Geass, Classroom of the Elite, Monster, Vinland Saga, Steins;Gate)
     - *Top 100 All-Time* (Global top-favorited anime characters across AniList)
     - *Romance & Comedy* (Kaguya-sama, Spy x Family, Horimiya, Frieren, Oshi no Ko, Haikyuu!!)
  2. **Custom Show Picker:** Live debounced search bar in the lobby (`search` query against AniList) letting the host pick **2–6 specific anime** everyone has watched. Server pulls the top 24 characters evenly across the selected shows.

---

## 4. Turn State Machine & Server-Authoritative Architecture
Phases: `LOBBY` → `CHARACTER_REVEAL` → `ACTIVE_TURN` → `AWAITING_ANSWER` (Text mode only) → `SHOWDOWN` (4s dramatic reveal on Final Guess) → `GAME_OVER`.

### Security, Privacy & Mobile Reliability (CRITICAL)
1. **Strict State Filtering (`getFilteredStateForPlayer`):**
   - NEVER send other players' `secretCharacterId` to any client until that player is eliminated or the game ends.
   - In Target Ring mode, NEVER send the full ring order—only send each player their own `currentTargetId`.
2. **Server-Synced Card Flips & Bulletproof Reconnection:**
   - Generate a UUID `playerToken` on join and save `{ roomCode, playerToken, playerName }` in `localStorage`.
   - Sync each player's private flipped-card state (`flips: Record<opponentId, characterId[]>`) to the server via `sync_flips` so locking a phone or refreshing the browser restores **exact** card flips, turn state, and Q&A history.
   - Disconnected players show a yellow status dot; do not kick them mid-game.
3. **Render Cold-Start Splash Screen:**
   - Ping `/api/health` on load. If response takes > 1.5s, show a stylized `"Loading Anime Archives..."` animated screen so users never assume the app is broken.

---

## 5. Visual Design System ("Manga Editorial / Neo-Arcade")
*Do NOT use generic purple/blue gradients or default browser alerts.*
- **Color Tokens:**
  - Background: `#0D0F14` (Deep Ink) with subtle 4% opacity CSS halftone dot pattern
  - Surface / Cards: `#161922` with crisp `2px solid #2A303E` hard-edged borders
  - Active Turn / Gold Accent: `#F5B700` (Arcade Gold)
  - Final Guess / Elimination: `#FF3B30` (Vermilion Red)
  - Target / Info Accent: `#00D4FF` (Electric Cyan)
  - Text Primary: `#F8FAFC`, Text Muted: `#94A3B8`
- **Typography:** `Space Grotesk` (bold headers & badges), `Inter` (UI & Q&A), `JetBrains Mono` (room codes, timers, counters).
- **Mobile Viewport Lock:** `h-[100dvh] w-screen overflow-hidden flex flex-col`.
  - **Top HUD (12%):** Turn indicator, Opponent Tabs (Battle Royale) or Target Badge (Target Ring), remaining card counter (`14/24`), Mute & `?` How to Play icons.
  - **24-Card Portrait Grid (72%):** `grid-cols-4` on mobile (`grid-cols-6` on desktop).
    - **Tap:** 3D flip card down (dimmed + subtle diagonal red slash stamp).
    - **Long-Press (400ms):** Opens a quick zoomed **Inspect Modal** showing full HD portrait, character name, and anime title.
  - **Bottom Action Dock (16%):**
    - **"Hold to Peek" Mini-Card:** Press & hold to reveal your own secret character (in-room privacy).
    - **Context Actions:** `Ask Question` (Text mode) / `End Turn`, `Final Guess` (enters vermilion target-selection mode), `Undo Flip`, and `Q&A Log` drawer button.
- **Dramatic Polish:**
  - **Final Guess Showdown:** Full-screen 3.5s split-screen VS animation comparing the guessed character against the target's actual character (`ELIMINATED!` or `MISSED!`).
  - **Post-Game Screen:** Winner banner, all secret characters revealed, fun match awards (*Sharpest Detective*, *Fastest Snipe*, *Win Streak* counter), and a 1-tap **"New Board (Same Anime)"** rematch button.