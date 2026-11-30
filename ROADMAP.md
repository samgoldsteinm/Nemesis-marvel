# Roadmap: features 5–9

Done so far (fun list 1–4): perfect-guard counters, a second finisher per fighter, party modifiers, arena
breakthroughs. The rest is built **one step at a time**. Each step ends with `npx tsc --noEmit`, the full
`node tests/checks.cjs` (new checks included), screenshots of what changed, a HANDOVER change-log row, then a
commit and push. A step ships only when everything passes.

Order: 5 → 6 → 7 → 8 → 9. Each step reuses the one before it: challenges feed the rewards that survival and the
ladder use; tag/FFA is the largest change to the core, so it comes after the smaller wins; ranked needs the
online pieces settled.

---

## 5. Fighter challenges (training room) — DONE ("Fighter trials", see HANDOVER)

**Goal:** about 10 trials per fighter that teach their kit and reward skill.

- **Data** (`src/challenges.ts`): per fighter, a list of `{ id, title, hint, setup(match), goal(match, events) }`.
  Goals are checked from match events (hits, combo count, counters, finishers, breakthroughs, damage, time).
  Shared trials: *land a 3-hit chain*, *perfect-guard a punch*, *alternative finisher*, *breakthrough*,
  *win a round without blocking*. Fighter trials: *Basalt: Avalanche Charge through a wall*,
  *Tether: snare → swing kick*, and similar for each fighter.
- **UI:** a Challenges tab in the training room menu; a card list per fighter (tap for details, like the
  Fighters page); progress ticks; a "Try" button that loads the setup.
- **Rewards:** colour palettes (alts) and profile titles via the existing unlocks module. Completing all 10
  unlocks the fighter's alternative finisher title card colour.
- **Tests:** each trial's goal fires on a scripted run (forced inputs), and progress saves and restores.
- **Size:** medium (about 1–2 sessions). **Risk:** low; it's training-mode only.

## 6. Survival mode — DONE (see HANDOVER)

**Goal:** endless waves of CPU opponents, with a high score.

- **Flow:** pick a fighter → wave 1 (easy CPU) → each win: +20 % health back, next CPU one step harder
  (personality and difficulty ramp; every 5th wave a "boss" with arcade boss resistances) → loss shows
  waves cleared, damage dealt and best.
- **Build:** reuse the arcade ladder code (`arcade.ts`) with a generated, endless rung list; between waves, keep
  the player's health and stamina and reset the opponent. Arenas rotate, and breakthroughs carry on into the
  next zone.
- **Scores:** local best per fighter (localStorage); optional online leaderboard later (see 9).
- **Tests:** wave advance, carry-over health, boss rung, determinism of a seeded run.
- **Size:** small–medium (about 1 session). **Risk:** low.

## 7. 2v2 tag team and 4-player free-for-all (local first) — free-for-all DONE, 2v2 tag DONE, pads 2–4 in free-for-all DONE; online free-for-all still to do

**Goal:** more players on one screen.

- **Core change:** the match assumes exactly two fighters (`fighters[0/1]`, `opp`, HUD, camera framing, combo,
  results, netplay snapshots). Step 1 is a refactor to N fighters with an explicit `target` per fighter
  (nearest opponent, or the last one that hit you), with no behaviour change, checked by the full suite.
- **Tag 2v2:** one fighter per side on the floor; tap a tag button to swap in the partner (with a short
  invulnerable entrance attack); the partner recovers some stamina off-screen; a side loses when both are out.
- **Free-for-all (up to 4 pads):** last one standing, lives per player; the camera frames everyone (the anchored
  camera already supports multiple bodies); HUD gets four compact panels.
- **CPU:** the AI picks targets (the weakest, or whoever is attacking it).
- **Online:** later. Lockstep works with more players, but lobby/matchmaking need work (ties into 9).
- **Tests:** existing two-player checks unchanged after the refactor; new 4-fighter determinism, framing with
  4 bodies, tag swap, and FFA last-one-standing.
- **Size:** large (about 3–4 sessions). **Risk:** high: it touches most systems, so the refactor lands alone
  first.

## 8. Story ladder — DONE (see HANDOVER)

**Goal:** a short story per fighter told between arcade fights.

- **Content:** an original story beat before each arcade rung (rival lines using the existing voice/intro
  system: 2–3 lines each, voiced with the same TTS pipeline as the intro lines), a mid-boss scene, and an
  ending card per fighter.
- **Build:** a `story` table (per fighter: rung → lines, speaker, pose); the versus card (`vscard`) gets a
  dialogue strip; skippable with any button. Endings are an illustrated card (rendered portrait pose plus text).
- **Tests:** every line resolves to a voice clip, skipping works with pad/keys/touch, and the ladder still
  completes.
- **Size:** medium; most of the effort is writing and voicing. **Risk:** low.

## 9. Ranked online — DONE (needs a Redis store connected in Vercel to go live; see HANDOVER)

**Goal:** a reason to keep playing online.

- **Rating:** Elo-style rating per player (starting 1000, K = 32), shown on the profile; Quick Match pairs by
  rating band (widening the band over time while waiting).
- **Seasons:** a 6–8 week season with tiers (Bronze → Diamond), placement matches, and an end-of-season reward
  (title + palette).
- **Server:** ratings need a trusted record. Add a small results endpoint where both clients report the match
  result and a checksum of the final state; mismatches are discarded. This needs a backend (the current
  online play is peer-to-peer). Plan for a Vercel serverless function plus a small database (e.g. Vercel KV /
  Postgres). This needs your go-ahead, as it adds a hosted service.
- **Anti-abuse:** count only matches that ran to the end in both clients' checksums; rate-limit; no ranked games
  with modifiers.
- **Tests:** rating maths, band widening, report/verify path (mocked server), and that the UI hides ranked
  when offline.
- **Size:** large (about 2–3 sessions, plus the service set-up). **Risk:** medium; it adds a backend.

---

### Per-step checklist

1. Write the step's design note in HANDOVER (what changes, where).
2. Build behind a flag if it touches the core (7), so the old path keeps working until the switch.
3. Add checks for the new behaviour; keep existing ones green (`ONLY=<text>` while iterating).
4. Screenshots on desktop and on a phone size (844×390) of every new screen.
5. Full suite, change-log row, commit, `git fetch` + rebase, push (deploys).
