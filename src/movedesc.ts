// Short descriptions for the move list (How to play → Fighters), keyed by fighter id and the move-list input text in
// characters.ts `sheet.moves`. Energy costs are not written here: the move list reads them from the move data
// (`moveCost`), so they stay correct after balance changes.
import type { CharacterDef } from './characters';
import { TUNING } from './fighter';

const GRAB_PUMMEL = 'While holding someone: up to three knees (small damage each, keeps them held). Y or a short wait throws. A quick Y from them breaks free.';

export const MOVE_DESC: Record<string, Record<string, string>> = {
  basalt: {
    'X X X': 'Slow but heavy three-hit chain; the last hit launches.',
    'X (running)': 'A clothesline on the run that knocks them down.',
    'RT+X': 'A clap that sends a shockwave cone ahead and launches.',
    'RT+X (running)': 'Charging tackle that ploughs through fences. Light hits can\'t stop it.',
    'Hold RT+X': 'His biggest hit: a quake around him that launches everyone nearby and breaks fences. Light hits can\'t stop it.',
    'RT+X (air)': 'Drops straight down and shakes the ground where he lands.',
    'LB+X': 'Short shoulder charge that launches.',
    'RT+Y': 'Lifts them overhead and drives them into the floor.',
    'Grab, X': GRAB_PUMMEL,
  },
  tether: {
    'X X X': 'Quick kicks; the spinning finisher launches upward.',
    'X (running)': 'A low slide that trips them up.',
    'RT+X': 'A web bolt: roots them in place for a moment (once, then they\'re briefly immune).',
    'RT+X (running)': 'Fires a line, yanks herself in and kicks hard.',
    'Hold RT+X': 'Three snare bolts in a fan: hard to dodge at mid range.',
    'LB+X': 'A kick from the end of a swing line; works off walls too.',
    'Y (range)': 'Shoots a line to pull a far-away opponent or small object to her.',
    'RT+Y': 'Spins them on the line and flings them where you aim: a ring-out near an edge.',
    'Grab, X': GRAB_PUMMEL,
  },
  aerin: {
    'X X X': 'Fast strikes; every third hit she lands adds a static shock (longer stun, extra stamina drain).',
    'X (running)': 'A spinning kick on the run.',
    'RT+X': 'A quick, cheap lightning bolt: chip damage from range.',
    'RT+X (running)': 'Flies through them in a burst of lightning; launches.',
    'Hold RT+X': 'A heavy bolt that hits hard and launches.',
    'LB': 'Take off and fly. A rises, B sinks, LB again lands. Drains energy while flying.',
    'LB+X': 'A diving rush while flying; has a short cooldown.',
    'RT+Y': 'Carries them up into the sky and spikes them down.',
    'Grab, X': GRAB_PUMMEL,
  },
  shunt: {
    'X X X': 'Blade cuts; the sweeping last slash launches.',
    'X (running)': 'An elbow that blinks him through a step.',
    'RT+X': 'A blast all around him that launches anyone close.',
    'RT+X (running)': 'Blinks behind them and strikes.',
    'Hold RT+X': 'Drops three proximity mines that blow up when someone walks over them.',
    'LB + dir / LB': 'Teleport: a hop in the direction you hold, or behind the opponent.',
    'LB+X': 'Teleports next to them and strikes.',
    'RT+Y': 'Teleports them away. Near an edge, straight off it.',
    'Grab, X': GRAB_PUMMEL,
  },
  vanta: {
    'X X X X': 'The fastest chain: four quick hits; the heel-kick finisher launches and makes them bleed (stamina drains).',
    'X (running)': 'A slash on the run.',
    'RT+X': 'A flurry of claw swipes; makes them bleed.',
    'RT+X (running)': 'Dashes through them as a shadow; launches and makes them bleed.',
    'Hold RT+X': 'Phases through them three times, cutting each time; makes them bleed.',
    'LB+X': 'A leaping pounce that launches; has a short cooldown.',
    'RT+Y': 'Pins them, rakes them and kicks them away; long bleed.',
    'Grab, X': GRAB_PUMMEL,
  },
  magna: {
    'X X X': 'Solid magnetic strikes; the uppercut launches.',
    'X (running)': 'A heavy elbow on the run.',
    'RT+X': 'Fires metal shards: chip damage from range.',
    'RT+X (running)': 'Charges in, wrapped in a magnetic field; launches.',
    'Hold RT+X': 'Drags them in with a magnetic pull, then blasts them away.',
    'Y (range)': 'Pulls a far-away opponent, or any object up to a car, straight to her.',
    'LB': 'Take off and fly. Drains energy while flying.',
    'RT+Y': 'Crushes them in a magnetic field and hurls them.',
    'Grab, X': GRAB_PUMMEL,
  },
  ember: {
    'X X X': 'Strong boxing chain; the uppercut launches.',
    'X (running)': 'A burning hook on the run.',
    'RT+X': 'A fireball that explodes on contact and sets them burning.',
    'RT+X (running)': 'Rushes in wreathed in flame; launches and burns.',
    'Hold RT+X': 'The ground erupts around him: launches and burns everyone nearby.',
    'RT+X (air)': 'Crashes down like a meteor: shakes the ground where he lands and burns.',
    'LB+X': 'A flaming shoulder charge.',
    'RT+Y': 'Suplexes them into a pillar of fire; long burn.',
    'Passive': 'Burning drains stamina and a little health over time. Below half health Ember hits 25 % harder.',
  },
  rift: {
    'X X X': 'Kicks; the axe kick launches.',
    'X (running)': 'An elbow through a small portal.',
    'RT+X': 'Swaps places with the opponent. Use it to put them where you were standing, near an edge.',
    'RT+X (running)': 'Punches through a portal behind them, from range, and pulls them toward her.',
    'Hold RT+X': 'Three portals open around them and fire.',
    'LB + dir / LB': 'Portal hop in the direction you hold, or step behind the opponent.',
    'LB+X': 'Steps through a portal and kicks.',
    'RT+Y': 'Drops them through a portal from high above.',
    'Grab, X': GRAB_PUMMEL,
  },
  rime: {
    'X X X': 'Two quick palm strikes and a rising front kick that launches.',
    'X (running)': 'A skating kick on the run.',
    'RT+X': 'A fast ice javelin: lasting damage, and it Chills them (35 % slower for 3 s). Deflectable by a super block.',
    'RT+X (air)': 'Three ice shards in a fan; each one Chills.',
    'RT+X (running)': 'A shoulder charge behind a shield of ice; launches and Chills.',
    'Hold RT+X': 'Ice bursts out of the floor all around her; launches and Chills everyone close.',
    'LB+X': 'A low slide that sweeps them off their feet; has a short cooldown.',
    'RT+Y': 'Freezes them in a block where they stand, then shatters it; leaves them Chilled.',
    'Passive': 'Chilled fighters move and run 35 % slower.',
  },
  hackle: {
    'X X X': 'Slash, back-slash, then a rising double slash that launches and makes them bleed.',
    'X (running)': 'A slash on the run.',
    'RT+X': 'A lunge with both blades; launches and makes them bleed.',
    'RT+X (air)': 'Drops blades-first onto them.',
    'RT+X (running)': 'A charging shoulder tackle that knocks them down and breaks walls.',
    'Hold RT+X': 'A roar that knocks back anyone close, then 4 s of Berserk: faster recovery, light hits don\'t stop him, he moves faster and heals twice as fast.',
    'LB+X': 'A low leap onto them that launches; has a short cooldown.',
    'RT+Y': 'Pins them, cuts four times and uppercuts them away; long bleed.',
    'Passive': 'Two seconds after he was last hit he heals back 40 % of the lasting damage he took (up to 30).',
  },
  wren: {
    'X X X': 'A jab, a spinning heel and a flip kick that launches.',
    'X (running)': 'A low skimming kick on the run.',
    'RT+X': 'A gust of wind that blows them back hard. No damage: use it to push them toward an open edge.',
    'RT+X (air)': 'Three light darts in a fan.',
    'RT+X (running)': 'A low dash that slices through them and launches.',
    'Hold RT+X': 'A spinning kick that rides an updraft and launches them high.',
    'Air ↓ attack': 'A steep dive kick; on a hit she bounces back up into the air.',
    'LB+X': 'A flying kick (on the ground or in the air) that launches; has a short cooldown.',
    'Hold A (air)': 'Glide: fall slowly and steer faster. Her recovery (LB+RT when launched) flaps up and glides home.',
    'RT+Y': 'Carries them up into the sky and spikes them down.',
  },
  decibel: {
    'X X X': 'A hook, a knee and a mic-stand swing that launches.',
    'X (running)': 'A shoulder shove on the run.',
    'RT+X': 'A cone of sound in front of her (about 4.5 m): shoves everyone in it back; blocking it still drains stamina.',
    'RT+X (air)': 'Slams down and sends a shockwave ring across the floor.',
    'RT+X (running)': 'A leaping body slam that launches.',
    'Hold RT+X': 'A wide scream (about 7 m): stuns everyone in front for a second and shatters light and medium props.',
    'LB+X': 'Rides a sound wave forward into a launching shove; has a short cooldown.',
    'RT+Y': 'Holds them by the collar, screams in their face, then blasts them away.',
    'Passive': 'Blocking her sound attacks still costs stamina.',
  },
  quanta: {
    'X X X': 'Jab, cross and an uppercut that launches.',
    'X (running)': 'A jab on the run.',
    'RT+X': 'Grows to double size for one punch: about twice the reach, breaks walls, launches.',
    'RT+X (air)': 'Grows in mid-air and crashes down with a shockwave.',
    'RT+X (running)': 'Grows into a trampling shoulder charge.',
    'Hold RT+X': 'Full Scale: giant for 4 s: slower, barely moves when hit, every hit knocks down, can\'t be grabbed.',
    'LB+X': 'Shrinks to a quarter size (attacks pass over him), then pops up with an uppercut; has a short cooldown.',
    'RT+Y': 'Grows with them held overhead and slams them into the floor.',
    'Passive': 'While giant: every hit knocks down and he can\'t be grabbed or thrown.',
  },
  coil: {
    'X X X': 'A stretched jab and hook that reach past normal range, then a coiled uppercut that launches.',
    'X (running)': 'A whip-like stretched kick on the run.',
    'RT+X': 'A punch that stretches about 4 m across the floor (it misses up close).',
    'RT+X (air)': 'Spins down like a drill.',
    'RT+X (running)': 'Curls into a ball and bounces through them; launches.',
    'Hold RT+X': 'Wrap Up: his arms shoot out 5 m; anyone in front gets wrapped and squeezed.',
    'LB+X': 'Stretches back and fires himself forward through them; has a short cooldown.',
    'RT+Y': 'Wraps them up, squeezes (stamina drains), spins them and flings them where you aim.',
    'Passive': 'His ledge recovery reaches twice as far: an arm stretches back to the edge.',
  },
  winch: {
    'X X X': 'Wrench, wrench and a wrench uppercut that launches.',
    'X (running)': 'A wrench swing on the run.',
    'RT+X': 'The drone fires a bolt from wherever it hovers (from his hand while the drone is down).',
    'RT+X (running)': 'A low slide that launches.',
    'Hold RT+X': 'Drone Strike: the drone dives at them and explodes; it rebuilds in 6 s.',
    'LB+X': 'Fires a hook and pulls himself through them; has a short cooldown.',
    'RT+Y': 'The drone pins them with zaps, then a wrench uppercut launches them.',
    'Passive': 'The drone lifts him back from a launch (his ledge recovery reaches twice as far). Hit the drone to knock it out for 6 s.',
  },
  lumen: {
    'X X X X X': 'Four very fast jabs into a flash kick that launches; the lowest damage per hit in the cast.',
    'X (running)': 'A light kick on the run.',
    'RT+X': 'A burst of light: if they are facing her within about 6 m, they are stunned for half a second.',
    'RT+X (running)': 'A multi-hit dash straight through them.',
    'Hold RT+X': 'Mirror Hall: afterimages cut through them three times, the last one launches.',
    'LB+X': 'Lightstep: an instant 4 m dash (toward the stick) that leaves an afterimage; untouchable for a moment, then a kick.',
    'RT+Y': 'Opens a light gate under them and drops them from the sky.',
    'Passive': 'Lightstep makes her untouchable for a moment.',
  },
};

/** Energy cost shown next to a move-list entry (from the move data), or '' when it's free. */
export function moveCost(def: CharacterDef, input: string): string {
  const m = def.moves;
  const e = (n?: number) => (n ? `${n} energy` : '');
  switch (input) {
    case 'RT+X': return e(m.power.energy);
    case 'RT+X (running)': return e(m.dashPower.energy);
    case 'Hold RT+X': return e(m.chargePower.energy);
    case 'RT+X (air)': return e(m.powerAir.energy);
    case 'LB+X': return e(m.mobilityAtk.energy);
    case 'RT+Y': return e(TUNING.superThrowCost);
    case 'LB + dir / LB': return e(TUNING.teleportCost);
    case 'LB': return `${def.flightDrain ?? TUNING.flightDrain} energy/s`;
    default: return '';
  }
}
