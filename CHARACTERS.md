# New fighters: designs for roster expansion (8 → 16)

Status: **design**. Nothing below is in the game yet. Each fighter is original (names checked against well-known
games and comics; nothing borrowed). Every design fills a gap in the current eight:

| Current | Role | Recovery |
|---|---|---|
| Basalt | Heavy grappler | Ground |
| Tether | Line-swing speedster | Swing |
| Aerin Volt | Flying zoner | Flight |
| Shunt | Teleport mixups | Teleport |
| Vanta | Claw rushdown, bleed | Ground |
| Magna | Magnet prop thrower | Flight |
| Ember | Fire bruiser, burn | Ground |
| Rift | Portal trickster | Teleport |

Gaps: an ice/space-control zoner, a guard/counter tank, a glider, a bruiser who heals, a rhythm/combo fighter,
a trap setter, a gadget fighter with a deployable, and a pure-speed illusionist.

Each section lists: concept and look, the move set in the game's schema (chain ×3, rising/diving air attacks,
mobility attack LB+X, power RT+X, air power, counter, running attack, running power, charged power), the one new
mechanic it needs, recovery, CPU personality, finishers (the four unused paired clips F2/F5/F8/F10 go to the first
four, the rest reuse existing pairs with new staging), voice, a story hook, and build cost.

---

## 1. RIME — "The Cold Front"
**Concept.** A climate engineer whose suit leaks winter. Calm, precise, controls space.
**Look.** Female mannequin, frost-white painted body with pale-blue joints that glow; crystalline shoulder plates
and a visor (adorn kit); breath fog particles. Alts: Glacier (deep blue), Thaw (grey-green).
**Style.** Measured kicks (M_FrontKick, M_SideKick, M_Teep), palm strikes.
**Moves.**
- Chain: palm, palm, rising front kick (launcher).
- Power RT+X: **Frost Lance**, a straight ice projectile; on hit applies *Chill*.
- Air power: Hail Burst, three ice shards downward.
- Mobility LB+X: Ice Slide, a low sliding kick that leaves a short ice strip.
- Running power: Glacier Ram, a shoulder charge behind an ice shield (blocks projectiles while active).
- Charged power: **Frozen Wall**, raises an ice wall prop in front (blocks movement and shots, 3 hits to break).
- Counter: Shatter Palm.
**New mechanic.** *Chill* status: −35 % move speed and +4 startup frames for 3 s (blue frost VFX). Ice walls are
temporary props (`arena.addTempProp`), so they work with the existing prop physics, cover and wall-break code.
**Recovery.** Ground, plus an ice ramp: off the edge, LB builds a short ice slope that kicks her back up once.
**CPU.** "Zone and freeze": keeps mid-range, lances, walls off approaches, slides in after a Chill lands.
**Finishers.** F2 (paired), "Flash Freeze": freezes the victim solid, then shatters the block with a palm.
Alt: "Avalanche Drop" (reuse F9 staging, ice VFX).
**Voice.** en_GB female, cool reverb, light crystalline shimmer.
**Story hook.** The breach is melting the city's winters; she wants the cold back where it belongs.
**Build cost.** Medium (Chill status, temp prop wall).

## 2. PAVISE — "The Standing Wall"
**Concept.** A retired riot officer with a tower shield made from a city bus door. Patient, a punisher.
**Look.** Male mannequin, bulk 1.15, navy armour paint, a big rectangular shield prop on the left forearm,
riot helmet head kit. Alts: Riot Orange, Chrome.
**Style.** Shield bashes (Shield_OneShot, Shield_Dash), short hooks.
**Moves.**
- Chain: hook, shield jab, shield uppercut (launcher).
- Power: **Shield Charge**, a long armoured rush that pushes the opponent toward walls/edges.
- Mobility: Shield Hop, a short jump that lands as a shield stomp (small quake).
- Running power: Bus-Door Slam, an overhead shield slam.
- Charged power: **Bulwark Stance**, held: walk forward guarding at full speed; projectiles are reflected.
- Counter: Shield Parry, the widest perfect-guard window in the cast (10 frames instead of 6).
**New mechanic.** *Guard-walk*: guarding while moving, with frontal reflect of projectiles (Magna's Repulse code is
the template). Weakness: slow, no air game, guard breaks to grabs.
**Recovery.** Ground (heavy, like Basalt).
**CPU.** "Turtle and punish": guard-walks in, parries, punishes whiffs with Shield Charge into walls.
**Finishers.** F5, "Riot Control": a shield pin then a two-handed slam. Alt: "Barricade" (reuse F11 staging).
**Voice.** en_US male, gravel, a radio-crackle filter.
**Story hook.** He kept the peace on these roofs for twenty years; the circuit broke it.
**Build cost.** Medium (guard-walk state, reflect).

## 3. WREN — "Rooftop Glider"
**Concept.** A courier who rides the updrafts between towers on a fabric wing-suit. Cocky, playful.
**Look.** Female mannequin, slim, mustard and charcoal paint, wing-suit membranes between arms and body (adorn),
goggles. Alts: Dusk, Pigeon Grey.
**Style.** Acrobatic kicks (M_JumpFrontKick, M_SpinKick, M_HighKick).
**Moves.**
- Chain: jab, spin heel, flip kick (launcher).
- Air rise / dive: Updraft Kick / **Talon Dive** (a steep dive kick that bounces her back up on hit).
- Mobility: Wall Kick, off any wall or crate she rebounds with a kick.
- Power: Gust Fan, a short-range wind push (sets up ring-outs, no damage).
- Air power: Feather Darts, a fan of three light projectiles.
- Running power: Slipstream, a low dash that passes through the opponent and hits from behind.
**New mechanic.** *Glide*: hold Jump in the air to fall slowly and steer (Aerin's flight without the climb).
Wall kicks need a wall-contact query (walls and props already have colliders).
**Recovery.** Glide.
**CPU.** "Hit from above": stays airborne, dives, wall-kicks off the fence.
**Finishers.** F8, "Updraft": a throw high into the air, then a dive kick down through them. Alt: reuse F1 staging.
**Voice.** en_US female, bright, slight wind whoosh on line ends.
**Story hook.** Delivering a package to the top of the Foundry: nobody told her what's inside.
**Build cost.** Medium (glide, wall-kick query).

## 4. MIRE — "The Bog"
**Concept.** A sewer maintenance worker fused with the swamp under the old canal. Slow, heavy, surprisingly kind.
**Look.** Golem-style body (Basalt's replacement-body path) in mud browns and moss greens, dripping particle trail,
reeds growing from the shoulders. Alts: Peat, Toxic.
**Style.** Heavy swings (Sword_Attack, M_BodyPunch), body slams.
**Moves.**
- Chain: slap, slap, mud uppercut (launcher).
- Power: **Sludge Grab**, a long mud tendril that pulls the opponent in (like Tether's yank, slower, longer).
- Mobility: Sink, which dives into the floor and comes up a few metres ahead (brief invulnerability).
- Running power: Mudslide, a belly slide that knocks down.
- Charged power: **Bog Pool**, a mud puddle that slows anyone in it except Mire, who heals in it (2 hp/s).
- Counter: Swallow, which engulfs and spits the attacker out.
**New mechanic.** *Ground zones*: a puddle area with per-fighter effects (heal/slow). Hazards.ts already applies
area effects by tick; this adds a player-made one.
**Recovery.** Ground, plus a mud tendril grab on the ledge (short).
**CPU.** "Swamp the floor": lays pools, fights inside them, pulls opponents in.
**Finishers.** F10, "Undertow": drags the victim under the floor and spits them out. Alt: reuse F14 staging.
**Voice.** en_US male, very deep, wet low-pass gurgle.
**Story hook.** The breach is boiling the canal; he's going up to cool it, gently if possible.
**Build cost.** Medium-high (golem body variant, zones).

## 5. CADENCE — "The Breakbeat"
**Concept.** A street dancer who fights to the arena music. Flashy, all momentum.
**Look.** Male mannequin, lean, hoodie and track-pants paint in neon magenta/teal, headphones adorn, a glowing
beat ring on the floor under Cadence's feet when in rhythm. Alts: Vinyl (black/gold), Daylight.
**Style.** Capoeira-style kicks (M_MTRoundhouse, M_HeelKick, M_AnkleSweep), handstand kicks.
**Moves.**
- Chain: five hits instead of three (light), ending in a handstand spin (launcher).
- Power: Drop Spin, a low sweeping breakdance spin.
- Mobility: Moonslide, a backward glide that dodges and repositions.
- Running power: Windmill, a rotating kick flurry.
- Charged power: **Bass Drop**, a stomp shockwave whose size grows with the Groove meter.
**New mechanic.** *Groove*: hits that land on the music's beat (the audio engine already knows the tempo) fill a
Groove meter: +10 % damage per level, up to 3; missing a beat or getting hit drops a level. The beat is taken from
the sim tick (fixed BPM per arena track), not audio time, so it stays deterministic online.
**Recovery.** Ground.
**CPU.** "Keeps the rhythm": strings long chains on beat, dodges with Moonslide.
**Finishers.** Reuse F3 staging, "Last Track": a combo to a stage-dive slam. Alt: reuse F12 staging.
**Voice.** en_GB male, energetic, a faint beat sidechain.
**Story hook.** The circuit's music stops at the Foundry; Cadence wants to hear what's playing up there.
**Build cost.** Medium (Groove meter, beat clock).

## 6. SIGIL — "The Trapwright"
**Concept.** A scholar of the old city's sigils: lines drawn on the roof that bite. Quiet, smug.
**Look.** Female mannequin, long coat paint in ink-black with gold glyph patterns, floating glyph rings around the
hands, hood head kit. Alts: Vellum (cream), Blood Ink.
**Style.** Spell casting (Spell_Simple_Shoot), short staff strikes (M_StaffSweep, M_StaffOverhead).
**Moves.**
- Chain: staff jab, staff sweep, staff overhead (launcher).
- Power: **Snare Sigil**, which draws a glyph on the floor (up to 3); stepping on one roots the opponent for 1 s.
- Air power: Falling Glyph, a sigil dropped from above.
- Mobility: **Glyph Step**, which teleports to her nearest sigil (consumes it).
- Charged power: Detonate, which blows up every sigil (damage + launch in each).
- Counter: Ward, a short barrier that freezes the attacker.
**New mechanic.** *Placed traps*: persistent sim objects owned by a fighter (like Shunt's mines, which already
exist — Sigil reuses that system with root instead of damage).
**Recovery.** Teleport to a sigil (or a short float if none).
**CPU.** "Spider": seeds the floor with sigils, baits the opponent across them, detonates.
**Finishers.** Reuse F4 staging, "Binding Circle": roots the victim in a ring of glyphs, then detonates.
Alt: reuse F13 staging.
**Voice.** en_GB female, close and dry, a whisper double.
**Story hook.** The Breakline is the biggest sigil she's ever seen, and someone drew it on purpose.
**Build cost.** Low-medium (mine system reuse).

## 7. WINCH — "The Tinkerer"
**Concept.** A crane mechanic who built a hover drone out of scrap. Fidgety, inventive.
**Look.** Male mannequin, overalls in hazard yellow with grease stains, tool belt and welding goggles; a small
hover drone (prop model) follows at shoulder height. Alts: Rust, Clean-room White.
**Style.** Wrench swings (Sword_Regular_A/B/C), kicks.
**Moves.**
- Chain: wrench, wrench, wrench uppercut (launcher).
- Power: **Drone Shot**, the drone fires a bolt from where it hovers.
- Mobility: Grapple Hook, a short hook to props or ledges (pulls Winch to them).
- Running power: Spark Slide, a slide that leaves a short electric trail.
- Charged power: **Drone Strike**, the drone dives at the opponent and explodes (it rebuilds in 6 s).
- Counter: Shock Wrench.
**New mechanic.** *Companion drone*: a sim entity that follows Winch, can be hit (stun, 6 s rebuild) and attacks
on command. Built on the projectile/prop code, deterministic.
**Recovery.** Drone lift: the drone grabs him and flies him a short way back.
**CPU.** "Two-on-one": keeps the drone in the opponent's face, attacks when they turn to it.
**Finishers.** Reuse F6 staging, "Full Service": drone pins, wrench uppercut, drone dive.
Alt: reuse F15 staging.
**Voice.** en_US male, quick, a little radio buzz.
**Story hook.** He keeps the Foundry cranes running and knows exactly what the core did to them.
**Build cost.** High (companion entity).

## 8. LUMEN — "The Afterimage"
**Concept.** A courier of light who moves so fast she leaves copies of herself. Serene, untouchable.
**Look.** Female mannequin, white and gold paint with a translucent glow shell (emissive), light trails, a halo-like
ring adorn. Alts: Eclipse (black/violet), Prism (iridescent).
**Style.** Very fast jabs and roundhouses (Punch_Jab, M_Roundhouse_R, M_Cross_L).
**Moves.**
- Chain: four very fast jabs into a flash kick (launcher), the lowest damage per hit in the cast.
- Power: **Flash**, a burst of light that briefly blinds (the opponent's camera view stays, their fighter is
  stunned 20 ticks if facing her).
- Mobility: **Lightstep**, an instant dash that leaves an afterimage decoy for 1 s (CPUs and projectiles target it).
- Running power: Prism Rush, a multi-hit dash through.
- Charged power: Mirror Hall, three afterimages that each strike once.
**New mechanic.** *Afterimages*: short-lived decoy fighters (visual copies with a hitbox; `match.target` prefers
them for CPUs).
**Recovery.** Lightstep in the air (one).
**CPU.** "Untouchable": dodges constantly, punishes with fast strings.
**Finishers.** Reuse F7 staging, "Exposure": a blinding flash then a strike from every afterimage at once.
Alt: reuse F11 staging.
**Voice.** en_GB female, airy, slight chorus.
**Story hook.** Light doesn't escape the core; she wants to know why.
**Build cost.** Medium-high (decoys and targeting).

---

## Engine work shared by the new eight

1. **Roster of 16 on every screen:** fighter select strip (two rows on phones), title band panels, How to play,
   rewards, trials, the Arcade ladder (still 6 fights + boss, picked from 15), story table (`story.ts`: 16
   premises; the six fights per ladder are written per opponent, so new pairs need new exchanges), versus lines,
   breakthrough lines, voices.
2. **Status effects:** Chill (slow), Root, and Blind join Burn and Bleed (status VFX, HUD icons).
3. **Placed objects:** temp walls, floor zones, sigils, the drone, afterimages, built on the prop/mine/projectile
   code so they are in snapshots and checksums (online-safe).
4. **New recovery types:** glide and ice ramp (the others reuse ground/teleport/flight).
5. **Looks:** painted mannequins + adorn kits (the existing pipeline), one more golem-path body for Mire,
   portraits (rendered automatically).
6. **Balance:** each new fighter goes through `tools/balance.cjs` + the damage-by-move probe before shipping.

## Build order (two fighters per step, each step tested and shipped on its own)

1. **Sigil + Rime**: the cheapest new mechanics (mine reuse, slow status, temp walls). Also does the shared 16-slot
   UI work.
2. **Pavise + Cadence**: guard-walk/reflect, the Groove beat clock.
3. **Wren + Mire**: glide, wall kicks, floor zones, the golem-body variant.
4. **Lumen + Winch**: afterimages and the companion drone (the two biggest systems).

Each fighter: about one session (moves, look, CPU, finishers, voice lines, story lines, trials, tests).
