# CROOKED COPS — Technical & Game Design Specification (`SPEC.md`)

## 1. Project Overview
A real-time, mobile-first multiplayer web game inspired by *Crooked Cops* (*The Devil's Plan* Season 2). Designed for **5–14 players** playing on phones (in-person or over voice chat), with two game modes: **Auto-Dealer (No Moderator)** and **Moderator Mode**.

### Tech Stack (Optimized for Render Deployment)
- **Backend:** Node.js + Express + Socket.IO (single service serving both API/WebSockets and static frontend build to avoid CORS issues and fit Render's free/starter web service).
- **Frontend:** React + Vite + Tailwind CSS + Framer Motion (for smooth token/card animations) + Lucide Icons.
- **State Storage:** In-memory `Map` of active rooms with automatic cleanup after 2 hours of inactivity.
- **Audio:** Procedural Web Audio API synthesizer (no external MP3 assets required; includes mute toggle).

---

## 2. Game Modes
1. **Auto-Dealer Mode (No Moderator):**
   - The server acts as the neutral dealer.
   - Automatically tracks Thief positions, hidden Piece locations, private Crooked Cop pings, and Investigate/Arrest checks.
   - Every joined player participates in the game.
2. **Moderator Mode (Dealer):**
   - The host (or designated player) joins as **Dealer (Spectator/God-View)**.
   - Dealer sees: All player roles, live Thief positions, all Piece locations, and movement history.
   - Dealer controls: Pause/Resume turn timer, Force-Advance Phase, Broadcast Announcement banner to all phones, and Undo Last Phase (if a player misclicked).

---

## 3. Player Scaling & Role Distribution (5–14 Players)
*Note: In Moderator Mode, the Moderator does not count toward the active player count below.*

| Active Players | Thieves | Crooked Cops | Honest Cops | Total Rounds | Pieces on Map | Pieces to Win (Thief) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **5** | 1 | 1 | 3 | 10 | 8 | 5 |
| **6** | 1 | 1 | 4 | 10 | 8 | 5 |
| **7** | 1 | 1 | 5 | 10 | 9 | 5 |
| **8** | 1 | 2 | 5 | 10 | 10 | 6 |
| **9** | 1 | 2 | 6 | 10 | 10 | 6 |
| **10** | 1 | 2 | 7 | 10 | 10 | 6 |
| **11** | 2 | 2 | 7 | 12 | 12 | 8 (combined) |
| **12** | 2 | 2 | 8 | 12 | 12 | 8 (combined) |
| **13** | 2 | 2 | 9 | 12 | 12 | 8 (combined) |
| **14** | 2 | 2 | 10 | 12 | 12 | 8 (combined) |

*Host may override Total Rounds (8–15) and Turn Timer (30s–120s) in the lobby.*

---

## 4. Core Rules & Win Conditions

### Setup
- **Map:** 32 interconnected nodes across 4 color-coded districts (North, East, South, West).
- **Pieces:** Server randomly spawns the required number of Pieces on valid nodes (excluding Cop starting nodes). Only Thieves (and Moderator) can see Piece locations.
- **Starting Positions:**
  - Cops (Honest + Crooked) are placed on designated Precinct nodes (`N1`, `N4`, `N29`, `N32`). Multiple cops may share a node.
  - Thieves secretly pick any non-Precinct node during Round 0 (`THIEF_SPAWN`).

### Turn State Machine (Strict Server-Controlled Phases)
1. `LOBBY` — Room created with 4-letter code (e.g., `K9QX`). Host selects mode & settings.
2. `ROLE_REVEAL` (15s or all players tap "Ready") — Each player sees a **"Press & Hold to Reveal"** card.
   - *Honest Cops* see only their own role.
   - *Crooked Cops* see their role + fellow Crooked Cops (if 2).
   - *Thieves* see their role + fellow Thief (if 2) + Piece locations.
3. `THIEF_SPAWN` (Round 0 only, 30s) — Thieves secretly select starting node(s).
4. `THIEF_MOVE` (30s) — Each Thief moves **1 step** along an edge to an adjacent node (cannot stay still; cannot move onto a node currently occupied by a Cop).
   - If a Thief lands on a Piece, they automatically collect it (silently).
   - *2-Thief Rule:* Thieves cannot occupy the same node.
5. `CROOKED_PING` (Auto, 5s) — Server privately pushes the Thief's current node ID(s) to all Crooked Cops' screens with a subtle radar pulse. Honest Cops see a generic "Updating Intel..." state so timing doesn't leak roles.
6. `COPS_DISCUSS_AND_MOVE` (60s–90s) — All Cops simultaneously select **1 adjacent node** to move to (or stay on current node) AND choose **1 Action**:
   - **Investigate:** Checks if a Thief is on the Cop's node OR any directly adjacent node (1-hop radius). Result is returned **privately** to that Cop: `"CLUE FOUND (Thief within 1 hop)"` or `"NO CLUE"`.
   - **Arrest:** Targets the Cop's current node. If a Thief is on that exact node, the Thief is **CAPTURED** (broadcasted to everyone). If empty, `"ARREST FAILED"` is broadcasted (each Cop has a **1-round cooldown** on Arrest after a failed attempt to prevent spam).
   - *Crooked Cop Twist:* Crooked Cops perform the exact same UI actions so they blend in, and can intentionally lie in voice/in-person chat about their Investigate results or block Honest Cops.
7. `ROUND_SUMMARY` (10s or "Continue") — Publicly displays:
   - Round number completed.
   - Total Pieces remaining (not locations).
   - Any Arrest attempts/captures.
   - *Thief Reveal Pulse (Every 3rd Round: R3, R6, R9):* The **District** (not exact node) of the Thief is publicly revealed to keep tension high.
8. `GAME_OVER` — Full post-game reveal: all roles, Thief's complete path animated on the map, and "Play Again" button.

### Win Conditions
- **Honest Cops Win:** All Thieves are captured before the final round ends.
- **Thieves + Crooked Cops Win:** Thieves collect the target number of Pieces OR at least one Thief survives until the end of the final round.

---

## 5. Hand-Balanced 32-Node Map Graph (Mobile Portrait SVG)
**SVG ViewBox:** `0 0 1000 1400` (fits phone screens cleanly with pinch-to-zoom/pan).
**Districts:**
- `NORTH` (Slate Blue `#3B82F6`): N1–N8
- `WEST` (Amber `#F59E0B`): N9–N16
- `EAST` (Emerald `#10B981`): N17–N24
- `SOUTH` (Rose `#F43F5E`): N25–N32

**Precinct Nodes (Cop Spawns):** `N1`, `N4`, `N29`, `N32`.

```json
{
  "nodes": [
    { "id": "N1",  "x": 200, "y": 140, "district": "NORTH", "precinct": true },
    { "id": "N2",  "x": 400, "y": 110, "district": "NORTH" },
    { "id": "N3",  "x": 600, "y": 110, "district": "NORTH" },
    { "id": "N4",  "x": 800, "y": 140, "district": "NORTH", "precinct": true },
    { "id": "N5",  "x": 160, "y": 300, "district": "NORTH" },
    { "id": "N6",  "x": 380, "y": 280, "district": "NORTH" },
    { "id": "N7",  "x": 620, "y": 280, "district": "NORTH" },
    { "id": "N8",  "x": 840, "y": 300, "district": "NORTH" },

    { "id": "N9",  "x": 120, "y": 480, "district": "WEST" },
    { "id": "N10", "x": 320, "y": 460, "district": "WEST" },
    { "id": "N11", "x": 140, "y": 660, "district": "WEST" },
    { "id": "N12", "x": 340, "y": 640, "district": "WEST" },
    { "id": "N13", "x": 120, "y": 840, "district": "WEST" },
    { "id": "N14", "x": 320, "y": 820, "district": "WEST" },
    { "id": "N15", "x": 200, "y": 1000, "district": "WEST" },
    { "id": "N16", "x": 400, "y": 960, "district": "WEST" },

    { "id": "N17", "x": 680, "y": 460, "district": "EAST" },
    { "id": "N18", "x": 880, "y": 480, "district": "EAST" },
    { "id": "N19", "x": 660, "y": 640, "district": "EAST" },
    { "id": "N20", "x": 860, "y": 660, "district": "EAST" },
    { "id": "N21", "x": 680, "y": 820, "district": "EAST" },
    { "id": "N22", "x": 880, "y": 840, "district": "EAST" },
    { "id": "N23", "x": 600, "y": 960, "district": "EAST" },
    { "id": "N24", "x": 800, "y": 1000, "district": "EAST" },

    { "id": "N25", "x": 500, "y": 540, "district": "SOUTH" },
    { "id": "N26", "x": 500, "y": 740, "district": "SOUTH" },
    { "id": "N27", "x": 300, "y": 1140, "district": "SOUTH" },
    { "id": "N28", "x": 500, "y": 1120, "district": "SOUTH" },
    { "id": "N29", "x": 200, "y": 1280, "district": "SOUTH", "precinct": true },
    { "id": "N30", "x": 420, "y": 1290, "district": "SOUTH" },
    { "id": "N31", "x": 580, "y": 1290, "district": "SOUTH" },
    { "id": "N32", "x": 800, "y": 1280, "district": "SOUTH", "precinct": true }
  ],
  "edges": [
    ["N1","N2"],["N1","N5"],["N2","N3"],["N2","N6"],["N3","N4"],["N3","N7"],["N4","N8"],
    ["N5","N6"],["N5","N9"],["N6","N7"],["N6","N10"],["N7","N8"],["N7","N17"],["N8","N18"],
    ["N9","N10"],["N9","N11"],["N10","N12"],["N10","N25"],["N11","N12"],["N11","N13"],
    ["N12","N14"],["N12","N25"],["N12","N26"],["N13","N14"],["N13","N15"],["N14","N16"],["N14","N26"],
    ["N17","N18"],["N17","N19"],["N17","N25"],["N18","N20"],["N19","N20"],["N19","N21"],
    ["N19","N25"],["N19","N26"],["N20","N22"],["N21","N22"],["N21","N23"],["N21","N26"],["N22","N24"],
    ["N25","N26"],["N15","N16"],["N15","N27"],["N16","N23"],["N16","N28"],["N23","N24"],["N23","N28"],
    ["N24","N32"],["N27","N28"],["N27","N29"],["N27","N30"],["N28","N30"],["N28","N31"],
    ["N29","N30"],["N30","N31"],["N31","N32"]
  ]
}
```

---

## 6. Security, Privacy & Mobile Reliability (CRITICAL)
1. **Server-Authoritative State Filtering:**
   - NEVER emit the full room state to clients.
   - Build a `getFilteredStateForPlayer(room, playerId)` function on the server:
     - Honest Cops NEVER receive `thiefPositions`, `pieces`, or other players' `role`.
     - Crooked Cops receive `thiefPositions` (latest ping) and fellow Crooked Cops, but NOT `pieces`.
     - Thieves receive `thiefPositions`, `pieces`, and fellow Thieves.
     - Moderator receives full unfiltered state.
2. **Bulletproof Mobile Reconnection:**
   - On join, generate a UUID `playerToken` and store `{ roomCode, playerToken, playerName }` in `localStorage`.
   - On Socket.IO reconnect or page reload, emit `rejoin_room` with `{ roomCode, playerToken }`. Server immediately rebinds the new `socket.id` to the player and pushes their current filtered state.
   - Disconnected players show a subtle yellow dot in the lobby/HUD; do NOT kick them mid-game.
3. **Render Cold-Start Splash Screen:**
   - On app load, ping `/api/health`. If response takes > 1.5s, show a stylized `"Waking up HQ servers..."` animated radar screen so users never think the app is broken.

---

## 7. Visual Design System ("Tactical Noir")
*Do NOT use generic purple/blue gradients or default browser alerts.*
- **Color Tokens:**
  - Background: `#0B0E14` (Deep Obsidian)
  - Surface / Cards: `#131822` with `1px solid #232B3A` borders
  - Primary Accent (Pieces / Highlights): `#E5B85B` (Brushed Gold)
  - Danger / Arrest / Thief Alert: `#E5484D` (Crimson)
  - Honest Cop / Safe: `#38BDF8` (Tactical Cyan)
  - Text Primary: `#F1F5F9`, Text Muted: `#94A3B8`
- **Typography:** `Inter` for UI + `JetBrains Mono` (monospace) for node IDs, timers, and room codes.
- **Mobile Viewport Lock:** Root container uses `h-[100dvh] w-screen overflow-hidden flex flex-col`.
  - **Top Bar (10%):** Round pill, Phase label, Countdown Timer, Mute & "How to Play" (`?`) icon.
  - **Interactive Map Canvas (68%):** Pinch-to-zoom & drag-to-pan SVG. Valid move targets pulse with a subtle ring. Tapping a node selects it.
  - **Bottom Action Dock (22%):** Context-aware primary buttons (`Confirm Move`, `Investigate`, `Arrest`) + Private Intel Drawer toggle.
- **In-Room Privacy UX:**
  - Role Reveal uses a **Press & Hold** mechanic so nearby friends can't peek.
  - Private Intel (Clue results, Crooked Cop pings) sits behind a tap-to-peek drawer that auto-hides after 5 seconds.
- **Onboarding:** A clean 3-slide visual "How to Play" modal accessible from the lobby and top bar.
