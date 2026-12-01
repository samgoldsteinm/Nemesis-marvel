// Each fighter's passive trait: a rule that only they play by.
export const TRAITS: Record<string, { name: string; desc: string }> = {
  basalt: { name: 'Bedrock', desc: 'Hyper armour: light hits don\'t interrupt his charged or running power moves, and he takes 8% less damage.' },
  tether: { name: 'Web Flip', desc: 'Press A again in the air for a second jump.' },
  aerin: { name: 'Static Charge', desc: 'Every third hit she lands discharges a shock that stuns longer and drains extra stamina.' },
  shunt: { name: 'Phase Shift', desc: 'His evade is a blink: he vanishes, travels further and is untouchable the whole way.' },
  vanta: { name: 'Bloodletting', desc: 'Her chain finisher and power moves make the target bleed, draining stamina over time.' },
  magna: { name: 'Repulse', desc: 'Blocking a melee hit hurls the attacker back with a magnetic burst.' },
  ember: { name: 'Heat Up', desc: 'Below half health he burns hotter: +25% damage and a permanent flame aura.' },
  rime: { name: 'Frostbite', desc: 'Her frost shots and power hits Chill the target: 35% slower movement for 3 s.' },
  hackle: { name: 'Regeneration', desc: 'Two seconds after he was last hit, he heals back part of the lasting damage he took. Berserk doubles it.' },
  wren: { name: 'Tailwind', desc: 'Hold A in the air to glide: she falls slowly and steers faster.' },
  decibel: { name: 'Feedback', desc: 'Her sound goes through guards: blocking a cone or the scream still costs stamina.' },
  quanta: { name: 'Mass Shift', desc: 'While giant, every hit he lands knocks down, he barely moves when hit and he can\'t be grabbed.' },
  coil: { name: 'Elastic', desc: 'His ledge recovery stretches twice as far as anyone else\'s.' },
  winch: { name: 'Two-on-One', desc: 'His drone follows him, fires his Drone Shots and lifts him back from launches. Hit it to knock it out for 6 s.' },
  lumen: { name: 'Afterimage', desc: 'Her Lightstep leaves an afterimage and makes her untouchable for a moment.' },
  rift: { name: 'Portal Guard', desc: 'Projectiles that hit her guard vanish into a portal and fly back at the shooter.' },
};
