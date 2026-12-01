# BREAKLINE

An original 3D rooftop brawler for the browser (Three.js + TypeScript + Vite). Fighters knock each other through
fences, walls and floors; the characters, arenas, story, voices and names are all original.

Live builds deploy from the `claude/game-from-video-q75dfr` branch to Vercel on every push.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173  (?perf or F3: frame-time overlay)
npm run build      # type-check + production build in dist/
```

## Tests

With the dev server running on :5173 (Playwright's Chromium is used):

```bash
npx tsc --noEmit
node tests/checks.cjs            # the main gameplay suite; must pass before pushing
node tests/quickmatch-e2e.cjs --gpu   # online matchmaking + lockstep (two tabs over a local relay)
node tests/ranked-e2e.cjs        # online ranks
node tests/party-e2e.cjs         # party rooms (free-for-all / 2v2 Tag online)
node tests/coop-e2e.cjs --gpu    # Survival co-op online
```

Other end-to-end tests live in `tests/`; balance and asset tools in `tools/`.

## Modes

- **Arcade:** a 7-fight ladder with a story for each fighter, ending against Basalt Prime. Clears unlock colours.
- **Survival:** waves of monsters (Husks, then Spitters from wave 3 and Brutes from wave 5) come out of the cracks;
  health refills each wave, pickups (Health, Overcharge, One-Hit, Haste) appear on the floor; one K.O. ends the run.
  Online, up to 4 players can team up against the waves (Play Online → Host Survival co-op).
- **Versus:** one on one against the CPU, or Player 2 when a second controller is connected.
- **Free-for-all** (4 fighters) and **2v2 Tag** (Guard + Jump tags your partner in).
- **Play Online:** Quick Match, friend rooms with a code, and party rooms for up to 4 (free-for-all, 2v2 Tag or Survival co-op). Every online 1v1 is rated:
  seasonal and lifetime rank, tiers and a leaderboard. Connections are peer-to-peer (WebRTC) with lockstep input.
- **Training**, a **tutorial**, **fighter trials**, **rewards & stats**, and **replays** of offline fights.

## Fighters (16)

Basalt, Tether, Aerin Volt, Shunt, Vanta, Magna, Ember, Rift, Rime, Hackle, Wren, Decibel, Quanta, Coil, Winch and
Lumen. Each has a chain combo, a power move, a running dash power, a charged power, a mobility attack, a power
grapple, a passive trait, a CPU personality and two finishers. Move lists are in game under *How to Play → Fighters*; the newer eight's designs are in `CHARACTERS.md`.

## Controls

| Action | Controller (Xbox layout) | Keyboard P1 | Touch |
|---|---|---|---|
| Move | Left stick / D-pad | WASD | Left stick |
| Glide (Wren, in the air) | hold A | hold K | hold JUMP |
| Attack | X | J | ATTACK |
| Jump | A | K | JUMP |
| Grab / throw | Y | L | GRAB |
| Guard (+ direction: evade; tap just before a hit: counter) | B / LT | I | GUARD |
| Mobility (sprint, swing, flight or teleport) | LB | U | DASH |
| Power modifier (RT+X power, hold for charged, tap for Rage) | RT / RB | O | POWER |
| Finisher (opponent in Danger) | RT+Y | O+L | FINISH |
| Second finisher (right after a finisher starts) | D-pad down | S | ▼ |
| Pause | Start | Esc | ‖ |

Pausing and resuming gives a 3-second countdown. After a laggy online match, Settings → Online → Copy network log
copies the connection log to send in.

Player 2 on a keyboard uses the arrows and `. / , ;` (keys can be remapped in Settings). GameCube-style pads are
supported (Settings → controller layout). Menus follow the stick in any direction; A confirms, B goes back.

## Arenas

Clarion Rooftop, Route 9 Overpass and Skyline Site (breakable edges: ring-outs), and the walled Market Square,
The Archive, Foundry Roof and Core Lab (K.O. and finishers only, with arena hazards). A hard launch into an edge can
smash the loser through into the next zone (a breakthrough).

## Project docs

- `HANDOVER.md`: architecture, workflow, the change log and the problems already solved. Read it before changing code.
- `CHARACTERS.md`: fighter designs.
- `public/models/README.md`: third-party models, animations and voices, with their licences.
