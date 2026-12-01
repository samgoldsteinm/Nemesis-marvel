# New fighters: designs for roster expansion (8 → 16)

Status: **all eight are in the game** (11-30). Changes from these designs: Rime's Frozen Wall became Permafrost (an ice burst) until temporary walls exist; Lumen's afterimages are a light trail and the Mirror Hall strikes rather than decoys that CPUs target; Winch's drone lift is a long ledge recovery. Each fighter is original (names checked against well-known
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

Gaps: an ice/space-control zoner, a regenerating berserker, a glider, a size-shifter, an elastic fighter, a sound
blaster, a gadget fighter with a deployable, and a pure-speed illusionist. (11-30: Mire, Cadence and Sigil were
dropped; their slots now take classic superpower types — size-shifting, elasticity, sound — as inspiration, with
original names, looks and colours.)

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

## 2. HACKLE — "The Old Wound"
**Concept.** A drifter who can't stay hurt: his body heals fast and grew a bone blade along each forearm. Short
temper, relentless close-range pressure. (11-30: replaces Pavise, the shield officer.)
**Look.** Kit body (male), long dark hair and beard, torn olive work shirt, dark trousers, buckled boots; an ivory
bone blade along the outside of each forearm with a glowing split where it comes out; leather harness, dog-tag,
claw-mark scars on the left arm. Alts: Bloodied (rust), Winter (grey fur collar).
**Style.** Wild hooks and slashes, low lunges (M_Punch combos, Sword_Attack slashes on the blades).
**Moves.**
- Chain: slash, back-slash, rising double slash (launcher).
- Power RT+X: **Rip Lunge**, a fast forward lunge with both blades; applies a short *Bleed*.
- Air power: Drop Gash, a diving slash that bounces him back up on hit.
- Mobility LB+X: Pounce, a low leap that grabs onto a wall or the opponent.
- Running power: Shoulder Gore, a charging tackle into a knockdown.
- Charged power: **Berserk**, 4 s of faster chains, no flinch from light hits, double regeneration.
- Counter: Bone Catch, blocks with crossed blades and slashes back.
**New mechanic.** *Regeneration*: after 2 s without taking damage he heals 1 % per second (up to the grey
"recoverable" part of his health bar only), so pressure on him has to be continuous. Rage fills faster when he's hurt.
**Recovery.** Ground, plus a wall-climb: Pounce can grab a ledge once per air trip.
**CPU.** "Never back off": stays in his opponent's face, uses Berserk when below half health.
**Finishers.** F5, "Old Wound": pins with one blade, uppercuts with the other. Alt: "Gristle" (reuse F11 staging).
**Voice.** en_US male, low and rough, growls on effort.
**Story hook.** He doesn't remember most of the years he's been alive; the breach is the first thing that felt familiar.
**Build cost.** Medium (regeneration, Berserk timer; Bleed already exists).

## 3. WREN — "Rooftop Glider"
**Concept.** A courier who rides the updrafts between towers on a fabric wing-suit. Cocky, playful.
**Look.** Kit body (female), slim, long hair, hot-pink hood and wing-suit panels on charcoal (pink so she reads apart from Winch's yellow),
courier bag. Alts: Dusk, Pigeon Grey.
**Style.** Acrobatic kicks (M_JumpFrontKick, M_SpinKick, M_HighKick).
**Moves.**
- Chain: jab, spin heel, flip kick (launcher).
- Air rise / dive: Updraft Kick / **Talon Dive** (a steep dive kick that bounces her back up on hit).
- Mobility: Wall Kick, off any wall or crate she rebounds with a kick.
- Power: Storm Lash, a long lightning bolt from her hand (shocks the first one in line for about a second; 2.5 s between bolts). Guarding raises glowing shield sigils on both hands.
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

## 4. QUANTA — "Full Scale"
**Power archetype.** Size-shifting: grows to a giant for a moment, shrinks to slip past attacks.
**Concept.** A particle physicist who can push and pull the space inside their own body. Precise, a little smug,
loves the look on people's faces at full size.
**Look.** Male mannequin, sleek lab suit in white and deep teal, glowing teal scaling rings on the wrists, belt and
collar that pulse when the size changes, a slim visor. Alts: Redshift (crimson/charcoal), Blueprint (navy/white).
**Style.** Clean boxing (Punch_Jab, M_Cross_R, M_Uppercut) plus giant stomps (M_Stomp) and body slams.
**Moves.**
- Chain: jab, cross, uppercut (launcher).
- Power RT+X: **Titan Fist**, grows to double size for one punch (huge reach, heavy knockback), then back.
- Air power: **Giant Drop**, grows mid-air and crashes down (shockwave on landing).
- Mobility LB+X: **Shrink Slip**, shrinks to a quarter size for half a second (attacks pass over), then pops
  back up with an uppercut.
- Running power: Growth Charge, grows while running into a shoulder charge that tramples.
- Charged power: **Full Scale**, stays giant for 4 s: slower, heavier, every hit knocks down, can't be thrown.
- Counter: Scale Snap, a shrink-dodge into a full-size punch.
**New mechanic.** *Size*: a per-fighter scale (0.4×–2.2×) that scales the rig, hitbox, reach, weight and speed.
The sim already reads radius/height from the def, so size becomes a multiplier on those.
**Recovery.** Ground, plus a mid-air grow that stretches a hand back to the ledge.
**CPU.** "Big and small": shrinks under attacks, grows to punish, saves Full Scale for corners.
**Finishers.** F2 (paired), "Pocket Universe": shrinks the opponent, flicks them, regrows them mid-air into a giant
punch. Alt: "Footnote", a giant stomp (reuse F9 staging).
**Voice.** en_US male, quick and dry; pitch drops when giant, rises when small.
**Story hook.** The Foundry core is the densest thing in the city. Quanta wants to measure it, from very close.
**Build cost.** Medium-high (scaling the rig and hitboxes live, camera framing for a giant).

## 5. COIL — "The Long Reach"
**Power archetype.** Elastic body: stretching limbs, slingshots, bouncing.
**Concept.** A circus contortionist whose body stopped having limits after an accident in the old chemical yards.
Playful, unpredictable, impossible to pin down.
**Look.** Male mannequin, lean, bright orange and charcoal bodysuit with ribbed rubbery bands at the joints,
fingerless gloves, a showman's sash. Alts: Lime (lime/black), Ringmaster (red/gold).
**Style.** Whip-like punches and kicks (Melee_Hook, M_SpinKick, M_FrontKick) with stretched limbs.
**Moves.**
- Chain: stretch jab (long reach), stretch hook, coiled uppercut (launcher).
- Power: **Long Arm**, a punch that stretches across half the arena.
- Air power: Drill Spin, spins like a corkscrew downward.
- Mobility: **Slingshot**, plants the feet, stretches back and fires forward, through the opponent.
- Running power: Bounce Ball, curls into a ball and bounces off walls and opponents.
- Charged power: **Wrap Up**, wraps around the opponent and squeezes (a ranged grab with stamina drain).
- Counter: Rubber Rebound, the blow sinks in and bounces back at the attacker.
**New mechanic.** *Stretch*: limb bones scaled along their length while a move is active (a bone-length
multiplier on the skinned rig), with the hitbox following the hand/foot. Wall bounce on Bounce Ball reuses the
wall-impact code.
**Recovery.** Stretch-grab: an arm stretches to the nearest ledge or prop and pulls Coil back.
**CPU.** "Keep away and snap": pokes from outside normal range, slingshots in on a whiff.
**Finishers.** F5, "Wrapped": wraps the opponent, spins them up like a top, and flings them. Alt: reuse F14 staging.
**Voice.** en_GB male, bouncy, a springy wobble on vowels.
**Story hook.** The chemical yards sit on the Breakline; Coil wants to know what the crack did to him.
**Build cost.** Medium (stretch scaling; reach hitboxes).

## 6. DECIBEL — "The Wall of Sound"
**Power archetype.** Sound: sonic blasts, shockwaves, a scream that stuns.
**Concept.** A punk singer whose voice blew out a stadium's speakers and kept going. Loud, theatrical, fearless.
**Look.** Female mannequin, ripped leather jacket in black with violet and acid-green, a glowing throat
amplifier collar, speaker-cone shoulder pads that pulse with each blast, spiked hair. Alts: Feedback (white/red),
Bassline (indigo/gold).
**Style.** Rough street fighting (Melee_Hook, M_Knee, M_Elbow) and big shouting poses (Spell_Simple_Shoot).
**Moves.**
- Chain: hook, knee, mic-stand swing (launcher).
- Power: **Sonic Cone**, a short cone blast that pushes back and breaks guard stamina.
- Air power: Drop the Bass, a downward shockwave ring.
- Mobility: **Feedback Dash**, rides a sound wave forward (passes through projectiles).
- Running power: Stage Dive, a leaping body slam.
- Charged power: **Banshee Scream**, a wide wave that stuns everyone in front for 1 s and shatters props.
- Counter: Mic Drop, an overhead strike.
**New mechanic.** *Stun cone*: a cone hit volume (not a ball projectile) that stuns, plus a visible sound-ring VFX.
Breaks props and weakened walls in its path (hazard code).
**Recovery.** Ground, plus a downward blast that bounces her back up once.
**CPU.** "Crowd control": keeps mid range, cones people off ledges, screams when they're cornered.
**Finishers.** F8, "Encore": a point-blank scream that launches, then a stage-dive slam. Alt: reuse F12 staging.
**Voice.** en_US female, raspy, with a light distortion and a shout reverb.
**Story hook.** The Breakline hums at a frequency only she can hear. She's going to sing back.
**Build cost.** Medium (cone volume, stun, prop shatter).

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
2. **Status effects:** Chill (slow), Stun-cone and Blind join Burn and Bleed (status VFX, HUD icons).
3. **Placed objects and body changes:** temp ice walls, the drone, afterimages (on the prop/projectile code, in
   snapshots and checksums), live size scaling (Quanta) and limb stretching (Coil).
4. **New recovery types:** glide and ice ramp (the others reuse ground/teleport/flight).
5. **Looks:** painted mannequins + adorn kits (the existing pipeline), portraits (rendered automatically).
6. **Balance:** each new fighter goes through `tools/balance.cjs` + the damage-by-move probe before shipping.

## Build order (two fighters per step, each step tested and shipped on its own)

1. **Rime + Hackle**: Chill status and temp ice walls; regeneration and the Berserk timer. Also does the shared 16-slot UI work.
2. **Wren + Decibel**: glide and wall kicks; the stun cone.
3. **Quanta + Coil**: live size scaling and limb stretching (both touch the rig and hitboxes).
4. **Lumen + Winch**: afterimages and the companion drone (the two biggest systems).

Each fighter: about one session (moves, look, CPU, finishers, voice lines, story lines, trials, tests).
