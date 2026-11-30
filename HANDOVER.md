# BREAKLINE — Handover

Read this before changing anything. It records what the game is, how it's built, what changed and when, and
every mistake we've already made and fixed, so they aren't repeated. **Add to it whenever you change
something or fix a problem** (newest entries at the bottom of each list).

Live site: https://rooftop-nemesis-crust-rush.vercel.app (Vercel project `rooftop-nemesis`, team `crust-rush`).
Branch: `claude/game-from-video-q75dfr` — every push to it deploys to production.

---

## 1. What the game is

An **original** 3D arena brawler inspired by the *mechanics* of a GameCube-era superhero fighting game (the user
supplied a design doc and gameplay video). It must **not** recreate that game: no Marvel names, characters,
arenas, art or music. All fighters, names, arenas and designs are our own.

Core mechanics: lift classes (light/medium/heavy props, cars), breakable fences/barriers with ring-outs,
layered vitality (recoverable stamina in front of lasting health), energy pips, Rage, Danger state + finishers,
per-fighter recovery families (ground / swing / flight / teleport), power grapples, charged powers.

Controls (Xbox layout since 11-27): X attack, A jump, Y grab/throw, B or LT guard (+dir = evade), LB mobility,
RT/RB power modifier. Internally the actions are still named attack/jump/grab/guard/mobility/power. Gamepad (standard mapping), two keyboard layouts, and touch.

## 2. Tech and layout

- Three.js r170 + TypeScript + Vite. Fixed 60 Hz simulation (`simTick`), rendering decoupled.
- Post: RenderPass → AfterimagePass (motion blur) → UnrealBloomPass → OutputPass → custom grade ShaderPass.
  Graphics levels (`applyGfx`): 0 full · 1 no bloom · 2 no motion blur · 3 half particles · 4 no shadows · 5+ lower render scale (never below native pixels). Setting Graphics: Auto (adapts in fights, remembered per device in `bl.gfxLevel`) / Quality / Performance (`bl.gfx`).

| File | Purpose |
|---|---|
| `src/main.ts` | Renderer, palettes per arena, menus (title/select/results/pause/how-to), match start, main loop, landscape fit, test hooks on `window.__game` |
| `src/match.ts` | Match state, end conditions, **lives/rounds**, projectiles (`spawnProjectile`), mines, thrown props, explosions |
| `src/fighter.ts` | Fighter state machine, moves, specials, grapples, finishers, traits, hit resolution, status FX, clip selection (`clipFor`, `STYLE`, `MOVE_CLIP`, `CLIP_IMPACT`) |
| `src/characters.ts` | Fighter definitions (stats, move data, sheets). `ROSTER` |
| `src/looks.ts` | Fighter visual designs (body paint regions, faces/masks, attachments) |
| `src/skinned.ts` | Loads mannequin + animation glbs, `SkinnedBody` (clip playback, procedural blend, attachments, body paint shader) |
| `src/traits.ts` | Passive trait names/descriptions (logic lives in fighter.ts) |
| `src/fx.ts` | Particle FX (debris, sparks, wisps, billows, rings, flashes, light pool); owns `fx.vfx` |
| `src/vfx.ts` | Shader VFX ported from Binbun packs: hit, bigImpact, groundImpact, explosion, zap, electricBall, cast, muzzle, beam, projectile, status (stun/snare/burn/rage/charge), shatter. 2 draw calls total |
| `src/intro.ts` | Cinematic fight intro (per-fighter lines, speech, power-ups) |
| `src/padcursor.ts` | Controller ring cursor (2D menus) + list-menu D-pad navigation |
| `src/profile.ts` | Player name (stored per device) |
| `src/quickmatch.ts` | Quick Match: random opponent over the relay queue (`NET_NS + 'q'`), lower id hosts and offers its room code, re-sent until acknowledged; then an ordinary room/lobby. `__game.qm()` exposes it (`log` for debugging) |
| `src/finishers.ts` | Finishers: per-fighter choreography (`runFinisher`, deterministic sim positions + cosmetic VFX/beams), poses (`finisherPose`), clips per phase (`FINISHER_CLIPS`), victim lying across the arms (`heldTilt`), impact ticks, camera shot lists (`FINISHER_SHOTS`) and `FinisherCine` (letterbox, title card, shot cuts; presentation only) |
| `src/pairs.ts` | GENERATED (tools/finisher-anims.cjs): per paired clip its length, both fighters' ground paths, the victim's pelvis height and the recorded contacts (tick, point, speed, blow/floor) |
| `tools/ue-anim.cjs`, `tools/finisher-anims.cjs`, `tools/finpreview.html` | Read raw tracks + skeleton from UE4 editor .uasset files (no engine); convert the paired Counter & Finisher pack into `public/models/ual_finishers.glb` (PA_/PV_ F1–15, C1–15, retargeted onto UAL) + `src/pairs.ts`; dev contact sheet `/tools/finpreview.html?pair=F7` or `?clip=Death01` |
| `src/pacing.ts` | `Pacer`: fps cap pacing (draw-or-skip per display refresh) for the power-saving caps in main.ts |
| `src/breakthrough.ts` | Arena breakthroughs: which zone each arena crashes into (a loop through the city) and how the victim arrives (through the far wall / dropping in), the health rule, the sequence's ticks and each fighter's line |
| `src/trials.ts` | Fighter trials (training room): ten per fighter built from their kit, judged after every tick on the tutorial's room machinery; progress `bl.trials`; all ten → Master colours; the trials screen |
| `src/survival.ts` | Survival mode: wave generator (rotating roster, CPU level climbs, boss every 5th), carried health, boss resistance/Rage, best waves (`bl.survival`), the between-waves / game-over screens |
| `src/ffa.ts` | Free-for-all: lineup (you + 3 others), the four-panel HUD, the results (placings) |
| `src/movedesc.ts` | Move-list descriptions per fighter/input + `moveCost` (energy cost from the move data) |
| `src/a11y.ts` | Accessibility settings: Screen shake (`bl.shake`), Colour-blind HUD (`bl.cvd`, `body.cvd` CSS + `a11y.playerColor` for rings/markers) |
| `tools/balance.cjs`, `tools/balance-report.py` | Balance probe (stats, frame data, offence on a fixed dummy, durability, mobility, CPU round robin) and a before/after report |
| `tests/a11y-e2e.cjs` | Real-time UI test of key remapping, Screen shake off and the colour-blind HUD (`--gpu`, `--shots dir`) |
| `tests/gfx-e2e.cjs` | Real-time test of Graphics Auto/Quality/Performance with CDP CPU throttling (`--gpu` for the real GPU) |
| `tests/quickmatch-e2e.cjs` | Real-time Quick Match test over `?net=local`: alone / pair + lockstep fight / bystander / cancel; `--crowd`: 4 searchers at 30 % loss + 150 ms lag; `--gpu` for the real GPU |
| `src/friends.ts` | Friends list, friend codes, presence + invites over the relay (presence also carries the short W/L record, `r`) |
| `src/arcade.ts` | Arcade ladder: `ladderFor` (6 roster opponents + boss, easy→normal→hard, damage `resist` on the last fights, all 7 arenas), `bossDef` (Basalt Prime), run state (`arcade.run`), `afterTick` (boss resist/Rage + calls `trackTick`), ladder / versus card / Arcade results HTML |
| `src/progress.ts` | Per-device progression in `bl.progress`: stats (W/L per fighter, finishers, ring-outs, K.O.s, flawless, online record, Arcade runs/clears/continues), best rung + clears per tier, challenges, `unlockedAlts`, `trackTick` (counts each bout end once) |
| `src/alts.ts` | Alternate colour schemes: authored per fighter (`arcade`, `elite`) + universal (`gilded`, `noir`, `spectre`, `molten`); `skinDef(def, alt)` = shallow def copy with recoloured `look` + `adorn` (visual only), `altCss` (portrait preview filter), swatches |
| `src/rewards.ts` | Rewards & Stats page (Challenges / Colours / Stats tabs) and the select-screen colour picker (`altPicker`) |
| `src/audio.ts` | Synth SFX + music (Web Audio, no files) |
| `src/arena.ts`, `src/city.ts`, `src/citykit.ts`, `src/props.ts` | Arenas (rooftop, overpass), procedural city, MegaKit buildings, props |
| `src/arenas2.ts` | Skyline Site builder + its dynamic pieces (`resetExtra`); small shared builders (`tex`, `std`, `glow`, `merged`, `boxG`, `cylG`, `neonSign`) |
| `src/arenalook.ts` | Visual-only look layer per arena (called from `setLayout`): merged additive floor light pools (window-grid gobos, lamp pools, railing stripes), horizon haze ring, big floor markings (cracks, seams, chalk lines) |
| `src/arenas3.ts` | The walled, no-ring-out arenas: Market Square, The Archive, Foundry Roof, Core Lab (`enclose`, `cover`, builders, `resetEnclosed`, per-arena `ambient` effects) |
| `src/hazards.ts` | Arena hazards of the walled arenas (`hazardAt(layout, tick)` pure schedule, `updateHazards` from `Match.update`, `hazardThreat` for the CPU) |
| `src/camera.ts` | Versus camera (`zoomMul`, `zLimit`, `cinematic`) |
| `src/ai.ts` | CPU opponent; per-fighter personalities (`personality()`, `PERSONALITY`) |
| `src/combo.ts` | Combo counter per attacker (`match.combo`, presentation only) |
| `src/feel.ts` | Presentation-only combat feel: finisher/final-K.O. slow-mo (offline), white flash, boom, gamepad rumble, Vibration setting |
| `src/hud.ts`, `src/input.ts`, `src/portraits.ts`, `src/rig.ts` | HUD, input devices, select-screen portraits, procedural rig |
| `src/rng.ts` | Seeded match RNG (`simRng`, `srand`). **All gameplay randomness goes through it** (see §7) |
| `src/net.ts` | Transport: tiny MQTT-over-wss client to public brokers (signalling + relay), WebRTC data channels, STUN/TURN (Metered), `NetLink` (hello/welcome, heartbeat, bye), `?net=local` BroadcastChannel bus for tests |
| `src/netplay.ts` | Lockstep netcode: input encoding, canonical stick frame, `checksum`, `snapshot`/`applySnapshot`, `Lockstep`, `OnlineSession` (lobby protocol) |
| `src/online.ts` | Online flow controller (host/join, lobby, intro, fight, rematch, disconnects) used by `main.ts` |
| `src/training.ts` | Training room: dummy behaviour (stand/block/jump/attack/random, seeded `Rng`), infinite health / energy+Rage refill / reset, input display (last 10 inputs, labels per device: keys, `actionLabel`, touch button names), damage readout, training pause options, Training menu screen. Hooks from main: `dummyRaw`, `beforeSim`, `afterTick`, `frame` |
| `src/tutorial.ts` | Guided tutorial on top of the room: lesson list (setup / per-tick / success test from fighter state + stats), prompt box, skip, completion screen, first-launch offer (`bl.tutOffered`, `bl.tutDone`) |
| `tests/tutorial-e2e.cjs` | Real-time end-to-end test: first-launch offer → whole tutorial played with real inputs, skip, saved completion, dummy modes, infinite health, input-display labels for keyboard / Xbox pad / touch |
| `tests/checks.cjs` | Deterministic gameplay checks (Playwright). `node tests/checks.cjs [url]` with the dev server running |
| `tests/arcade-e2e.cjs` | Real-time UI test of Arcade (whole ladder incl. a loss → Continue and the boss), unlocks, stats, Quit, and alt colours online (two `?net=local` pages). `node tests/arcade-e2e.cjs [url] [--shots dir] [--only online] [--skip-online]`; ~1–2 h on the loaded sandbox |

### Assets and licences (keep the LICENSE files)
- Quaternius Universal Animation Library 1 & 2 (CC0): `public/models/ual_*.glb`.
- Motifect Combat + Martial Arts packs: retargeted clips in `public/models/ual_motifect.glb` (`M_*` names).
  Free to use; **never commit the raw BVH/FBX files**.
- Quaternius City Props (CC0) `public/models/props/`, Downtown City MegaKit (CC0) `public/models/city/`.
- Binbun VFX packs (CC0): only `public/vfx/flash_atlas.png` is shipped.
- Quaternius Fantasy Races + Bestiary (Quaternius Asset License: use in the game, **don't redistribute as an
  asset pack**).

## 3. Workflow

- Dev server: `(setsid npx vite --port 5173 --strictPort >/dev/null 2>&1 &)`. It dies on container restarts; restart it.
- On the user's Windows PC (`E:\nemesis-marvel`, local desktop session): Playwright isn't a dependency, so install it with
  `npm install --no-save playwright` + `npx playwright install chromium` (then `git checkout package-lock.json`).
  Tests run much faster there (pad-start e2e ≈ 40 s).
- Type-check: `npx tsc --noEmit`. Build: `npm run build`. Tests: `node tests/checks.cjs` (≈5 min, must be all PASS).
- Screenshots: Playwright with chromium args `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader`.
  Drive the game through `window.__game` (`start`, `startWithIntro`, `setManual`, `step`, `forced`, `emptyRaw`,
  `vcam.cinematic`, `match`). Add `?nobloom` to the URL for faster captures. Always look at the images.
- Deploy: push to the branch → Vercel builds. Check with Vercel `list_deployments`
  (projectId `prj_BiUEKm4O6PVtNLwMAhhirbdb31Kh`, teamId `team_rJB6nGDrpDmBmmRjy6AVwCa6`). If no deployment
  appears after a couple of minutes, the webhook was missed: trigger one with `create_deployment`
  (gitSource github, org `samgoldsteinm`, repo `Nemesis-marvel`, ref = branch, sha = HEAD, target production).
- Commit messages end with the Co-Authored-By / Claude-Session lines from the session instructions. Never put a model ID in commits.
- Large files from the user come as Google Drive links. The project environment allows `drive.google.com` and
  `drive.usercontent.google.com`. The file must be shared "Anyone with the link"; big files need the
  virus-scan confirm (`&confirm=t&uuid=...` from the warning page).

## 4. Change log

| Date | Change |
|---|---|
| 11-22 | First playable: rooftop arena, four fighters, HUD, menus, CPU, Vercel deploy |
| 11-22 | Tap latching fix, swing recovery, Overpass arena, bloom, deeper move sets |
| 11-23 | Colour grade, girder shadows, rigged skinned bodies |
| 11-26 | Detailed procedural city/props/lighting; UAL animated mannequins; City Props; portraits; cleaner UI |
| 11-26 | Softer lighting + character glow; Vanta, Magna, Ember; particle Rage aura; less blown-out light |
| 11-26 | Gamepad hides touch/key hints; input buffer, chain cancels, smooth turning, lean; per-fighter clip styles |
| 11-26 | Rift (portal teleporter); Swap Gate, Portal Punch, Rift Storm, Portal Drop; Shade Rend, Implosion, Fireball |
| 11-26 | Health damage ×0.5 (`TUNING.healthScale`); traits; Shadow Shred / Iron Maiden / Furnace Slam; unique finishers |
| 11-26 | Binbun shader VFX (`vfx.ts`) wired into hits/specials/projectiles/statuses; Motifect clips per fighter |
| 11-26 | Downtown City MegaKit buildings + street in both arenas |
| 11-26 | Fighter redesign: humans, cat-woman, golem, fire demon (`looks.ts`); softer glow light + hit flash |
| 11-26 | Landscape layout (camera zoom, compact HUD/touch, safe areas, fullscreen+lock, rotate prompt) |
| 11-26 | Controller arrow cursor in menus; stats visible in landscape select |
| 11-26 | Select: tap previews, Confirm locks in (tap twice = confirm), Back undoes last lock |
| 11-26 | Fix recycled particle sprites flashing at old size (Ember's hand "orange balls") |
| 11-26 | Cinematic fight intros with lines, speech, power-ups; title toggles for intros/voices |
| 11-26 | Lives/rounds (1/2/3/5 on select; HUD diamonds; "ROUND n"; arena damage persists) |
| 11-26 | Sound design (`audio.ts`): buses + limiter, shared reverb/distortion, D Phrygian; menu + fight music with intensity layer; per-fighter ability palettes, impacts, Rage cue, power/special stingers, FIGHT stinger |
| 11-26 | Faces/masks for every fighter; head parts grafted from Quaternius Fantasy Races/Bestiary (`public/models/chars/`, recoloured) for Aerin, Shunt, Magna, Ember, Rift; outfit patterns (web/rosette/tiger/quilt) in the body shader |
| 11-27 | Basalt = rock golem model ("Golem Rock" by Oscar Creativo, `public/models/golem.glb`), runtime-retargeted from the hidden UAL driver; 2.22 m visual / 2.3 gameplay height |
| 11-27 | Rage tap works from controllers (24-tick window, from charge, mid-move); grab is a clinch with knee pummels, victim stays grounded and flinches |
| 11-27 | Select screen: full trait text (panel scrolls), compact bar on small phones; HUD names can't overlap |
| 11-27 | Three new arenas: Skyline Site (construction floor, crane/hoist/scaffold, safety-mesh edges, beams/lumber/cement props), Harbor Pier 7 (container ends, pier railings over water with splash, fuel drums, quay cranes, cargo ship), Neon Helipad (circular deck via `SHAPE.circle`, 3 low rims, neon district). Per-arena palettes and fight tempos; select-screen arena picker is ◀ name ▶ (fits 667×375) |
| 11-27 | Controls remapped from GameCube to Xbox: X attack, A jump, Y grab, B/LT guard, LB mobility, RT/RB power; all move lists, tips, HUD prompts, touch buttons (Xbox colours) and README updated |
| 11-27 | Voiced intro lines: 90 Piper TTS clips (one per line; lines naming the opponent recorded per opponent) with per-fighter persona processing, `public/voices/<id>/<key>.mp3` + `manifest.json` (duration, speech end, 30 fps mouth envelope). Intro plays them on the voice bus, ducks music, stretches shots to fit, types subtitles in sync; talking animation (lips/mouth open, head nods, accent glow pulse). Generator: scratchpad `tts/gen.py` (copy kept in `tools/voices/gen.py`) |
| 11-27 | Both layouts: Xbox and GameCube (switch on the title screen or in How to Play → Controls; GameCube controllers/adapters auto-switch). Non-standard GameCube adapters (Mayflash etc.) get a raw button map; a "Set up controller" screen records each action's button/trigger per controller (`bl.bind.<pad id>` in localStorage). Menu confirm/back, HUD prompts, move lists, tips and touch labels follow the layout (`layoutText`, `actionLabel` in input.ts) |
| 11-27 | Real talking jaws: per-vertex `aJaw` weights computed from each face (nose/chin profile) + vertex-shader rotation about a hinge before skinning, on grafted heads, painted mannequin heads and the golem; outlines deform too; lower lip pieces rotate with the chin; golem gets a magma glow inside the mouth. Per-fighter strength in `looks.ts` (`look.jaw`) |
| 11-27 | Menu redesign: red accent (`--hot` #ff3b4e / `--hot2` #b8142c) replaces orange; Anton + Oswald fonts (OFL, `public/fonts`); Press Start screen (chrome logo, smoky teal band, duotone fighter profile, blinking prompt); title with comic-toned hero art; fighter select = two diagonal-split panels (P1 blue, P2 red, skyline + halftone backdrops, posterised poses) + duotone face roster strip + device-aware button prompts; restyled results/pause/how-to |
| 11-27 | Online 1v1 (`net.ts`, `netplay.ts`, `online.ts`, `rng.ts`): room codes + share links over public MQTT brokers, WebRTC data channel with relay fallback, Metered TURN; deterministic input lockstep (2–6 tick delay from RTT), seeded match RNG, checksums every 60 ticks with snapshot resync; determinism check in tests |
| 11-27 | Menu spacing pass (8/12/16/24/32 px scale on every screen; logo has its own block so its slash never touches the first button); select panels split into an info zone and an art zone (pose shrinks inside `.art`, never under the stats); roster faces re-framed (camera aimed at the face centre, square tiles, tags in corners, name on a gradient) |
| 11-27 | Fix: fighters falling off a broken edge could be snapped back onto the deck in a loop (stuck in the air, bout never ends). Title menu fits short landscape phones (settings row on one line) |
| 11-27 | Basalt's voice reprocessed for clarity (−4.5 st instead of −7, quiet octave-down only on stressed syllables, light gravel, 2–4 kHz presence, short stone room); victory follow-up lines (`FOLLOW`/`VERSUS_FOLLOW` in intro.ts, clips keyed `w_<intro key>`) and a victory cinematic (`VictoryCine`): letterboxed push-in on the winner, power flourish, voiced follow-up with jaw/talk, then results. Presentational only; runs when intros are on and the match was started with its intro |
| 11-27 | Phone select: stats behind a tap (`stats-tog` button, `statsOpen` in main.ts) |
| 11-27 | Phone-first touch controls: floating stick (left half), named ATTACK/JUMP/SPECIAL/GRAB/GUARD/DASH arc, contextual RAGE/FINISH/RECOVER/CHARGE buttons (via `setTouchContext` from main each frame), GUARD+SPECIAL = super block, HUD prompts touch-aware. Portraits auto-cropped to their opaque bounds (bigger select/title/result art), art zone widened to the seam; Basalt's comic art uses a charcoal-stone tone with lava kept (`posterizeStone`), neutral rim for studio renders |
| 11-28 | Roster close-ups framed like comic panels: per-fighter `FACE` shots in portraits.ts (camera azimuth/elevation/roll, body yaw, head turn via `SkinnedBody.headTurn`), face-level camera with the eyes ~40% down; Basalt pulled back, Tether turned toward us, Magna low angle, Ember tilted, Rift profile, Shunt dutch tilt |
| 11-28 | Arena select is its own screen after fighter select (`renderMap`, Screen `'map'`): big preview + strip of 5, name, blurb, ring-out danger (`DANGER`), Lives and CPU level moved here; ◀ ▶ keys / LB RB / tap; Back keeps fighters locked. Previews are real renders of each arena through the post stack (`captureArenaPreview`, one per frame while a menu is up, cached JPEG data URLs, original layout restored). Online: both locked → both go to the arena screen, host picks live (guest read-only), host's FIGHT calls `OnlineSession.go()` (no more auto-start on lock). Title menu redesigned: letterboxed band of tall slanted teal-duotone busts (`BUST` shots in portraits.ts, `bustOf`), text menu in a dark gap with gold highlight + red slash, device-aware prompt top-left, settings in the bottom bar; portrait = band on top, menu below. Aerin's roster face lifted (`aimY`) |
| 11-28 | Title band v2: panels slanted with `clip-path` (no skew transforms) and the bust as a `background-size: cover` image anchored to the top (fixes busts mis-sized after rotating a phone); title re-renders on resize/orientationchange. Busts rendered at 512×1024 (WebP), face auto-centred and top of the head auto-placed ~6% below the panel top. Thin letterbox bars; band background = dark teal skyline + grain + red haze, red light streaks and red band edges. Home-screen app: `public/manifest.webmanifest` (fullscreen, landscape), icons in `public/icons` (chrome 'B' with red slash; 180/192/512, maskable 512, favicon 32 + SVG) and Apple/theme meta tags |
| 11-28 | Sharper image: multisampled composer target (MSAA 4x), light contrast-adaptive sharpen in the grade pass, grain 0.03→0.012, bloom radius ×0.55, adaptive quality drops shadows before resolution and never below native pixels (`minPixelRatio`) |
| 11-28 | Online start no longer freezes (root cause measured, see §5/§7): arena-select thumbnails are shipped files (`public/previews/*.jpg`, `tools/arena-previews.cjs`; live capture only as fallback / `?livepreviews`); match start = `start` → build → `compileAsync` warm-up behind a "Loading arena…" overlay → `loaded` → both intros start together → `ready` → fight; control messages reliable + ordered (seq/ack/retransmit in `NetLink`); intro timing identical on both sides (voice manifest, not local voice setting), opponent ready ⇒ our intro is cut after 2 s, intro keeps running behind the online pause menu; adaptive input delay (2–10 ticks from RTT); `#netwait` overlay (spinner, what we wait for, Retry/Leave after 10 s), "press any button to skip" hint; `?netdebug` overlay + `[net]` timestamped console log + long-frame attribution |
| 11-28 | Camera zoom setting: 70–140 % in 10 % steps (− Closer / Wider +) in the pause menu and How to play → Controls, cycling pill on the title bar; `bl.zoom` in localStorage; `VersusCamera.userZoom` multiplies the fitted distance (with `zoomMul`), capped on zLimit arenas; presentation only (not in the sim, works online) |
| 11-28 | Title-menu fighter panels are decoration only: removed the hover tint (it stuck on after a tap on phones and looked like a selection) |
| 11-28 | Title band v3 (user feedback): back to flat dark-teal panels on a plain black background (no band texture, haze, streaks or red edges). Only the menu gap gets a backdrop: a hazy red skyline rendered from the rooftop arena (`public/previews/title-city.jpg`: red duotone + horizon haze + blur, fading to black under the menu text, slow drift); on portrait it sits behind the menu below the band. Kept: clip-path panels + redraw on rotate, 512×1024 busts with headroom, app icon/manifest |
| 11-28 | Four walled arenas with no ring-outs (`arenas3.ts`): Market Square (night plaza, shop fronts, taxis/van, steam), The Archive (gothic hall, bookcases, chandeliers, fireplace, armchairs/armour/cabinets), Foundry Roof (walled factory roof, tanks, truss towers, gas canisters, sepia smog), Core Lab (reactor column, tesla coil, catwalk, consoles/canisters). `LAYOUTS[].enclosed` → `arena.enclosed`: perimeter solids + a clamp in `pushOut` / prop sim, arena screen shows "No ring-outs" (danger 0), CPU skips edge avoidance and recovery there. Removed Harbor Pier 7 and Neon Helipad (smallest open-edge maps) with their code, palettes, previews, music variants and tests; unknown arena ids (old links/messages) fall back to the rooftop via `layoutOr`. 7 arenas: Rooftop, Overpass, Skyline Site + the four walled ones |
| 11-28 | Menus: controller cursor only on fighter select, arena select, settings/How to play and online; title, pause and results use a highlight stepped with D-pad / left stick (hold repeats, A = choose, B = back; `padListNav`). Cursor restyled as a red target ring with a centre dot (grows over a button, snaps in + red ripple on press; hovered button gets a red outline). Cursor speed setting (30–160 %, default 80 %, `bl.curs`) in pause menu, How to play → Controls and a title-bar pill. BREAKLINE logo no longer blurred on iOS. Removed the touch "☝ SELECT" prompt |
| 11-28 | Online: shared pause — either player's pause menu (or How to play opened from it) pauses the match for both (`OnlineSession.setPaused`, reliable `pause` msg; neither side pumps the lockstep, so it stays deterministic); the other side sees a "Paused · Your opponent opened the pause menu" overlay and can still open its own menu. "Change fighters" on the online results and pause menus sends both players back to fighter select without dropping the connection (`lobby` msg → `Online.backToLobby`). Online select/arena screens have a "? Controls" button (How to play returns to that screen); Back on online select first unlocks your pick, then needs a second press within 2.5 s to leave the room |
| 11-28 | Player name: `src/profile.ts` (`bl.name` in localStorage, max 14 chars, letters/digits/space/_-. only so it is markup-safe; `cleanName` also on received names). Set on the Player name screen (title-bar 👤 pill, or "Playing as … Change name" on the online screen); shown on the HUD (instead of YOU), select screen and results; online it rides on the lobby `pick` message (`name`) so the opponent sees it. Key presses typed into text fields no longer drive menus/fighters (input.ts ignores keydown from `<input>`) |
| 11-28 | Friends list (`src/friends.ts`, Friends screen from the title menu and the online screen): permanent 8-char friend code per device (`bl.fid`, shown as XXXX-XXXX, plus a `?friend=CODE` invite link), list saved per device (`bl.friends`, max 50). Presence on the online relay (`net.ts openBus`): own topic `breakline/v1/p/<CODE>`, heartbeat every 20 s + on status change (menu / room / match), offline after 50 s of silence or an explicit 'off' on pagehide/hidden; start-up query so online friends answer at once. Adding someone sends them an "added you · Add back" banner (`#frnote`); Invite hosts a room and sends its code → friend gets "invited you to fight · Join". Only listed friends can invite. Off under webdriver unless `?net=local`; tests use `?fid=` per tab |
| 11-28 | Balance: Aerin's Flight Dash and Magna's Magnet Ram cost 12 energy, hit stun 28→20 (kb 12→13), and every mobility attack (LB+X) has a 50-tick cooldown via `Fighter.mobilityAttack()` (was free and chainable from the air: infinite flight + stun-lock). Ground recovery (Basalt, Vanta, Ember) improved: brakes to 25 % (was 45 %), +6 m/s back toward the arena centre, hop 9 (was 5): saves a short launch, still not a long one. New checks for both |
| 11-28 | Rage: the R tap works while walking/running (the neutral-stick requirement is gone) and also from guard/lift. Grabs easier: reach radii+0.9→+1.25, works unless the target is behind you (facing > −0.15, was 0.3), whiffed grab 20→14 ticks, and a grab pressed up to 6 ticks before a light (non-launch) punch lands catches the puncher instead (`TUNING.grabBeatsWindow`, "CAUGHT!"). |
| 11-28 | Camera collision (user: "the camera goes out of the map / inside a building"): `src/camcollide.ts` voxelises each arena's static opaque geometry (deck, huts, girders, walls, every surrounding building) into a 1 m occupancy grid once per layout (`Arena.camCollider()` / time-sliced `camColliderStep(ms)` from the frame loop; the online loading phase waits for it). `VersusCamera.collide`: a pose is clear when the focus and each fighter's head see it and there's room around the lens; if the fitted pose isn't, ease to the cheapest clear detour from a generated grid (`AVOID`: yaw swing × height × distance scale — closer/higher or closer/lower for halls); if the result still isn't clear, slide toward a pivot 2.5 m above the action and stop at the first clear point (snap in, ease out). Fighters falling off the map are framed at the edge at shoulder height (`onDeck`); the lens never goes below y = 1 or 2 m for detours; Overpass camera stays under the roof (`maxY`); walled arenas keep it inside the room (`room`); cinematics use it too; controls follow the actual view direction. `tests/camsweep.js` (`camSweep` posed sweep, `camBout` seeded CPU bouts, ground truth = ray casts against the real meshes; fighters pressed into scenery and poses where no camera position could see everyone are reported separately) + a check in checks.cjs |
| 11-28 | Walled-arena collision: Core Lab's four north-wall consoles and four corner pillars, and Market Square's bus-shelter glass back + front posts are now solid (`cover()`); fighters used to walk into them, which hid them from the camera |
| 11-28 | Camera framing (user: on Foundry the camera went top-down at the floor with both fighters at/over the screen edges; "no matter where you are you should see both fighters"): `solveAim` aims so both fighters' whole bodies (feet, head, sides) project into the safe area — below the HUD bars and, with touch controls on (`touchSafe`), clear of the button cluster (two candidate rects: above the buttons / left of them) — and widens the field of view (57° → up to 75°, instantly; narrows slowly) when they can't fit; detours must pass the same projection test at ≤ 55° pitch (`fitAt`), the fallback pivot is above *and behind* the action (never overhead), walled rooms pull the camera in along its line (not an x/z clamp into a corner), a global search (24 directions × distances × deck-relative heights) plus tiers (framed-only, framed-from-inside-the-room) when nothing is unobstructed, an aim snap when easing would lose a fighter, and an emergency held vantage point when even 75° can't hold both. Detour costs prefer swinging round / coming closer over rising. `tests/camsweep.js` `frameCheck` (phone 844×390) + wall/corner pin and wall-bounce poses |
| 11-28 | HUD from the reference study: Rage turns the whole picture blood-red with darker edges (`rage` uniform in the grade ShaderPass, eased in main's frame loop; the old CSS `#tint` overlay was removed) plus faint burning edges (`#ragefx`), a flame streak trailing off the raging fighter's bars (`.flame`) and a glowing portrait; Danger pulses the screen edges red (`#dangerfx`) and throbs the endangered fighter's health bar/portrait. Fight words are chrome and slam in: READY → BREAK! at the start, BROKEN / FINISHED / RING OUT at the end (HUD + victory cinematic) |
| 11-28 | Rage visuals redone (user: "looks like an aura orb, not flames"): no body shell/orb any more; `VFX.flameLick` emits narrow white-hot→red flame tongues from the limbs, head and shoulders (~90/s), hugging the silhouette. HUD bar flame is a canvas (`drawFlame` in hud.ts) of ragged red strands with a white-hot core trailing off the bar, like the reference |
| 11-28 | Rage bar flame v2 (user reference: a burning line): constant-thickness red flame band along the whole bar, no taper — four noisy flame silhouettes above/below a white-hot core line with tips swept along the bar, faint wisps and embers (`drawFlame` + `vnoise` in hud.ts; canvas sits above the bar strips with z-index 3) |
| 11-29 | Arena look pass after the reference gameplay: one low-key dominant hue + warm accent per arena (Rooftop violet/warm windows, Overpass cyan night + purple sky/sodium pools, Site blue hour/tungsten, Market green/amber shop light, Archive cold violet/blue window grids + warm lamps and fire, Foundry sepia/molten orange, Lab purple/teal + red reactor). Ambient (hemi) and sun lowered; floors lit by `arenalook.ts` pools; haze ring in the hue; cracks/seams/chalk lines where floors were plain. Grade gains per-palette `look.vig` (vignette) and `look.contrast` (S-curve); `look.key` raises the camera-following key light so fighters stay readable. +2-9 draw calls per arena |
| 11-29 | Anchored gameplay camera after the reference (user: "moves a lot now and is super jittery"): per arena a fixed heading + pitch (`CAM_ANCHORS` in main.ts, camera on the +z side looking across at 40°, Overpass 34°); `VersusCamera.anchoredUpdate` follows the middle of both fighters with critically damped springs (`damp`, no overshoot), dollies to the exact distance that fits both bodies in the phone safe area (one fixed rect, lens shift via `setViewOffset` so it never has to turn), widens the field of view (≤ 200°/s) for 0.45 s look-ahead points so launches don't leave the screen, keeps its line 3.5 m in from the side walls; never dodges. `Arena.setCutaway`: a fixed clipping plane perpendicular to the view through the near deck edge (+ y > 0.15) cuts the near walls, buildings and the near half of roofs/ceilings (static materials, `renderer.localClippingEnabled`). Cinematics keep the old collision camera and may cut. Smoothness metric in `tests/camsweep.js` (`camBout`: yaw/pitch/FOV rates, position step/jerk, sudden reversals) + jitter limits in the camera check |
| 11-29 | Tighter gameplay framing for phones/PC (user: smaller characters were fine on TVs, not here): the anchored camera fits both bodies into the real phone safe area — the screen below the HUD minus the touch-button cluster (an L shape, binary-searched distance / field of view; the old rectangle left of the buttons wasted the top right) — with no extra margin, `minDist` 7 m (Lab 6, Overpass 7.5), base gameplay field of view 48° (`PLAY_FOV`), look-ahead 0.18 s / 1.5 m (wide look-ahead kept widening the view and shrinking everyone), a point 2.6 m above a grabbed fighter (power grapples hoist), camera step clamped to 0.9 m/frame. Fighter height at 100 % zoom, phone landscape, seeded bouts: median 12.1–14.3 % → 14.6–18.5 %, 10th percentile with fighters ≤ 12 m apart 8.3–10.0 % → 9.6–11.3 %. `camBout` reports `sizeMed` / `sizeP10` / `size12P10` |
| 11-29 | Training room + guided tutorial (`training.ts`, `tutorial.ts`): title → Training → Tutorial or Practice room (pick fighter + dummy → arena). Dummy modes stand/block/jump/attack/random; pause menu has the training options (dummy, infinite health, energy+Rage refill, input display, reset). Input display of the last 10 inputs named for the device (J/K/L…, X/A/Y or GameCube names, touch ATTACK/SPECIAL/RECOVER…), damage readout (last hit, combo hits/damage, blocked, taken). Tutorial: move, jump, chain, launcher, guard, grab, wall throw, prop throw, special, charge, wall cling (swing fighters), recovery, Rage, finisher; each advances from fighter state/stats, can be skipped, completion saved (`bl.tutDone`), one-time "New here?" offer on the first title visit. `VersusCamera.safeTop` lowers the framing's top edge under the overlay. Ring-outs/finishers in the room reset instead of ending |
| 11-29 | Single-player progression: **Arcade** (title menu → pick a fighter → ladder screen with Standard/Hard tier → versus card (both fighters' comic art, opponent name, title, one-line taunt) → fight with the normal cinematic intro; 6 roster opponents easy→normal→hard (last two take reduced damage, `resist`), arenas rotate through all 7, then the boss **Basalt Prime** (Basalt 18 % bigger and heavier, molten colours, takes ~half damage, permanent Rage below half health) on Foundry Roof; 2 lives per fight; loss → Continue (retry the rung) / Quit; clear screen). **Unlocks**: 6 alt colour schemes per fighter (Arcade clear → that fighter's *Arcade* colours, Hard clear → *Elite*; challenges Over the Edge / Executioner / Untouched / Titan Slayer → universal Gilded / Noir / Spectre / Molten), swatch picker on fighter select (portrait previews with a CSS filter), picked alt rides on the online `pick` message (`alt`) and is visual only (`skinDef`). **Stats** per device (W/L per fighter, favourite, finishers, ring-outs, K.O.s, online record, Arcade best/clears/continues) on Rewards & Stats (title menu) and next to names on the Friends screen (own record + friends' via presence `r`). `tests/arcade-e2e.cjs` drives all of it through the real UI in real time |
| 11-29 | Fix: on a controller, the A that left Press Start also clicked the first title item (straight into fighter select). The list-menu pad confirm now respects `navCooldown` (set by `startPressed`). `tests/pad-start-e2e.cjs` (fake Xbox pad, held A → title stays 2.5 s, fresh press works) + the same scenario as the first check in `checks.cjs` |
| 11-29 | Arena hazards (`src/hazards.ts`), one per walled arena, telegraphed ~1.5 s (floor ring + building steam/fire/sparks/arcs): Market steam geysers from the 3 street vents (launch), Archive hearth flare (fire rolls out in front of the fireplace, burn), Foundry fire jets from the 3 roof vents (launch + burn), Core Lab coil discharge (stun anyone within 5 m of the coil). Every ~9–11 s after a 6–8 s grace. Schedule and spot are a pure function of `match.tick` (hash of the cycle number, no RNG, no new state), so lockstep/checksums/snapshots need nothing new. `match.hazards` (training/tutorial turn it off). CPU steps out of a warned zone (`hazardThreat`, skipped with its `err` chance). Market's third vent moved from (-11,-7) (a parked taxi sat on it) to (-10,-2). `tools/online-e2e.cjs --arena id`. Checks: each arena erupts on schedule / hits a fighter on the spot / spares one away; nothing happens with `hazards = false` |
| 11-29 | Movement limits + better recovery (user): **height limit** per map = `arena.ceiling` (rooftop/site 14, Overpass under the roof, Market 14, Archive 13, Foundry 14, Lab 11) now applies to everything in `Fighter.physics` and wall climbing (it used to cap flight only); scripted grapples/finishers exempt. **Tether**: at most 2 swings started in mid-air until landing or a wall cling (`airSwings`), and the virtual swing anchor never hangs above the ceiling — LB + A used to climb forever (measured with real key presses on a real GPU: 51.5 m → 5.1 m on the rooftop; scripted: Lab 56 m → 11 m). **Recovery**: L+R also works after the launch has ended while you're off the deck (once per airtime, `recUsed`; a new launch gives a new one). Ground family (Basalt, Vanta, Ember) gets a **ledge save** when close: a vault arc that lands 1.6 m inside the edge (`ledgeSave`, air control doesn't brake it for its flight time). Reach past the edge / below the deck shrinks with weight (Ember 3.5 m / 2.8 m, Basalt 2.5 m / 1.8 m), so Basalt must react within ~0.25 s of a big hit; farther out the old brake-and-hop runs. Checks: Tether climb + flight stop at the ceiling, Basalt quick = saved / late = out, same spot saves Ember but not Basalt |
| 11-29 | Fix (user: "Ember kept getting frozen in place" vs Tether): a snare landing on an already-snared fighter re-rooted them for the full 55 ticks, and Tether fires every ~27, so she could chain-freeze while she had energy and forever while raging (measured 9.6 s of 10 s). `Fighter.snareImmune`: after a snare, 130 ticks (the 55-tick snare + 75) in which further snares only flinch; longest lock now 0.7 s. **Results per life**: `Match.lifeStats` keeps each finished round's stats (the round reset used to wipe them, so results showed only the last life); new `stats.dmg` (lasting health dealt, hazard hits not credited); results show match totals (damage · hits · throws · catches · recoveries) and a Round n row per life (each fighter's damage/hits, who lost the life and how). Results fit a landscape phone with buttons visible (it overflowed ~34 px even before) |
| 11-29 | Combat feel + CPU personalities: **combo counter** (`src/combo.ts` `ComboTracker`, one per attacker on `match.combo`; counts hits that land while the victim is still reeling — hitstun, launched/juggled, stunned, held, down — with a stamina+health damage total; HUD "N HITS" + "DMG" tag in chrome/red under the attacker's panel, pops on each hit, lingers 80 ticks; presentation only, not in `checksum`/`snapshot`). **Finisher / final K.O. beat** (`src/feel.ts` `Feel`): sim emits `match.emitFeel` events (hit, wall slam, ko/ringout, finisher impact frame per fighter `FINISHER_IMPACT`); offline the frame loop draws ticks at 0.25x for ~0.4 s + 0.2 s ease (`acc += rawDt * simSpeed * feel.timeScale`, animation dt scaled too), one full-white flash frame via the grade `flash` uniform, `sfx.boom`, shake + camera punch. **Online: no time dilation** (`feel.online` → timeScale 1; flash/boom/rumble still play). **Gamepad rumble** (`vibrationActuator.playEffect` dual-rumble, `hapticActuators[0].pulse` fallback): light on hits taken, stronger on heavy hits, launches and wall slams, long on K.O./finisher; only the pad of the human involved (`feel.padFor`: CPU and remote sides never rumble). "📳 Vibration on/off" pill on the title bar (`bl.vibe`). **CPU personalities** (`personality()` in ai.ts, `PERSONALITY`): Basalt grappler (walks you down, clinch/piledriver, throws into the nearest wall/edge), Aerin hit-and-run from the air (holds ~3 m altitude, dives, bolts, kites; charges on foot), Shunt blink mixups (teleport behind, blink strike, blink out after hits), Tether swing-ins/snares/yanks, Vanta relentless (pounce, fast claw chains, juggles, meaty get-up pressure), Magna junk thrower (magnet-pulls props from range and hurls them, keeps distance), Ember burn pressure (heavies/Furnace Slam to ignite, then stalks), Rift portal tricks (swap gate, rift step, portal punch, rift storm). Difficulty = how often it commits to the style (`STYLE_COMMIT` easy 0.55 / normal 0.8 / hard 1) on top of reaction/guard. Plans can carry timed presses (`seq`) and `commit` (no re-think mid-sequence); styles loosen in long bouts (40 s / 60 s). Training room: the counter drops below the training band / tutorial box (`body:has(#trainui.on)`), the band's combo numbers come from the same tracker for 2+ hit chains, finishers on the dummy keep the slow-mo beat. Fixes: `yanked` victims are released when the puller stops pulling; CPUs carrying props at point-blank back off or throw. Five new checks (combo, slow-mo determinism, rumble with a fake pad, training room, personality signatures) |
| 11-29 | **Quick Match** (Play online → Find opponent): searchers announce themselves on a shared relay topic every 1.5 s; of any two, only the lower random id hosts a room and offers its code (re-sent every 0.5 s until the other acks, withdrawn after 3 s); busy players decline; a matched/cancelled searcher announces it left; failed pairings drop the room and immediately offer to another seen searcher (5 s avoid). Once the room connects it's the normal online lobby. Searching screen with a pulsing radar, others-searching count and timer. Measured (`tests/quickmatch-e2e.cjs`, local relay): two players pair in ~0.2 s and fight with 0 desyncs; 4 at once with 30 % loss + 150 ms lag: two full pairs in 0.6–9 s (6 runs) |
| 11-29 | **Automatic performance mode**: one graphics level (0 full → 1 no bloom → 2 no motion blur → 3 half particles → 4 no shadows → 5+ render scale −0.25 down to native pixels) that moves both ways. Auto measures only live fight frames (not menus, intros/cinematics, hidden tabs or >250 ms stalls), steps down when p95 frame interval > 19 ms, steps up after ~6 s when p95 < 18 ms *and* the frame's own work p95 < 7 ms (frames are vsync-locked, so interval alone can't show headroom); remembers the level per device and resumes from it next match; shadows are never re-enabled mid-fight (shader rebuild hitch), only at a match start. Setting **Graphics: Auto / Quality / Performance** on the title bar, pause menu and How to play. Also fixed: the Esc/Start press that opened pause reached the pause menu as Back in the same frame, so every other press seemed to do nothing |
| 11-29 | **Music per arena** (all original, synthesized in `audio.ts`): `SONGS` describes each arena's fight track (key, scale, bass riffs A/B, kick/snare patterns, hats, swing, chord cycle, pad, signature instrument) and one sequencer plays it with the shared riser/crash and the Danger/Rage intensity layer. Rooftop *Breakline* (D phrygian main theme), Overpass *Night Freight* (E phrygian, syncopated kick, train-wheel chug, siren sweep), Skyline Site *Rivet Line* (C dorian funk, 3-3-2 hammer hits), Market *Neon Bazaar* (G harmonic minor, swing, organ stabs, pluck melody), Archive *Dust and Vellum* (B minor half-time, harpsichord-style arpeggio, bells), Foundry *Anvil Works* (A-flat phrygian dominant, anvils on 2 and 4, low drops), Lab *Containment* (F minor, 140 bpm, resonant sweeping 16th arpeggio, blips). Rendered offline: RMS −19.7 to −23.7 dB, peaks ≤ 0.72, no clipping with or without the intensity layer; check compares loudness and loudness-envelope fingerprints |
| 11-29 | **Accessibility** (How to play → Controls): **Screen shake** On/Off (camera shake from hits/explosions/hazards; off = steady camera), **Colour-blind HUD** (Okabe-Ito sky blue / orange players for HUD tags, ground rings and grab markers, vermillion *striped* health vs light-blue stamina), **remappable keyboard** for both keyboard players (every direction, action and pause; tap a key, press the new one, Esc cancels; a key already in use swaps over so no key drives two things; Reset keys; saved in `bl.keys`, `input.ts` `setKbKey`/`kbKey`/`keyName`). The fight key hint, the title-bar keyboard pill, the controls table and the training input display show the bound keys |
| 11-29 | **Balance pass 1** (measured with `tools/balance.cjs`: moves on a fixed dummy, standard hits on each fighter, 1,120 CPU-vs-CPU bouts; win rates before → after: Basalt 90 → 93, Vanta 83 → 77, Ember 69 → 57, Magna 46 → 46, Tether 43 → 48, Rift 33 → 38, Aerin 18 → 20, Shunt 18 → 23 %). Basalt: damage reduction 15 → 8 %, weight 1.6 → 1.4, durability 1.35 → 1.15, chain 7/8/12 → 6/7/10, Tectonic health 14 → 11, hyper armour only on his charged/running power moves. Vanta: bleed only from her chain finisher and power moves, 2/s (was 3), no longer blocks stamina regen. Ember: burn only from specials (projectiles, energy moves, Furnace Slam), no longer blocks regen; chain 6/7/11 → 5/6/10. Tether: Web Spin knockback 19 → 15 (it ringed light fighters out from mid-stage); chain 4/5/8 → 5/6/9. Aerin: chain → 5/6/9, Storm Dash 20 → 16 energy, flight drain 5 → 4/s (`CharacterDef.flightDrain`). Shunt: Pulse 22 → 16 energy, startup 12 → 9 (air 10 → 8), health 7 → 9. Rift: Swap Gate 22 → 16 energy |
| 11-29 | Fadeable scenery generalised (`Arena.setFade`): any `fadeables` entry with `userData.fadeBox` turns see-through when it is between the camera and a fighter (was hard-coded to the Rooftop hut). Core Lab tesla coil and Market bus shelter fade now: the rebalanced CPU bouts fought behind them and the camera check's hidden share rose to 2.5 % (limit 2 %); now 1.2 % |
| 11-29 | Move list (How to play → Fighters): every entry has a one-line description (`src/movedesc.ts`, keyed by fighter id + the `sheet.moves` input text) and an energy-cost tag read from the move data (`moveCost`: power/charged/running/air/mobility attack, RT+Y 20, teleport 12, flight drain per second), so costs stay right after balance changes. Ember's passive text updated (only special moves burn). Check: every entry described |
| 11-29 | **Settings screen** (`renderSettings`, Screen `'settings'`): one place for every option, grouped Player (name) · Sound (sound, fight intros, intro voices) · Display (camera distance, graphics) · Controller (button layout, vibration, menu cursor speed, set up controller) · Accessibility (screen shake, colour-blind HUD) · Keyboard (remapping table). Opened from the title bar (⚙ Settings, replacing the row of option pills that ran off the screen) and the pause menu (replacing the stacked camera/cursor/graphics/sound controls); Back returns where it came from (`settingsReturn`; controller set-up returns to Settings or How to play, `padsetupReturn`); opened from pause online it keeps the shared pause. How to play → Controls keeps the table, button layout and set-up, plus a link to Settings. Pause menu compacted to fit a landscape phone. `tests/a11y-e2e.cjs` now drives Settings through the real UI (title and pause) |
| 11-29 | Fix (user: "the combo counter doesn't go past 2"): a hit only extended the combo while the victim was still reeling, and at a normal button pace (~4 presses/s) each chain hit landed a frame or two after the previous stun ended, so the count restarted (measured: 1 at 15-18 ticks between presses, 3 only when mashing every 6). `ComboTracker` now also continues on the next step of the attacker's own chain within 40 ticks of the last counted hit (and doesn't end the count mid-chain); separately spaced jabs still don't combo. Check at 6/15/18/25-tick press spacing. Title menu text sized by height too (`min(2.3vw, 3.6vh)`, phone landscape `min(19px, 4.7vh)`): logo → ARCADE gap on phones 8–41 px → 53–82 px |
| 11-29 | **Balance passes 2–4** (each measured with `tools/balance.cjs`, 1,120 CPU bouts). Rules: grab reach grows with the grabber's size at half rate (`0.45 + (r − 0.45) × 0.5`: Basalt +0.15 m over a light fighter, was +0.3); **grab escape**: pressing grab within 14 ticks of being caught breaks a normal grab (not power grapples; grabber staggers 14 ticks, victim 10 invulnerable ticks; `stats.escapes`; CPU escapes 15/35/55 % on easy/normal/hard via seeded RNG); heavy throws knockback 13 → 11; stamina Danger only at health ≤ 60 (`TUNING.dangerStaminaHealth`); mobility attacks that were free cost energy (Basalt Shoulder 10, Ember Blaze Shoulder 10, Vanta Pounce 14, Tether Swing Kick 6) and don't count as bleed/burn power moves; heavy grabbers (weight ≥ 1.3) recover longer from a whiffed grab. Numbers: Piledriver 18/14 → 14/12, Furnace Slam health 14 → 11 and burn 180 → 120 ticks, Pounce 9/3 → 7/2, Vanta chain end 5/9 → 4/8 and weight 0.8, Basalt weight 1.3, Ember weight 1.1, Shunt chain 6/6/10, durability 1.15, weight 1.05, Blink Strike 6 energy, Aerin weight 0.95. CPU: Aerin shoots a close bolt or lands instead of spamming the rising kick in the air; Shunt mixes Pulse into close range. Win rates start → now: Basalt 90 → 68, Vanta 83 → 68, Ember 69 → 62, Rift 33 → 49, Magna 46 → 44, Aerin 18 → 40, Tether 43 → 36, Shunt 18 → 34 %. How to play + move list mention grab escape |
| 11-29 | How to play → Fighters reorganised (`fighterCards`): a compact grid of fighter cards (face, name, title, recovery family + lift class); tapping one opens its details in a full-width panel under that card's row (blurb, speed/weight/toughness bars scaled across the roster, move list with descriptions + energy costs, trait, finisher, weakness), one at a time (`openFighter`, act `fsheet`; `grid-auto-flow: dense` keeps the row filled). Page height on desktop 2,851 px → 386 px closed / 913 px with one open. Check |
| 11-29 | Screen titles centred: `.topbar` columns `1fr auto 1fr` (was `auto 1fr auto`, so a wide back button pushed the title right on Play online, Quick match, Settings, How to play, Friends); measured 0 px off centre on desktop and phone |
| 11-29 | **Finishers redone** (`src/finishers.ts`): each fighter has its own choreography, clips, effects and a short cinematic (letterbox bars, a title card in the fighter's colour, 4–5 camera shots with cuts, per-shot orbit and field of view; HUD bars step aside). Basalt *Quarry Drop*: grabs, hoists the victim crosswise overhead with rocks rising, leaps 2.6 m and drives them into a crater. Tether *Cocoon Spin*: web lines bind, spins them on a beam line ever faster, flings them up and whips them down. Aerin *Skyfall*: static charge, rockets 9 m up with lightning arcs, spins, dives as a lightning column strikes the landing spot. Shunt *Scatter*: nine blade blinks from golden-angle directions with afterimage casts and slash lines, then a drop from 4 m with a vertical slash. Vanta *Thousand Cuts*: twelve accelerating gold darts through them, then she stands calm with her back to them while every cut opens at once. Magna *Crush Field*: magnetic beam lifts them into a tightening shell of shards, compresses and detonates, drops them. Ember *Inferno*: throat grab, holds them burning overhead, spikes them into a 14 m fire pillar with a ring of flames. Rift *Gate Barrage*: five portal falls, each faster, a last 16 m drop, axe kick. Camera cinematic gained `orbit`, `fov` and `snap` (cut). 105 ticks as before; positions deterministic (check replays each one twice tick-for-tick) |
| 11-29 | **Synchronised finishers** (user: "synchronous between the two characters", with a supplied pack of paired mocap finishers/counters as options). Pack converted without Unreal (`tools/ue-anim.cjs` parses UE4.19 editor .uasset raw tracks + reference skeleton; preview level gives the pairing: victim 156 cm ahead, turned 180°) and retargeted onto the UAL rig (world-delta retarget with per-bone A-pose→T-pose alignment) into `ual_finishers.glb`. Basalt *Quarry Drop* = shoulder carry and throw (F11) with rocks and a crater, Ember *Inferno* = lift, backbreaker over the knee, toss into a fire pillar (F12), Vanta *Thousand Cuts* = claw flurry with gold cuts that all open on the launching uppercut (F7). Both fighters play their half time-locked to the attacker's tick (`ClipPlay.at`, smooth `pairClock`), the sim walks both along the recorded ground paths (deterministic table; carried victims raised by the height difference), effects/sounds/slow-mo land on the recorded contact ticks, finisher length per fighter (`finisherLen`). The other five keep their power choreography but the victim now has a reaction track locked to the attacker's beats (`VICTIM_CLIPS`: flinches toward each blade/zap, flung on the line, crushed, flattened) and turns to face the blows; a finisher K.O. lets the victim's last clip play out (`koHold`) |
| 11-29 | **Power saving (phones overheating):** phones/tablets (touch + coarse pointer) draw at most 60 fps — the sim is 60 Hz, so 90/120 Hz screens only multiplied GPU work — and menus draw at 30 fps on every device (not online, not in manual-step tests). Skipped refreshes do nothing; the next frame's dt covers the gap. Adaptive quality reads the display callback gap on capped phones (alternating 11/22 ms gaps at 90 Hz would otherwise look like lag). `__game.pacing()` exposes drawn frames + caps |
| 11-29 | **Perfect guard → paired counters** (fun list #1): guard tapped ≤ 6 ticks before a frontal melee blow lands (on the ground, nothing held) starts a counter: both fighters play a counter pair from the pack (`COUNTERS` per fighter, two each, alternating; `COUNTER_CUT` starts at the parry frame and ends back in stance), states `counter`/`countered` (no physics/collision/hazards/other hits; leaving either releases the partner), blows deal stamina only (`counterStamina` 16 shared), then the attacker staggers (`counterStun` 26). Same paired machinery as the finishers (`runPair` with a `PairRun`, start offset, extra room for bulky bodies). Quick side-on camera cut during the exchange (`FinisherCine.counterShot`, presentation only). CPUs: a guard press only counts as perfect at the difficulty's rate (`perfect` 5/15/35 %, `perfectGuardOk`). How to play mentions it. Archive: the two south columns fade when they hide a fighter (the seeded bout found a fighter hidden behind one: likely the reported 'Archive shelves'). Tests: `ONLY=<text>` runs matching checks only; the camera check prints where long occlusions happen |
| 11-29 | **Second finisher per fighter** (fun list #2): hold the stick away from the opponent as you finish (camera-relative; Tether's line-pull keeps the choice made at the press) → `ALT_FINISHER` (paired mocap from the unused pack finishers: Basalt Landslide Suplex F14, Tether Line Lift F13, Aerin Thunder Kick F1, Shunt Blink Stomp F3, Vanta Pounce F15, Magna Polarity Pin F6, Ember Ash Drop F9, Rift Gate Sweep F4) with the fighter's power on every recorded contact and a signature burst on the decisive one (`altPower`); impact tick = last body-on-floor else strongest blow; generic shots around it (`altShots`); title card shows its name. `finisherData.alt`, `finPair`/`finisherImpact`/`finisherLen(fighter)`. CPUs pick it 40 % of the time. Fighter cards list it ("Finisher 2"). The replay check runs all 16 |
| 11-29 | **Party modifiers** (fun list #3): toggles on the arena screen for local versus / CPU matches (not arcade, online, training, tutorial), saved in `bl.mods`; `Match.mods` (`Mods`, `MOD_LIST` in match.ts): Low gravity (gravity ×0.45), Turbo energy (regen ×3), Big heads (presentation: `SkinnedBody.scaleBone('Head', 1.7)` after each update), Finishers only (health floor 1 in `applyDamage`; finishers and ring-outs still end bouts), Hazard frenzy (`hazardAt(..., rate 2)`: cycles twice as often, same warning/strike lengths), Fast game (frame loop runs ticks 1.25× as fast; sim unchanged). Active ones show small under the HUD centre |
| 11-29 | **Arena breakthroughs** (fun list #4): a launched fighter (> 9 m/s) stopped at the arena's edge (fence, wall or the walled backstop) by a hit while it still has > 30 health crashes through into the next zone (`BREAKTHROUGH` loop: Rooftop → Market → Archive → Lab → Foundry → Construction → Overpass → Rooftop), once per round. `Match.tryBreakthrough` / `stepBreakthrough` (24 ticks: the sim holds, the victim keeps flying out, crash damage 16/14) / `changeArena` (rebuild layout, clear shots/mines, presentation hook `onArenaChange` → `arenaView` camera setup + music + card); the victim drops in from above at its spawn side, the attacker stands at the other. Online-safe: deterministic, and snapshots carry layout + breakthrough so a resync switches zones first. Presentation: screen darkens, then a BREAKTHROUGH card with the zone name and route line (timer starts 2 frames after the switch: the rebuild stalls). Off in training/tutorial; the wall-containment and camera checks turn it off for their own runs |
| 11-29 | **Breakthroughs v2: live, no black screen** (user: stay in the fight, the hitter says a line in a quick cinematic, resume once the victim is up). Arena layouts are cached (`Arena.setLayout` keeps every built layout: static scenery + solids/anchors/bounds/spawns/camera grid) and the zone an arena breaks into is pre-built with its shaders compiled while a match loads / at round intros (`Arena.prewarm`, `prewarmZone` in main; env map + sky per palette cached): the switch takes ~20 ms. Sequence (sim ticks, `BT_*`): the victim flies out through the hole (rest holds, camera inside on the burst) → at 30 the connecting zone: the victim crashes in along the same line (through the far wall with debris, or dropping from above) and the attacker leaps in after them → from 58 a close-up of the attacker with a voiced follow-up line suited to the moment (`BT_LINE_OF`, `BreakCine` in intro.ts, presentation only) while the victim is held down → at 180 the victim gets up and the fight resumes when they're on their feet (inputs locked until then). The old dark overlay/card is gone |
| 11-29 | **Friends: last online** — presence is published *retained* (MQTT retain bit, `Mqtt.pub(..., retain)`; the local test bus emulates it via localStorage), carrying its time; a friend who opens the game later gets our last state at once: an old one = offline since then. `Friend.last` is kept on the device (`bl.friends`), shown under each name (`Friends.lastOnline`: Online now / Last online 5 min ago / 3 h ago / yesterday / N days ago / Not seen online yet). Note: the retained message (name, status, record, time) stays on the public brokers — same data as live presence |
| 11-29 | **Finishers slower and more focused** (user: see exactly how it's done): the whole finisher plays at 72 % speed (`FINISHER_PACE`, fewer ticks per second, presentation only; online keeps real time), shots 15 % closer with half-speed orbits, the screen edges darken (`#fincine .vig`), softer contact flashes in paired sequences |
| 11-29 | **Fighter trials** (roadmap #5): Training → Fighter trials → pick a fighter → ten trials (3-hit chain, perfect guard, grab+throw, their power move, running attack, dash power, charged power, mobility attack, finisher, second finisher; named from their move sheet, prompts name the buttons for the device in use). Runs on the training room like the tutorial (`Trials`: `tutOpts`, `onTick`, the lesson box, pause menu previous/retry/next/all trials). A trial counts when that move lands a hit (`Fighter.landedMove`/`landedSerial`, set in `receiveHit`; `lastStarted` for projectiles/mines). Clearing all ten unlocks the fighter's **Master** colours (new universal scheme `master`, unlocked per fighter in `unlockedAlts`). Shunt's mines trial walks the dummy in. The check clears all 80 |
| 11-29 | Camera: a zero-length frame (dt = 0) made the zoom-rate cap compute 0/0 → NaN camera → NaN clipping planes → three.js threw `firstElem.toArray is not a function` on every frame (intermittent page error in test runs). Guarded, plus a safety net that re-frames a non-finite camera |
| 11-29 | **Survival** (roadmap #6): title → Survival → pick a fighter → endless CPU waves: every opponent a roster fighter (rotating, never yourself), easy (1–2) → normal (3–5) → hard; every 5th wave Basalt Prime (damage resistance 60 % → 40 %, permanent Rage below half health); arenas rotate; health carries over with +20 after each win; one life per wave. Between waves: next opponent/arena and your starting health; on a loss: waves cleared, best per fighter and overall, damage dealt. Fighter select reuses Arcade's one-fighter picking (`survival.picking`). Modifiers are off in Survival |
| 11-30 | **Free-for-all** (roadmap #7, part 1): title → Free-for-all → pick your fighter → arena, lives, CPU level, modifiers → four fighters on one floor (you + 3 CPUs). Foundation: `Match` takes any number of fighters (`defs: CharacterDef[]`, `teams`, per-fighter `lives`/`combo`), `Fighter.opp` is now `match.target(f)` (two fighters: the other one, unchanged; 3+: the nearest active fighter of another team, picked every tick, whoever just hit you counts as closer), body separation for every pair, `spawnFor` (around the deck for 3+). With 3+: a K.O. costs a life and the fighter respawns after 150 ticks (stats kept), out of lives they leave the floor, the last team standing wins (`knockOut`, `respawns`, `eliminated`); the finisher's attacker goes back to fighting instead of `idleLock`; a held / finished victim whose holder moved on is released, and a fighter mid-finisher can't be grabbed (third parties). Breakthroughs off. Four compact panels (`FfaHud`, two each side of the pause button), results list placings. Two-player matches take exactly the old paths |
| 11-30 | **Breakthrough lines voiced** (user: install Piper, unique lines): 3 new lines per fighter (`BREAK` in intro.ts, in character, some naming the opponent), voiced with each fighter's Piper voice + persona treatment → `public/voices/<id>/b<i>[_<opp>].mp3` (72 clips, manifest merged). `breakLine` picks one per breakthrough (match seed + round). The close-up is longer (`BT_UP` 220) and the lips follow the line to its end even as the fight resumes. `tools/voices/gen.py`: `MODE=break`, repo found from the script's location, UTF-8 reads (Windows). Local set-up: `python -m venv venv; venv/Scripts/pip install piper-tts numpy scipy librosa soundfile`, the 8 models from rhasspy/piper-voices into `./models`, ffmpeg on PATH, then `MODE=break venv/Scripts/python <repo>/tools/voices/gen.py` from that folder. Dummy-modes check pinned to a seed (was flaky) |
| 11-30 | **Boot: no title flash** (user: the menu showed without pictures, then Press Start): the game booted with `screen = 'title'`, so any redraw before the models/portraits loaded (resize, phone rotation, a pad connecting) drew the title menu with blank pictures. Now it boots on Press Start in a *Loading…* state (drawn at once; `assetsReady`), Press Start works once everything is in. **Pad cursor** on the practice pause menus (training / trials / tutorial: many buttons) and on the Training and Trials screens; the in-match pause stays a list. Camera/lights: NaN guards for the cinematic focus and the camera target (the shadow box follows it). Tests: page errors now log their stack and the check that was running; the Press Start pad check waits for drawn frames instead of 800 ms (slow headless frames swallowed the release) |
| 11-30 | **Animation polish: measured hit frames.** `CLIP_IMPACT` (when each attack clip lands its blow, used to line the clip up with the hit frame) was estimated by eye. Measured now with `tools/clip-impact.cjs` (the striking limb's peak forward reach — hands, feet for kicks, shin/forearm for knees/elbows, the heel coming down for stomps/axe kicks) and checked on contact strips (`/tools/finpreview.html?clip=NAME&from=&to=`). Biggest corrections: Spin Kick 0.78 → 1.12 s, Axe Kick 0.8 → 1.17, Jump Kick 1.53 → 1.13 (the old value was the landing), Staff Overhead 0.8 → 1.2, Zombie Scratch 0.42 → 0.6, Sword Attack 0.6 → 0.4, Knee 0.47 → 0.62, Sword Spin 1.67 → 1.82; ~25 smaller fixes. `skinned.clipNamed()` exposes a loaded clip to dev tools |
| 11-30 | **Shunt / Tether investigation** (user: is it a damage problem?). Damage-by-move probe over 224 hard CPU bouts (scratch tool, same method as `tools/balance.cjs`, wrapping `receiveHit`/`startMove`). Findings: their per-move numbers match the cast (Shunt's Pulse 9 hp like Basalt's Thunderclap 8; chains deal 0 health for everyone — chain hits only drain stamina). Across the cast, lasting health damage comes from throws (50–85 % of credited damage), props (Magna 50 %), specials and finishers. Shunt and Tether dealt the least (41 and 52 hp per bout vs Basalt 80) because their CPUs (1) spammed jab chains (Shunt 18 jabs a bout; a grab beats a light punch, so they also *took* the most throw damage: 21 and 18 hp a bout), (2) almost never threw (Shunt 2 throws a bout, Basalt 8), and (3) never used their big specials (Phase Lunge and Line Slingshot: 0 attempts — no CPU ever got a running power out; the pending press was lost when the plan changed). Fix (AI only, no numbers): Shunt and Tether throw at close range (55–60 %), Shunt mixes in Phase Lunge, Tether Line Slingshot and a power slam on a snared opponent; `CPU.dashIn()` (committed run-up, then the running power at speed). Result: Shunt 41 → 50 hp dealt per bout, win rate 38 → 41 %; Tether 38 → 39 % (inside the noise of 56 bouts each). Basalt (71–79 %) remains the outlier, almost all of it from throws (8 a bout × 5 hp) |
| 11-30 | **2v2 Tag** (roadmap #7, part 2; `tag.ts`): title → 2v2 Tag → both sides pick their first fighter → arena screen: opponent (CPU team / Player 2), each side's partner (▸ cycles; defaults to someone not already on the floor), CPU level, modifiers. A 4-fighter `Match` with `setTag(true)`: teams 0/1/0/1, `point[team]` = the fighter on the floor, partners benched (`state 'out'`, hidden, skipped by the sim, targeting and the camera). **Guard held + Jump** tags (`Match.tryTag`, read from the point fighter's input inside the sim, so it's deterministic): the partner drops in behind with an invulnerable (40 ticks) diving attack, the outgoing fighter leaves; 240-tick cooldown per side. A benched fighter regains stamina/energy and up to 18 health of what it had when it tagged out (3/s). One life each: a K.O. (or ring-out/finisher) brings the partner in (`respawns`); a side with both out loses. Each side's controls drive its fighter on the floor (`seat = teams[i]` in `simTick`). HUD: the one-on-one bars follow the fighters on the floor (`Match.shown()`), with a partner strip underneath (name, health, TAG ✓ / …). CPU: tags out below 45 health when the partner is 15+ healthier (seeded). Results list both teams. Fight intro off (one-on-one) |
| 11-30 | **Free-for-all: more local players.** Pads 2–4 that are connected when the match starts take seats 2–4 as players (CPUs fill the rest); HUD panels and results say P1…P4 when more than one person plays (`ffaSeatsFor`). Seat 1 keeps keyboard + pad 1 + touch |

## 5. Problems we hit and how they were fixed (don't repeat these)

**Rendering / visuals**
- GTAO screen-space AO produced a dark rectangle on the roof → removed GTAO entirely.
- Outline hull on skinned models became a huge black blob: outline thickness was divided by the armature's
  0.01 scale → use the model's world scale.
- Bump/noise maps on skinned bodies moiré on their UVs → no bump on skinned bodies.
- Facade material with `vertexColors` turned black → `fac.vertexColors = false`.
- Square puddles → CircleGeometry + alphaMap.
- Lighting "blown out" / "blocky": exposure ≈0.98, palettes toned down; auras are soft particle wisps, not
  shells; keep VFX colours saturated (never pure white) under bloom.
- The per-fighter coloured PointLight washed costumes into one colour → intensity 0.6, positioned 1 m out
  and 0.9 m up. Hit flash fully whitened the victim → warm 0.3 emissive for ~2 ticks.
- Pooled sprites (wisps, billows) rendered one frame at their previous owner's scale → set scale/opacity on spawn.
- MegaKit: meshopt-quantised attributes must be converted to float and node matrices baked, or buildings
  render tiny/invisible; the kit's `COLOR_0` wear mask tints everything red → strip it.
- Overpass camera filmed through the truss → `vcam.zLimit`.
- Charge aura saturated to white → fewer, smaller, saturated wisps.

**Gameplay / sim**
- CPU stalled chasing props or with an obstacle between fighters → anti-stall and unstick detours.
- CPU-vs-CPU bouts occasionally hit the 150 s test limit. Root cause found 11-27: `groundAt` treated the deck as floor for any point inside the footprint, so a fighter who fell off a broken edge and drifted back over the footprint while falling was snapped up to y=0, fell again, forever (stuck "air" loop, no ring-out). The deck now only supports things at/above it (`y + step >= 0`). This could also happen to players.
- Taps shorter than one frame were lost → key tap latching (`tapped` set, `endInputRead`).
- Airborne specials were cancelled on landing → add the special to the landing-exempt list in `fighter.ts`.
- `faceOpp` is private in Fighter; outside code must compute yaw itself.

**Animation**
- Mocap (Motifect) clips have long wind-ups that can't be sped up enough → `once()` skips into the clip
  (`startAt`) so the blow lands on the hit frame. Impact times in `CLIP_IMPACT` are estimates.
- `NinjaJump_Idle_Loop` is an in-air pose (fighter floats when idle) → don't use it as an idle.
- Throw clips that need a partner (hip throw, body slam) look wrong solo → dropped.

**UI / input**
- Touch buttons inside a CSS-transformed container: `position: fixed` children become relative to it (the
  pause button moved into the cluster) → keep fixed elements outside transformed parents.
- Portrait-only breakpoints applied to landscape phones → scope with `(orientation: portrait)`.
- A local variable named `screen` shadows `window.screen` in `main.ts` → use `window.screen`.
- `import.meta.env` isn't typed in this project → don't use it (use '' / relative paths).
- Pad cursor jumped back to FIGHT whenever the select screen re-rendered → reset only when the screen key changes.
- Test-harness matches (`__game.start`) must not run the intro (it locks inputs) → `startMatch(false)`;
  `startWithIntro` exists for intro screenshots.

**Audio**
- Audio only starts after a user gesture; `startMusic` before unlock is remembered and starts on the first tap/key.
- Verify audio offline (`renderOffline` → WAV + levels); we can't listen in this environment.

**Characters**
- User wants their OWN characters: borrow parts from asset packs (heads, hair, horns), never swap a whole stock character in. Always send screenshots and wait for approval before committing visual character changes.
- Bulk (`look.bulk`) widens the whole model in X/Z; grafted heads are counter-scaled so faces don't squash.
- Head attachments (`HA`) are authored for a 1.95 m reference head; scale for taller fighters or they look tiny/huge.
- Golem (CC skeleton) model: FBX importer duplicated the skeleton per mesh (merged by name); UDIM tile names were lost in the zip (matched by UV masks); meshopt-quantised bounds aren't metres (measure skinned bounds); inward vertex normals made rim light paint pale blotches (rim uses |N·V| on the smooth normal); forearm roll must be spread over twist bones.
- Rage tap on gamepads: analog triggers are slow to release; a tap that slips into charge must still count.

- Never call `addOutline` inside `traverse()`: the outline mesh is added as a child and gets traversed too (infinite recursion, "Maximum call stack size exceeded"). Outline each mesh when you create it.

**Arenas**
- New wall styles live on `WallSeg` (`style`, `height`): `fence`/`noise` (rooftop/overpass), `safety`, `rail`, `rim`.
- Circular decks: set `SHAPE.circle` (radius) so `inside()` is a disc; `BOUNDS` is the enclosing square and stays valid for clamps.
- Don't put collision on edge dressing (bollards etc.): it stops launched fighters at the edge and blocks ring-outs.
- Watch-less dev servers (`hmr:false`, `watch.ignored`) serve stale modules after edits: restart them with `--force`.
- `renderer.info` resets every frame; read draw calls from a manual `render()` with `autoReset=false` (`__game.renderInfo()`).

- Walled arenas: perimeter = clingable `hut` solid up to the visible wall height + a non-clingable `mast` solid up to 80 m (so wall clings top out at the visible wall, and fliers/launches still can't leave), plus a hard clamp to BOUNDS in `pushOut` (catches tunnelling at launch speed, teleports and Displace) and in the prop sim. Don't rely on the solids alone.
- Indoor roofs/ceilings must not cast shadows (`castShadow` false) or the sun's shadow map darkens the whole floor.
- Never reuse an arena id after removing it without `layoutOr()`: old online peers/links can still send it.

- Look pass: light pools are additive `MeshBasicMaterial` with vertex colours, `fog: false`, `depthWrite: false`, one merged mesh per pool texture — add pools to the lists in `arenalook.ts`, never as separate meshes. Darken an arena with the palette's `hemi`/`sun`, not by darkening textures, and keep `look.key` ≥ 0.9 or fighters sink into the dark.

**Controllers**
- Browsers report GameCube adapters with non-standard button numbers (mapping ''), so a GameCube R press may never reach "power"; that's why Rage "didn't work". Keep `RAW_GC` + the setup screen; analog triggers may be axes that rest at -1 (deflection measured from rest).
- Authored text uses Xbox names; `layoutText()` rewrites them for GameCube at render time. Don't run it over keyboard keys (WASD's "A").

**Voices**
- Piper model files redirect to `us.aws.cdn.hf.co`; the environment must allow it (plus huggingface.co).
- Clip keys must match `pickLine()` in intro.ts: `l<i>`, `l<i>_<opponentId>` for lines with `{o}`, `vs_<opponentId>` for VERSUS lines. Regenerate clips whenever LINES/VERSUS text changes.
- The golem's CC jaw bone has no skin weights in the shipped mesh, so jaws are done in the vertex shader instead (`patchJaw` in skinned.ts): weights from the face profile, rotation in mesh space before skinning. Hinge/axis are converted per mesh (same for its outline, which shares geometry). `jawU` is 0 outside intro lines, so fights are unaffected.
- Kit hair meshes can carry more Head-weighted vertices than the face: exclude hair/eyes when picking the face frame, or the jaw lands in the wrong place.
- Jaw verification shots: freeze the fighter (`f.animate = () => {}`, `skeleton.pose()`) and place `vcam.cam` by hand (`vcam.update = () => {}`); the cinematic camera orbits and clamps height, which made earlier comparisons useless.
- Dark mouths vanish on dark faces (Vanta): use a coloured mouth interior.
- AudioBuffers decode on a throwaway OfflineAudioContext if sound isn't unlocked yet (decode isn't tied to the playing context).

**Menus**
- Inline SVG data URLs used inside a double-quoted `style="..."` attribute must use single quotes in `url('...')`, or the attribute ends early and the backdrop silently vanishes.
- Portrait variants (`portraits.ts`): pose, comic (posterised), face (duotone), profile (duotone) — all rendered once at load; faces need the camera ~1.9× head scale away or they crop to the forehead.
- The Press Start screen is `screen = 'start'`; test hooks (`__game.start`) bypass it.

**Camera**
- The avoid-every-occlusion camera (11-28) re-planned its pose every frame (detours, slides, emergency vantage
  points, aim snaps) and was jittery: on b87c630 yaw-rate p95 74–231 °/s (max ~10,700 °/s), single-frame position
  jumps of 13–35 m and 172–376 sudden direction reversals per 7-arena bout set. The reference game anchors the
  camera to one side of each arena, moves it lazily and *cuts away* what's in the way instead of dodging it. Now:
  yaw/pitch fixed (0 °/s), max step 0.53–0.65 m/frame, 1–4 reversals, framing kept by dolly + field of view. Don't
  add per-frame repositioning back; if something blocks the view, cut or fade it.
- The first cutaway (a plane moving with the nearer fighter) sliced buildings open next to the fighters every
  frame; a plane fixed at the near deck edge, perpendicular to the view, removes the near walls and near ceilings
  and never moves during play.
- Switching between two safe rectangles moved the lens shift and, mid-glide, made the needed distance jump (30 m
  spikes, tiny fighters): one fixed rectangle per input mode.
- `damp` without an overshoot guard pushed the field of view past its cap.
- Named exclusions in the camera check (framing only): cinematics; fighters out / below the deck; teleport (state
  `teleport` or > 3 m in one tick) + 0.5 s; the size test only while one fighter is airborne > 4 m or the pair is
  > 12 m apart. Occlusion counts when it lasts >= 1 s (a pillar passing in front is fine, like the reference).
- The occlusion sweep said 0 failures while players lost the fighters off screen (11-28, Foundry top-down shot): it
  only ray-cast for *obstruction*, never projected the fighters into the actual view. The camera's own "framed"
  test was a 42° cone around the view axis, which ignored the 57° vertical field of view, the phone's wide aspect,
  the HUD and the touch buttons, so near-overhead fallbacks counted as framed. Measured with the new framing metric
  (phone 844×390, both bodies inside the safe area, pitch ≤ 60°, each fighter ≥ 4 % of the height) on the 7 arenas
  × zoom 70/100/140 + wall pins/bounces: posed sweep 629 framing failures / 1,661 poses and seeded bouts 1,233 /
  4,428 sampled frames before → 0 / 1,650 and 0 / 4,424 after (occlusion: 1.4 % of posed checks, 0.4 % of bout
  frames, mostly fighters bounced against a wall at head height or under the Market shelter). Always test
  framing by projecting the fighters through the real camera, at a phone aspect, not with an angle cone.
- Named framing exclusions in the check (by state, not a percentage): cinematics (one subject on purpose), fighters
  out / fallen below the deck, and the *size* test only while one fighter is airborne > 4 m or the pair is > 20 m
  apart (both still must be fully on screen).
- `pose()` wrote into `camPos` while reading `camPos.y` for the height: the final camera height differed from the
  candidate that had been checked. Read the fitted height once (`baseY`).
- A fighter pressed against a wall (or two under the Market shelter) has their head inside solid cells: sight
  lines from heads/focus may start 1.6 m out (`march(a, b, skip)`), and a framed-only tier keeps them on screen when
  nothing can see them unobstructed.
- "Camera goes inside a building / can't see the map" (11-28): the camera only fitted its distance to the fighters
  (up to 28 m × zoom) and knew nothing about geometry, so near deck edges, with a launched fighter, or following one
  falling off the map it backed into the surrounding buildings (inside them you see their interior rooms), behind
  parapets/girders or into container stacks. Measured with `tests/camsweep.js` on the 5 arenas of the time × 3
  zooms: 60 failing poses (inside / fighter hidden / near plane grazing) and 86 failing checks in real CPU bouts →
  0 and 0 after the fix. On the 7 current arenas (11-28): never inside geometry or grazing it; a fighter hidden in
  0.9 % of posed checks (11/~1,250: launches near ceilings, a few Foundry/Archive spots) and 0.9 % of sampled bout
  frames (37/~4,100: mostly Lab fighters standing inside the wall consoles, Market corners). Rooftop, Overpass and
  Foundry bouts 0. Known gap: fighters in exactly opposite corners of the Archive hall can't both be framed from
  inside the room; the camera shows the hall until they close in.
  Rules: new static scenery is collided automatically if it's opaque and in `arena.static`;
  see-through things must be `transparent`/`alphaTest` (or a fadeable) or the camera will avoid them; moving scenery
  must not live in `arena.static` (the grid is baked once per layout).
- Fallbacks that pulled the camera straight toward the focus (hip height) left it on the floor in the middle of
  the fight in small walled rooms; the last resort now slides toward a pivot above the action. The march may only
  skip solid cells right at its start (0.8 m): skipping 2 m let a ray that began against a wall pass through it and
  the camera ended up outside the walled arenas.
- Lab (and a few Market corners): fighters can walk ~1 m into the wall consoles / shop fronts, which have no
  `fixedSolids`; no camera can show a fighter inside scenery. Fix in the map (add solids), not the camera.
- The sweep must only use positions a fighter can occupy (not inside `fixedSolids`, below `arena.ceiling`, no
  falls on enclosed arenas) or it reports false failures.
- The grid build is 0.2–0.8 s on a desktop core, seconds on a phone: never build it synchronously at match start
  (time-sliced from the frame loop; tests call `arena.camCollider()` to finish it).
- Offline the stick basis follows the camera's actual view (detours rotate it). The `__game.start` test hook finishes
  the grid synchronously: when it completed mid-test, the first run's camera differed from the next one's and the
  determinism check failed (online is unaffected: it uses the fixed `CANON` basis).
- Fighters were too small on phones (12–14 % of screen height): the framing fitted both bodies into a rectangle left of the touch buttons (wasting the empty top-right), the 0.4 s look-ahead points kept widening the field of view to its cap, and `minDist` 11 m held the camera back even when the fighters were close → L-shaped safe area, look-ahead 0.18 s / 1.5 m, base FOV 48°, `minDist` 7 m. Tightening then exposed two edges: a power grapple hoists the victim above the frame (→ anticipation point 2.6 m above a grabbed fighter) and the closer camera stepped > 1 m in one frame (→ 0.9 m/frame clamp). When measuring, check with `curl` that the dev-server port serves your worktree: other agents' servers on nearby ports gave numbers from someone else's code.

**Online / determinism**
- Online "screen froze on start for a long time" (11-28). Measured with `tools/online-e2e.cjs` + `?netdebug`, not
  guessed: (1) the arena screen rendered live previews of all 5 arenas; each one's shaders compiled on the main
  thread (`checkMaterialsReady` 3–17 s per arena on a software GPU, seconds on phones), so the host's FIGHT tap
  waited ~17 s and the guest handled `start` ~6 s late; (2) the match's first frame compiled ~70 new shader
  programs (fighters' body shaders, lights, shadows, post) synchronously, while the intro clock was already running
  on the other machine; (3) intro length differed per side (voices on/off, clip download) and a player who skipped
  waited for the other's whole intro with no feedback; (4) `start`/`ready` were sent once over QoS-0 MQTT — a lost
  one froze the start forever. Fixes: shipped previews, `loading` phase with `compileAsync` warm-up and a
  `loaded` handshake, synced intro timing + 2 s grace cut, reliable ordered control messages, visible overlay with
  Retry/Leave. Build itself was only ~150–350 ms.
- Lockstep input delay was fixed at start (≤ 6 ticks = 100 ms); at 300 ms RTT the game ran at ~50 % speed with
  constant micro-stalls. Delay now adapts per side (2–10) — safe because each side only schedules its own inputs.
- Don't send heartbeats/inputs through the reliable channel (`send`); they use `sendRaw`/`sendFast`.
- Gameplay used `Math.random` (AI, hit side, finisher teleports, prop models/debris) and projectile origins used the
  *animated* hand bone, so two machines diverged. Fixed: `srand()` everywhere in sim code, `handSim()` for origins.
- Online stick input was camera-relative and each side's camera differs → fighters drifted. Fixed: both sides
  convert to the canonical frame (`toCanonical`) and set `match.camBasis = CANON`.
- Intro lines were picked with `Math.random` → different voice clips per side. Fixed: picked with an Rng seeded from the match seed.
- Old Lockstep handlers stayed subscribed after a rematch → double inputs. `NetLink.on` returns an unsubscribe; `Lockstep.dispose()`.
- The public brokers (broker.emqx.io, broker.hivemq.com, test.mosquitto.org) and crustrush.metered.live are blocked
  (403) from the cloud sandbox → test with `?net=local` (BroadcastChannel between tabs of one browser).
- Two swiftshader tabs in the sandbox can show multi-second RTT → heartbeat dropped the link. Timeout is 20 s;
  tests pass `?nettimeout=120000`.
- Under heavy sandbox load the page can take ~2 min to finish "LOADING FIGHTERS…"; `checks.cjs` waits up to 240 s for boot.
- Another agent rewrote the shared vite config file mid-test → use your own config/port per agent.

**Layout**
- Reserve zones for art and text. Never let art (poses, logos, slashes) overlap text or buttons: give the art its own box (`.half .art`) and let it shrink (object-fit: contain) instead of overlapping.
- Wide/short boxes with `object-fit: cover` crop to a strip: keep thumbnails square and frame the render itself (face renders aim at the Head bone + ~0.11 m, the face centre).
- Check spacing at very wide desktop sizes too (the user plays at ~2000×920); a block-level logo with an absolutely positioned slash spans the whole column.

**Victory cinematic**
- The follow-up is derived from the same seeded `pickLine` choice as the intro (`victoryLine`), so online both sides hear the same payoff. Keep `pickLine`'s RNG consumption unchanged or the keys stop matching.
- `VictoryCine` only runs for matches started with their intro (`matchCine`); test matches (`__game.start`) go straight to results. It never touches match state.
- Esc during a match opens pause: skip cinematics in scripts with a click, not Escape.

**Select screen**
- The select `.half` panels each span the full width and are clipped diagonally, so position art/info with that in mind (percentages are of the full width).

**Touch**
- Touch buttons send the same actions as a pad (attack/jump/grab/guard/mobility/power); combos are built from those (SPECIAL = power+attack, FINISH = power+grab, RECOVER = mobility+power). Contextual buttons must only appear when the action will work (e.g. RECOVER needs launch t > 6 and energy), or the tap is wasted.
- Test touch with CDP `Input.dispatchTouchEvent` (multi-touch with ids) in a manual-stepped match; `page.touchscreen.tap` can't hold or multi-touch.
- Portrait renders: reset `RIM_COLOR` to neutral while rendering (the arena palette's blue rim tinted the golem lavender) and restore it after.

**Portrait framing**
- `SkinnedBody.headTurn` (portrait-only) turns the head on top of the clip before the golem retarget; head angle in world ≈ body yaw + headTurn.yaw. Check shots on a large contact sheet (`faces` map) — raised arms in the pose can block a 3/4 angle (Magna), so orbit to the other side.

**Image quality**
- EffectComposer needs its own multisampled render target; the canvas `antialias` flag does nothing once post-processing is on.
- Never let adaptive quality push pixelRatio below 1 (CSS pixels): that is what made phones look fuzzy.

**Process**
- Background agents editing files while tests run make Vite hot-reload the page mid-test → failures that say
  "Execution context was destroyed" / "T is not defined" are not real; re-run when files are quiet, or test in
  a git worktree on another port (`git worktree add`, copy only your files, symlink node_modules, vite on 5174).
- Don't commit while another agent is mid-edit in the same files (it can ship a broken build to production);
  commit your own files only after verifying them on top of HEAD in a worktree.
- YouTube is blocked by the network policy; the user supplied the video file instead.
- The user declined an API-key credential prompt once; don't re-ask for that.

**Arena previews / title**
- Previews are captured with `drawImage(renderer.domElement)` right after `composer.render()` in the same task (no preserveDrawingBuffer needed); do it at the start of `frame()` so the normal render overwrites it. Turn off the motion-blur pass and the flash uniform for the capture, and swap `renderPass.camera` back afterwards.
- `.pill > *` is inline-block, so a leading space inside a child span collapses ("Xboxbuttons") — use `&nbsp;`.
- Title busts once used a `%`-height `<img>` inside skewed/counter-skewed boxes with a translate animation; on iPhone, after opening in portrait or rotating, the art came out huge and offset. Now: unskewed boxes clipped with `clip-path`, art as a cover background, plus a re-render on resize. Don't go back to skew + `<img>` for this band.
- Bust headroom is measured from the render (`topRow`) and corrected by moving the camera, so new fighters with horns/spikes get the same gap automatically.
- The user prefers the flat busts on black; keep decoration to the menu gap (hazy red city). Regenerate `title-city.jpg` by rendering a skyline view from an arena and red-toning it (see the change log); don't put textures behind the panels again.
- The BREAKLINE logo looked blurred on iPhone: a CSS `filter` (drop-shadow) on gradient-clipped text (`background-clip: text`) is rasterised at low resolution by WebKit. The shadow is now a separate plain-text copy (`.ch-sh`) behind the gradient text (`.ch-tx`); never put `filter` on clipped text.
- The top-left "☝ SELECT" was the touch device prompt; touch needs no button hint, so `prompts()` returns nothing for touch.
- Don't show the controller cursor on list menus (title / pause / results): the user wants the highlighted item stepped with the D-pad / stick there. The cursor is for 2D screens only (fighter select, arena select, settings/how-to, online).
- Online, the pause button did nothing: pause isn't in the synced input bits (`encodeRaw` only packs the 6 actions), so `simTick`'s pause check never fired. Pause is read in `sample()` and synced with its own `pause` message. Back on the online select screen used to close the room straight away (one stray B press = disconnected).
- Screenshot scripts that use `setManual(true)` freeze the VFX clock: one-shot effects (e.g. the Rage activation burst) stay on screen and look like a permanent orb. Switch back to `setManual(false)` before judging effects.
- Screen tints must be done in the post grade shader, not with CSS `mix-blend-mode` over the canvas: the HUD layer is its own stacking context, so `multiply`/`screen` blend with nothing and just lay a milky colour over the game.
- Decoration in the walled arenas had no collision (Lab wall consoles/corner pillars, Market bus shelter): fighters stood inside it and the camera could not see them. Anything a fighter can reach in an arena needs a `cover()`/`fixedSolids` entry, not just a mesh.
- Aerin's Flight Dash had no energy cost, turns gravity off while active and could be started again from the air: mashing it flew forever and re-hit the opponent before their stun ended. All mobility attacks now go through `Fighter.mobilityAttack()` (energy + cooldown); don't call `startMove(mobilityAtk)` directly.

**Training / tutorial**
- The fighter's input buffer rewrites `input.b[x].pressed` when a buffered press replays, so reading the player's input after `match.update` showed phantom presses: the input display records in `beforeSim()` (after the trackers, before the fighters update).
- Pad activity is only noted by the frame loop after the ticks ran, so the first pad press was labelled with the previous device: `recordInput` checks `padActivity()` itself.
- The tutorial prompt / training band sit below the HUD bars, where the camera used to frame the fighters: the overlay sets `vcam.safeTop` from its own bottom edge every frame (0.66 = normal), so fighters are framed below it. Reset it to 0.66 when leaving.
- In the room a finisher/ring-out would reach `resultReady` and show results; `afterTick` restarts the bout 100 ticks after the end instead. Training tests must leave `forced[1]` null, or the dummy never acts.
- The Enter that leaves Press Start was still latched (`tapped`) on the next frame, so the title menu clicked its focused item at once: the first-launch offer was accepted without ever being seen (the e2e test caught it). `startPressed` now sets `navCooldown`, and offer answers within 0.5 s of it appearing are ignored (pads go through `padListNav`, which has no cooldown).
- Real-time bots that poll `forced` from a timer see whole frames, not ticks (a slow software-GL frame runs up to 6 ticks), so taps became holds and chains failed. `tests/tutorial-e2e.cjs` puts a getter on `forced[0]` that computes each tick's input from the live state.
- `padListNav` isn't polled on Press Start, so its previous-confirm state was stale: the A held from Press Start read as a fresh press on the first title frame and clicked the focused item (keyboard was already covered by `navCooldown`). The list-menu pad confirm now also waits for `navCooldown`. Pad checks in `checks.cjs` must run first, while the page is still on Press Start.
**Arcade / unlocks / stats (11-29)**
- Alt colours must never change a gameplay field: `skinDef` returns a *shallow* copy of the CharacterDef with only `look`/`adorn` replaced (moves, sizes, stats stay the very same objects/values — `m === this.def.moves.chain[0]` comparisons in fighter.ts rely on that). `FIGHTER_SKIP` already keeps `def` out of snapshots/checksums. The boss is the one exception (bigger/heavier def) and only exists offline. Checked by "Alt colours are visual only" (identical checksums with and without alts).
- Accessory recolouring runs inside the wrapped `adorn`, *before* Fighter caches `baseEmissive` for the hit flash; recolouring after construction would make the flash restore the old colours. Skip the body/joint materials (already coloured through the look) or they get transformed twice.
- Boss damage resistance first compared health between the end of one tick and the end of the next, so a script (or anything) that edited health between ticks was "resisted" too: the e2e driver could never lower the boss and the fight ran out the clock. `beforeTick`/`afterTick` now bracket `match.update`, so only damage dealt inside the tick is reduced.
- `ArcadeRun.last` kept the previous fight's result while the next fight was running (a timed-out boss fight read as "won"): reset it when a fight starts.
- Tapping the fighter that is already previewed locks it in (double-tap = confirm). In Arcade the player's default fighter is previewed on entry, so one tap goes straight to the ladder: scripts must check the screen instead of pressing Lock in a fixed number of times (`lockUntil` in tests/arcade-e2e.cjs).
- A Hard clear also completes the Titan Slayer challenge (Molten for everyone) — expected unlock lists must include it.
- On the loaded software-GL sandbox Playwright mouse clicks often time out (actionability waits for stable frames that take seconds). `tests/arcade-e2e.cjs` marks the element, tries a real mouse click, and only if the same node is still there falls back to a DOM click on it (never both). Use `?nopost` and dpr 1 there; the full ladder takes ~1 h of real time.
- `BOUNDS` is rewritten per arena by `Arena.setLayout` (Lab 15×11, Archive 16×11, …). Never read it at module load (`const HW = BOUNDS.hw` at the top of a file): the first hazards draft did, and the Lab zap was centred 3 m away from the coil. Read it when the code runs. Hazard spots also must not sit under props (the Market taxi parked on a vent: nobody could stand there).
- Only `stFly` respected `arena.ceiling`; swings, jumps, launches and wall climbing ignored it, and Tether's mid-air LB swing hung a virtual anchor 9 m above *wherever she was*, so LB → A (+8 m/s) → LB climbed without limit (56 m in the 11 m Lab, through its ceiling). Cap height in physics (and anywhere code moves `pos.y` directly, e.g. `stCling`), and give repeatable air mobility a per-airtime budget.
- Real-time Playwright on SwiftShader runs ~12 fps on the user's PC (15 s = ~190 ticks), too slow for timing-based input tests. Headless Chromium can use the real GPU there: launch args `--use-angle=d3d11 --enable-gpu --ignore-gpu-blocklist` (~60 fps).
- Status effects that a repeatable move re-applies need an immunity window, or the move chains into a lock: Tether's snare (55-tick root, ~27-tick refire) re-snared a snared fighter; raging (unlimited energy) made it endless. Check any new root/stun special with a 'spam it while raging' probe.
- `Fighter.reset()` runs every round of a multi-life match and wipes `stats`: anything shown at match end must be copied out first (`Match.lifeStats` in `nextRound`).
- Matchmaking over a lossy pub/sub relay: one-shot offers/declines get lost and pairs waited for long timeouts (first version: up to 23 s with 30 % loss). Repeat each offer until acked, announce leaving the queue, give up on a silent partner after seconds, and re-offer to someone already seen instead of waiting for their next announcement; keep 'avoid' windows short (the other player may be the only one left).
- Run screenshot scripts from the scratchpad folder: relative output paths written from the repo root land in the repo (a stray `shots/` folder).

**Combat feel / CPU (11-29)**
- Slow-mo must never touch the sim: it only scales how many fixed ticks the offline frame loop runs per second (and the animation dt). Online the lockstep paces ticks, so `Feel.timeScale` is forced to 1 there. Verified by a check that runs a scripted finisher once manually without feel and once in the real-time frame loop with slow-mo: identical per-tick checksums.
- The white flash decayed before it was ever drawn when frames were slow (sim tick → `feel.update` → render in the same frame): the flash now skips its first decay step so one frame is fully white.
- CPU plans are re-thought every reaction delay (8–13 ticks on hard), so a timed press later than that in a plan never fired (Vanta's sprint-slash and Ember's Searing Hook did nothing, and changing them changed no numbers). Long sequences set `commit: true`.
- A CPU `press` of a button still held by the previous plan was silently dropped (e.g. take-off after a plan that held LB). Presses now release for one tick and fire on the next.
- In flight a fresh LB press *ends* the flight: flight plans must not hold LB (Aerin kept dropping out of the air); her dive leaves flight on purpose and uses LB+X from the air.
- Aerin ran dry quickly (flight 5/s, bolts 12) and stood on the ground: she now charges (32/s) whenever there's room.
- The anti-stall rule (nothing landed for 10 s → play generically) kicked in for kiting styles almost at once; personalities now give way only after 15 s.
- Two evasive personalities (Aerin kiting vs Shunt blinking out) made Lab bouts run 100–165 s (generic CPU: 14–51 s on the same seeds), past the check's 150 s limit, and Shunt's two-jab "quick pair" did almost no lasting damage (jabs hit stamina only; the launcher ender does health). Shunt now finishes the chain and blinks out while they're down; Aerin's flights are short raids (land after ~3.3 s, stay on foot 2.5 s), she only kites right after a dive and recharges only with real room (< 25 energy, > 7 m); styles loosen after 40 s (half) and 60 s (10 %). Seeded sweep, 30 seeds: Aerin vs Shunt Lab 43–113 s. `cpu.styleOn = false` turns a personality off (tests: with both off, bout lengths equal the old CPU exactly).
- Two stalls the personalities exposed (40-seed sweeps): (1) a fighter yanked by a ranged line-grab stayed in `yanked` forever when the puller was interrupted mid-pull (nothing released it) — `yanked` now lets go as soon as the puller is no longer in `lineGrab` (a real sim bug, players could hit it too); (2) two CPUs both carrying props walked into each other forever (`carry-close` with nothing to throw at < 3 m) — they now back off or throw point-blank.
- Frame intervals are locked to the display refresh (16.7 ms at 60 Hz however fast the device): "step quality back up when frames are fast" must look at the frame's own work time, not the interval. The old adaptive quality only ever stepped down, counted menu frames, and forgot everything per session.
- Same bug class as Press Start: a press that switches screens can be read again by the next screen's edge-triggered input in the same frame. Opening pause from a fight now consumes the press (`endInputRead`) and sets `navCooldown` (before: every other Esc/Start opened and instantly closed pause).
- Checks that `await import('/src/x.ts')` get a *second copy* of a module once x.ts (or anything it imports) was edited while the dev server ran: the app then loads it as `/src/x.ts?t=…`. Settings flipped in the test's copy don't reach the game (the rumble check saw vibration still on). Restart the dev server after editing files and before running `checks.cjs`.
- Balance: Basalt's win rate didn't drop when his durability was cut, because ~90 % of his damage came from grabs/throws (grab reach adds the grabber's body radius; throws are unblockable, beat light punches and can't be escaped). Log damage *by move* in CPU bouts (wrap `receiveHit`/`startMove` on the Fighter prototype) before tuning stats.
- Counting combos only while the victim is in hitstun misses chains played at a human pace: test presentation counters with realistic input spacing (15-25 ticks between presses), not just frame-perfect mashing.
- CPU-vs-CPU win rates mix fighter strength with how each CPU personality plays (e.g. Basalt's CPU attempts ~3× the grabs, Aerin's spammed a weak air kick): once stat changes move a fighter only a few points per round, look at the AI and at damage-by-move before tuning more numbers.
- Cinematic shot heights are relative to the focus point: a "low angle" needs a negative `h` and a focus point above the subject (the camera floor is 1.5 m). The first Basalt shot sat at the victim's height and made him look like he was standing.
- Finisher choreography is sim code: any position change must be deterministic (a `Math.random` shudder in Magna's finisher desynced; the replay check caught it). Effects may stay random. Victims held overhead need `heldTilt` (else the standing hit clip hangs upright in the air).
- The finisher beat (feel.ts) already draws a full white frame; extra `screenFlash`/big explosions at the same moment left a grey veil for a second under slow-mo. Keep finisher `screenFlash` ≈ 0.2.
- A time-locked clip (timescale 0, time set each frame) started with `crossFadeTo(..., warp=true)` gets a NaN time (the warp rescales a zero timescale) and the body falls into a garbage pose: crossfade without warp for `at` clips.
- `fx.fireball` also sets a 0.55 screen flash + motion blur: calling it every few ticks (a rising fire column) holds a grey veil over the whole frame. Use `vfx.flameLick` for sustained fire.
- Screenshot tools run from the repo root write relative paths into the repo (`fin/`): run them from the scratchpad.
- AI randomness (`srand`) is part of the seeded bouts the camera check replays: adding a roll to the AI changes those bouts and can surface camera cases elsewhere (it found the Archive column).
- A UI timer started inside a sim step that rebuilds an arena expires before the next frame is drawn (the rebuild and first-frame shader compiles stall): start presentation timers on a later drawn frame.
- Clearing a fighter's `move` while it stays in the `attack` state crashes its next tick (`m.startup` of null): put it back to neutral first (breakthrough attacker).
- Rebuilding an arena mid-fight stalls (build + PMREM env + shader compiles): cache layouts and pre-build the next zone instead of hiding the stall behind a fade.
- CPU bouts use fresh random seeds, so rare events (a breakthrough into an open zone) appear in some runs only: checks about one arena's rules must switch breakthroughs off.
- `firstElem.toArray is not a function` from three.js = a NaN in a uniform array; clipping planes go through the camera matrix, so a NaN camera shows up as this. Look for divisions by `dt` (frames can have dt = 0).
- Stopping a background `npx vite` task can leave the node child running on the port: stop the process listening on 5173 before restarting.
- Per-fighter arrays sized for two (HUD panels, grab markers) break with 3+ fighters: index-guard them (free-for-all).
- States meant for the end of a one-on-one (`idleLock` after a finisher) freeze a fighter forever when the match goes on (free-for-all): check `match.multi`.
- `tools/voices/gen.py` read intro.ts with the platform encoding: on Windows (cp1252) the curly quotes crashed it. Open text files as UTF-8.
- The initial `screen` value is what any early redraw shows: keep it on the loading screen until assets are in.
- `firstElem.toArray` page error is intermittent (seen in a few full runs): page errors now print the check and stack; if it shows again, follow that.

- CPUs never got a running power out (`dashPending` was lost when the plan changed before it fired): use `CPU.dashIn()` (a committed plan) for any running RT+X.
- `CLIP_IMPACT` estimates by eye were off by up to 0.4 s (some were the wind-up's peak or the landing): measure with `tools/clip-impact.cjs` and confirm on a contact strip.
- Editing a module while a long Playwright probe runs on the dev server reloads the page and kills the probe: keep `src/` untouched until it finishes (write patches to the scratchpad first).

- The checks run on software GL at ~1 fps: anything that depends on the frame loop (HUD, menus) must wait for drawn frames (`requestAnimationFrame` ×3), not milliseconds.

## 6. Open items / ideas
- Balance: Basalt still wins ~71–79 % of CPU bouts (target 40–60 %), nearly all from throws (8 a bout); Ember ~61 %. Shunt/Tether ~40 % after their CPU fix (11-30). Next lever: Basalt's throw rate or throw damage. Re-measure with `node tools/balance.cjs --rr 10` + `python tools/balance-report.py`; for damage by move, wrap `Fighter.receiveHit`/`startMove` (see the 11-30 Shunt/Tether row).
- Commit the faces work once its job finishes; re-run the full test suite.
- Overpass triangle count roughly doubled with the MegaKit; watch low-end phones.
- iPhone Safari doesn't allow fullscreen/orientation lock; the rotate prompt covers it.

## 7. Online play (architecture, protocol, rules)

**Transport (`net.ts`).** No server of our own. Each room has two MQTT inbox topics on three public brokers
(`breakline/v1/r/<CODE>/h` for the host, `/g` for the guest); every message is published to all brokers and
de-duplicated by id. Over that relay the peers exchange SDP/ICE and open WebRTC data channels (`c` reliable,
`f` unordered no-retransmit), using Google/Cloudflare STUN plus Metered TURN (`TURN_URL`, Crust Rush's app).
If WebRTC fails the game keeps playing over the relay (slower). `NetLink`: `hello`→`welcome` (a third peer gets
`full`), `hb`/`hbr` heartbeat every 1 s (RTT for the ping display), link lost after 20 s, `bye` on leave.

**Reliable control channel.** `NetLink.send` wraps every control message as `{k:'R', r:seq, d}`; the receiver
delivers in order exactly once and replies with a cumulative ack `{k:'A', a}`; unacked messages are re-sent every
max(300 ms, 1.5×RTT) over the relay (and the direct channel if open). `sendRaw` (heartbeat, acks) and `sendFast`
(inputs, own redundancy) bypass it.

**Lobby (`OnlineSession`).** Host picks P1 and the arena/lives, guest picks P2. Messages: `pick` {pick, locked},
`cfg` {arena, lives}, `start` {seed, p1, p2, arena, lives, delay} (host, when it presses FIGHT on the arena screen — `go()`, both must be locked), `ready` (intro done or
skipped), `rematch`. The fight starts only when both are `ready`: `match.restart(seed)` + `setLives`, then Lockstep.

**Netcode (`Lockstep`).** Deterministic input lockstep at 60 Hz. Input per tick = `[mx*100, my*100, buttons]`
(quantised the same on both sides, in the canonical stick frame). Local input is scheduled `delay` ticks ahead
(starts at `delayFor(rtt)` = 2–6, then `adaptDelay` keeps it at one-way RTT + 2 ticks, 2–10); every packet carries the last 30 unacked inputs (redundancy, so loss costs nothing).
A tick is simulated only when both inputs are known; otherwise the game stalls ("waiting…" after 0.5 s) —
it never guesses, so it can't desync from missing input. The host sends a checksum (`ck`) every 60 ticks; on a
mismatch the guest asks (`rs`), the host sends a snapshot (`sn`), the guest applies it and re-simulates from its
input history (240 ticks).

**Determinism rules (breaking these desyncs online play):**
- Never call `Math.random()` in gameplay code (fighter, match, ai, arena props, anything that changes sim state).
  Use `srand()` from `rng.ts`. Visual-only randomness (fx, vfx, audio, camera shake) stays on `Math.random`.
- Gameplay positions must not come from animated bones: use `fighter.handSim()`, not `hand()`, for spawns.
- The sim must not depend on frame rate or render state; it advances only via `simTick` at fixed 60 Hz.
- The intro is cosmetic; anything it does must not change sim state. Only `restart(seed)` starts the fight.
- New sim state that matters must be covered by `checksum()` and survive `snapshot()` (reflection over fighter
  fields; props only if counts match; walls via damage).
- `tests/checks.cjs` "Determinism" runs every arena × 1200 CPU-vs-CPU ticks twice with different animation cadence
  and compares checksums — run it after any gameplay change.

**Match start sequence (11-28).** Host FIGHT → `start` {cfg} → each side `phase='loading'`: builds the match
without intro, the frame loop stops drawing the scene (`sceneWarm`), `renderer.compileAsync` + one frame behind the
"Loading arena…" overlay + voice manifest → `loaded` {seed} → when both loaded: `phase='intro'`, both intros start
(same length on both machines: shot lengths from the voice manifest even with voices off) → `ready` {seed} → both
ready: `restart(seed)`, Lockstep, `phase='fight'`. If the opponent is ready and we're still in the intro, ours is
cut after `INTRO_GRACE_MS` (2 s) and a "press any button to skip" hint shows. `Online.wait` drives the `#netwait`
overlay (loading / waiting for opponent / inputs late) with Retry (re-sends start/loaded/ready, all idempotent and
seed-tagged) and Leave after 10 s. Typical start on a fast connection: FIGHT → fight ≈ intro length (~9.6 s), or
~0.5 s plus 2 s grace when someone skips.

**Testing online locally.** `?net=local` swaps MQTT/WebRTC for a BroadcastChannel (two tabs of the same browser),
`?rtc` re-enables WebRTC on top of it, `?nettimeout=ms` changes the drop timeout, `?room=CODE` auto-joins,
`?netlag=ms` (one-way, ±25 % jitter) and `?netloss=0.1` impair the local bus, `?norender` skips drawing the scene
(netcode tests without a GPU), `?netdebug` shows the state/log overlay and attributes long frames (LoAF).
`tools/online-e2e.cjs` drives two pages through host → join → lock → arena → FIGHT → fight and prints the timeline:
`--lag 150 --loss 0.1 --throttle 4` (guest CPU ×4 via CDP), `--skip A|B`, `--rtc 1`, `--norender 1`, `--rematch 1`
(host-only KO forces a desync → snapshot resync → rematch → guest leaves). Measured 11-28 (all 0 desyncs):
150 ms/10 % loss/guest ×4 CPU: both first ticks within 0.2 s, ~full speed; 30 % loss: `start`/`ready` re-sent, fine;
host skips: guest's intro cut 2 s later; direct WebRTC: 0 retransmits. Software-GPU caveat: in this sandbox every new
draw state compiles on first use (warm-up 15–20 s, intro at ~1/5 speed), which real GPUs don't do.

