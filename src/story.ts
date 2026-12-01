// Story ladder (Arcade): a short original story per fighter, told between fights. The world: the Breakline is a
// crack that runs under the city from the Foundry Roof. Every night the rooftop circuit climbs toward it, and
// whoever reaches the top faces what the molten core pushes out: Basalt Prime, the core wearing stone.
//
// Per fighter: a premise (ladder screen), one exchange before each of the six fights (opponent, then the player's
// reply; the ladder order is fixed per fighter, see arcade.ladderFor), a scene before the boss, and an ending.
// Every spoken line has a voice clip: public/voices/<speaker>/s_<player>_<n>.mp3 (tools/voices/gen.py MODE=story).

import { charById } from './characters';
import { speakLine, stopSpoken } from './intro';

export interface StoryLine { who: string; text: string }
export interface Story {
  premise: string;
  /** Six fights: [opponent's line, player's reply]. */
  fights: [string, string][];
  /** Before the boss: [Basalt Prime, player]. */
  boss: [string, string];
  ending: { text: string; line: string };
}

export const STORY: Record<string, Story> = {
  basalt: {
    premise: "Something in the Foundry core has taken Basalt's shape. Basalt climbs to meet the stone that is not Basalt.",
    fights: [
      ['You walk slow for a man in a hurry, Basalt.', 'I am not in a hurry. The mountain is already where it needs to be.'],
      ["They say there's a second you up top. Hotter than you.", 'Then I will cool it. Stand aside, Ember.'],
      ["You can't swing at what you can't catch, big guy!", 'I do not need to catch you. Only to land once.'],
      ['I smell old stone and fear. Which one is yours?', 'Neither. Hunt something else tonight, Vanta.'],
      ["I've seen the top. Through a door. It looks just like you.", 'Then open your door and let me through.'],
      ["The sky over the Foundry is red, Basalt. Turn back.", 'Stone does not turn. It waits, and then it falls.'],
    ],
    boss: ['I am what you were before the quarry cut you small.', 'Then I will be what is left after I break you.'],
    ending: { text: 'Basalt pressed both hands into the core until the molten thing cooled into a mountain that never moved again. At dawn Basalt walked down the stairs, slowly, as always.', line: 'Some stone should stay buried.' },
  },
  tether: {
    premise: 'The circuit keeps a map of every rooftop line in the city. Tether wants it, and the prize at the top is the only way in.',
    fights: [
      ['Nice rope. Shame about the neck it is attached to.', "It's a line, Vanta. And it's about to be around your ankles."],
      ['I can open a door to anywhere. Why climb?', "Because doors don't count, Rift. You've got to earn the view."],
      ["The wind up here isn't your friend, Tether.", "The wind's everyone's friend. You just have to tie it down."],
      ['Steel bends toward me. Your hooks are steel.', "Then I'll swing on your pull. Thanks for the lift, Magna."],
      ["I'll be behind you before you finish that sentence.", "Good. I like a fight that's over before the punchline."],
      ['Your lines burn, Tether. Everything burns up here.', "Then I'll swing faster than you can light them."],
    ],
    boss: ['Little spider. Your threads cannot hold a mountain.', "One thread, no. A hundred? Watch me."],
    ending: { text: 'With the map in hand, Tether strung a single line from the Rooftop to the Overpass, then another, then a hundred. By summer the whole city could cross without touching the street.', line: 'Every roof in town, connected. You are welcome.' },
  },
  aerin: {
    premise: 'The breach is bending the weather. Storms with no clouds. Aerin Volt climbs to set the sky straight.',
    fights: [
      ['Lightning is just metal looking for a home. I am the home.', "Then you're about to get very crowded, Magna."],
      ["Storms are loud. I'm quiet. Guess who lands first?", "The one standing in the rain. That's you, Shunt."],
      ['Ever been struck by your own lightning? It tickles.', "Ember, you're not lightning. You're a lit match."],
      ["Race you up the next tower? Loser's grounded.", "You don't race a storm, Tether. You get out of its way."],
      ['Birds fly high. Cats wait for them to come down.', "I'm not coming down, Vanta. You'll have to jump."],
      ['I could send you straight to the core right now.', "Don't. I want to walk in through the front door, Rift."],
    ],
    boss: ['The sky belongs to the fire now, little kite.', "The sky doesn't belong to anyone. Let me remind it."],
    ending: { text: 'When the core went quiet, the clouds came back over the Foundry Roof for the first time in years. Aerin flew through the first real rain until the lightning ran out.', line: 'There it is. Weather, the way it should be.' },
  },
  shunt: {
    premise: "Shunt keeps slipping out of place: a step here, a lost second there. The pull is coming from the core. Shunt means to stop it.",
    fights: [
      ['You flicker like a bad bulb. Hold still and burn.', "I can't hold still, Ember. That's the problem."],
      ['Where are you going to be in a second? I want to tie it down.', "Nowhere you can reach. I don't know either."],
      ["Something about you is wrong. I like hunting wrong things.", "Then you're hunting the core, Vanta. I'm just its echo."],
      ["We're the same, you and me. We go through.", "No, Rift. You open doors. I fall through them."],
      ['Your blinks scramble my compass. Stop it.', "I'm trying to, Aerin. That's why I'm climbing."],
      ['Every time you teleport, my field feels it.', "Then you know what's pulling me, Magna. Get out of the way."],
    ],
    boss: ['You are mine, displaced one. You always fall back to me.', "Not this time. This time I stay where I land."],
    ending: { text: 'With the core sealed, Shunt stood on the Foundry Roof and did not move for an hour. No blinks, no lost seconds. Just the sunrise, in one place.', line: 'Huh. So this is what still feels like.' },
  },
  vanta: {
    premise: 'Vanta has hunted everything on these rooftops. The thing at the top is the only prey left worth the climb.',
    fights: [
      ['Every door leads somewhere you don\'t want to be, Vanta.', "Then I'll walk through them all until one leads to you."],
      ['I can see you from up here, cat.', "Everyone can see lightning, Aerin. Nobody sees me."],
      ['Claws are iron, too. Come closer.', "My claws are faster than your pull, Magna. Test it."],
      ["Hunt me? I'm the thing that isn't there.", "Everything that's there leaves a scent, Shunt. Even you."],
      ["You hunt in the dark. I am the light.", "Then I'll put you out, Ember. Quietly."],
      ['Cats get stuck in trees. And lines.', "And then they jump down on whoever set the trap."],
    ],
    boss: ['You hunt? I am the mountain the hunters vanish into.', "Then you've never met a hunter who comes back out."],
    ending: { text: 'Vanta left four claw marks across the cooling core and walked off into the dark before anyone could ask what Vanta had found. The marks are still there.', line: 'Best hunt of my life. Now, who is next?' },
  },
  magna: {
    premise: "There is iron in the Foundry core, more than the city has ever seen. Magna intends to own all of it.",
    fights: [
      ['I can feel your field from three roofs away.', "Then you can feel it pulling you in, Shunt. Come."],
      ['Iron melts, Magna. I know exactly how hot.', "And then it hardens into whatever shape I choose."],
      ['My hooks are steel, sure. But my aim is my own.', "Your aim is mine the moment I want it, Tether."],
      ['Claws are just sharp iron. Pull them. I dare you.', "You don't dare me, Vanta. You obey the field."],
      ["Send your shards through my portals. They come back.", "Then I'll catch them, Rift, and send them twice."],
      ['Lightning loves metal. You are made of it.', "Lightning loves me, Aerin. There is a difference."],
    ],
    boss: ['My iron answers no one, Lodestone.', "Everything answers me. Even you. Especially you."],
    ending: { text: 'Magna lifted the iron heart of the core into the air and held it there. Every girder in the city leaned a little toward the Foundry Roof that night, and stayed that way.', line: 'Mine. All of it.' },
  },
  ember: {
    premise: 'Ember worked the Foundry floor the night the core first broke. The fire never left. Ember climbs to put it back where it belongs.',
    fights: [
      ["Hot hands, slow feet. I'll be done before you warm up.", "I'm always warm, Tether. That's what scares you."],
      ["You glow like a target in the dark.", "That's the idea, Vanta. Come and get burned."],
      ["I'll open a door. You'll walk into your own fire.", "My fire knows me, Rift. It won't hurt me. You, though."],
      ['Rain puts out fires, Ember. I bring the rain.', "Steam's just fire that learned to fly, Aerin."],
      ['Heat makes iron soft. Thanks for the help.', "Soft iron still burns, Magna. Hold it and see."],
      ['I blink past fire. It never touches me.', "It doesn't have to touch you, Shunt. It only has to spread."],
    ],
    boss: ['You carry my fire, foundry worker. Give it back.', "Gladly. All of it. Right into your core."],
    ending: { text: 'Ember poured every flame back into the core and watched it close. For the first time in years, Ember\'s hands were cool. Ember kept a small fire going anyway. Just in case.', line: 'Back where you belong. Stay there.' },
  },
  rift: {
    premise: 'Rift has opened doors into every corner of the city except one: the core. Rift wants to know what is on the other side.',
    fights: [
      ["Doors, doors. I go over them, Rift.", "Then I'll open one in the sky, Aerin, right under you."],
      ['Your portals warp my field. Close them.', "Never, Magna. Every closed door is a wasted door."],
      ["Your doors and my blinks. One of us goes too far.", "That's always been you, Shunt. I know where I'm going."],
      ['Step through your little door. I will melt the frame.', "Melt it. I'll make another one behind you, Ember."],
      ["Lines don't care about doors. They go straight through.", "Then tie one round my door, Tether. See where it ends up."],
      ['I followed your doors all night. Every one smelled of fear.', "That was yours, Vanta. Doors carry smells both ways."],
    ],
    boss: ['There is no door into me, little doorkeeper.', "There's a door into everything. I just have to knock hard enough."],
    ending: { text: "Rift opened a door into the core at last. On the other side was another rooftop, another city, and another circuit climbing toward another crack. Rift smiled and stepped through.", line: 'Oh, this is going to be fun.' },
  },
  rime: {
    premise: "The breach is melting the city's winters. Rime is a climate engineer whose suit leaks cold, and she wants the winter back where it belongs.",
    fights: [
      ["You smell like snow and machine oil. Walk away while you can.", "I don't walk away, Hackle. I lower the temperature until you stop."],
      ["Ice queen on my roof? You'll be a puddle by midnight.", "Then I'll freeze the puddle, Ember. Patience is colder than fire."],
      ["Careful, ice is slippery. I'd hate for you to fall.", "Your lines go stiff in the cold, Tether. Try swinging on frost."],
      ["Your suit is full of metal. It answers to me.", "Metal gets brittle when it's cold enough, Magna. Pull hard."],
      ["The core keeps pulling me out of place. It's pulling the winter too.", "Then hold still, Shunt, and let me take it back."],
      ["Cats hate the cold. I hate whoever brings it.", "Then stay out of the frost line, Vanta. It's spreading."],
    ],
    boss: ["Winter dies here, little frost. Everything melts near me.", "Then I'll bring enough winter for both of us."],
    ending: { text: "Rime poured every degree of cold her suit could hold into the core until the molten thing went dark and grey. That night the first snow in eleven years fell on the Foundry Roof.", line: "There. Now it can finally snow." },
  },
  hackle: {
    premise: "Hackle doesn't remember most of the years he's been alive. The breach is the first thing in a long time that has felt familiar.",
    fights: [
      ["Another hunter on my roofs. Claws or blades, stranger?", "Bone, Vanta. It grows back. Yours won't."],
      ["You heal fast. Let's see how you heal frozen.", "Slower. Still faster than you can hit, Rime."],
      ["I've seen you before, through one of my doors. Years ago.", "Then you know more about me than I do, Rift. Talk after."],
      ["Lightning stops hearts. Even ones that heal.", "Mine's stopped before, Aerin. It always starts again."],
      ["There's no metal in you. How disappointing.", "Not anymore, Magna. I pulled it all out."],
      ["I can burn wounds shut. Want me to try?", "Keep your fire, Ember. I close my own wounds."],
    ],
    boss: ["I know you, old wound. I made you, long ago, in the heat.", "Then you know I don't stay down."],
    ending: { text: "When the core cracked, Hackle saw it: a lab under the Foundry, a man on a table, a number on a tag. He took the tag, and for the first time in years he left a place without running.", line: "One wound closed. Plenty left." },
  },
  wren: {
    premise: "Wren has carried packages across these rooftops for years. Tonight's is addressed to the top of the Foundry, and nobody will say what's inside.",
    fights: [
      ["You're making a lot of noise for a courier.", "You're making a lot of noise for anyone, Decibel. Out of my lane."],
      ["Lines beat wings. Race you to the next roof?", "I don't race, Tether. I deliver. You're in the way."],
      ["The sky is mine tonight, little bird.", "Then I'll take the low road, Aerin. Under your storm."],
      ["The wind up here is freezing. Turn back.", "Cold air's the best lift there is, Rime. Thanks."],
      ["I know what's in the box. Want me to tell you?", "No, Rift. A courier never peeks."],
      ["Small birds make the best snacks.", "Small birds also fly, Vanta. Watch."],
    ],
    boss: ["You brought me something, messenger.", "Signature required. Sign with a fist."],
    ending: { text: "The box held a single cold stone that hummed in Wren's hands. She dropped it into the cooling core and watched the cracks close. Then she wrote 'delivered' on the slip and flew home the long way.", line: "Package delivered. Next!" },
  },
  decibel: {
    premise: "The Breakline hums at a frequency only Decibel can hear. It has been playing the same note for weeks. She is going to sing back.",
    fights: [
      ["Can you keep it down? Some of us fly by ear.", "No, Wren. I'm only getting started."],
      ["Your voice won't drown out a fire.", "Fire's loud too, Ember. Let's see who cracks first."],
      ["I can hear that hum too. It moves me around.", "Then stand still, Shunt, and listen to a real song."],
      ["Noise doesn't scare me.", "It doesn't have to, Hackle. It just has to hit."],
      ["Sound is just vibration. I can bend vibration.", "Bend this, Magna."],
      ["Shout all you want. I'll have you tied up mid-chorus.", "Tie up a sound wave, Tether. I dare you."],
    ],
    boss: ["Your song is small. Mine shakes the whole city.", "Then let's have a duet, and see who's left standing."],
    ending: { text: "Decibel stood over the core and held one note until the hum broke apart and the Foundry went quiet. The city slept that night without knowing why. Decibel lost her voice for a week and called it worth it.", line: "Thank you, goodnight!" },
  },
  quanta: {
    premise: "The Foundry core is the densest thing in the city. Quanta, a physicist who can resize himself, wants to measure it, from very close.",
    fights: [
      ["You change size, I change length. Let's see whose trick wins.", "Mine, Coil. It scales."],
      ["Big man, small talk. Hit me, then.", "Careful what you ask for, Hackle."],
      ["I can see the edge of the roof from here. Can you?", "From up here I can see the whole city, Aerin."],
      ["You shrink, I blink. Neither of us is where you think.", "Then let's measure where we land, Shunt."],
      ["Every atom in you answers to someone. Not you.", "Every atom in me answers to me, Magna. Watch them all at once."],
      ["Small fire, big fire. It all burns the same.", "Not at this scale, Ember."],
    ],
    boss: ["You are a flea that thinks it is a mountain.", "Funny. I was about to say the same about you."],
    ending: { text: "Quanta shrank himself small enough to slip into the core's cracks and grew until they had no room left. The readings broke every instrument he owned. He has never looked happier.", line: "Fascinating. Let's do that again." },
  },
  coil: {
    premise: "Coil was a circus contortionist until an accident in the old chemical yards, which sit right on the Breakline. He wants to know what the crack did to him.",
    fights: [
      ["Bendy man! Let's see how far you stretch before you snap.", "Further than you can kick, Wren."],
      ["Rubber burns, you know.", "It also bounces, Ember. Watch."],
      ["My lines are tougher than your arms.", "Want to compare knots, Tether?"],
      ["You're all limbs and no sense.", "And you're all ice and no give, Rime."],
      ["Cats like string. Come here, string.", "Careful, Vanta. This string pulls back."],
      ["I could send you anywhere. Even home.", "Not yet, Rift. I want answers first."],
    ],
    boss: ["The crack made you. It can unmake you.", "Then it should have made me less flexible."],
    ending: { text: "At the bottom of the Foundry, Coil found the same green glow that had soaked the chemical yards. He wrapped the core up tight until it went still, then let go, and stayed exactly as stretchy as before.", line: "Some questions don't need answers. They need a hug." },
  },
  winch: {
    premise: "Winch keeps the Foundry cranes running, and he knows exactly what the core did to them: twisted steel and engines that run hot with nothing in the tank. He built a drone to find out why.",
    fights: [
      ["Your little machine can't keep up with me.", "It doesn't need to, Lumen. It just needs to be in the way."],
      ["Metal and gears. I prefer things that bleed.", "Then you'll hate my drone, Hackle."],
      ["Your drone is mostly iron. That makes it mine.", "Hands off my kit, Magna."],
      ["Gadgets! I love gadgets. Can I stretch it?", "Absolutely not, Coil."],
      ["Your cranes burn up there. I've seen it.", "Then help me cool them down, Ember. Or get out of my way."],
      ["Your drone keeps finding me. Clever.", "Clever's my whole thing, Shunt."],
    ],
    boss: ["Rust. Scrap. You are made of what I left behind.", "And I'm here to put you out of service."],
    ending: { text: "Winch climbed into the Foundry's biggest crane, swung the hook over the core and let the drone guide it down. The core cracked like an old engine block. By morning every crane in the city ran cool again.", line: "Job done. Who's buying lunch?" },
  },
  lumen: {
    premise: "Light doesn't escape the Foundry core. It goes in and never comes out. Lumen, who moves so fast she leaves copies of herself behind, wants to know why.",
    fights: [
      ["My drone's been tracking you all night.", "It's been tracking where I was, Winch."],
      ["I can open a door wherever you're going.", "You'll have to guess where that is first, Rift."],
      ["Fast isn't the same as here.", "Neither is blinking, Shunt."],
      ["Lightning is light too, you know.", "Then you know how fast I am, Aerin."],
      ["Can you outrun sound, little spark?", "I outran it years ago, Decibel."],
      ["I fly. You just run very quickly.", "Close enough, Wren."],
    ],
    boss: ["Light comes to me and does not leave.", "Then I'll be the first light that does."],
    ending: { text: "Lumen ran straight into the core and out the other side, faster than it could hold her. The light it had swallowed for years came pouring out behind her, and for one night the Foundry shone like noon.", line: "Found it. It just needed a way out." },
  },
};

// ------------------------------------------------------------------ dialogue on the versus card

export interface TalkLine extends StoryLine { key: string; side: 0 | 1 }
/** The exchange before Arcade fight `rung` (0–5), or the boss scene. Speakers: the opponent, then the player. */
export function fightLines(player: string, opp: string, rung: number, boss: boolean): TalkLine[] {
  const s = STORY[player];
  if (!s) return [];
  if (boss) return [
    { who: 'basalt', text: s.boss[0], key: `s_${player}_bo`, side: 1 },
    { who: player, text: s.boss[1], key: `s_${player}_bp`, side: 0 },
  ];
  const f = s.fights[rung];
  if (!f) return [];
  return [
    { who: opp, text: f[0], key: `s_${player}_f${rung}o`, side: 1 },
    { who: player, text: f[1], key: `s_${player}_f${rung}p`, side: 0 },
  ];
}
export function endingOf(player: string) { return STORY[player]?.ending ?? null; }
export function premiseOf(player: string) { return STORY[player]?.premise ?? ''; }

/**
 * Plays an exchange line by line into `.vc-story` (voiced when voices are on): each line shows as its speaker
 * starts, the next follows when the clip ends. Tapping the strip (or `next()`) skips ahead; the FIGHT button works
 * at any time. Menu-time only: nothing here touches the match.
 */
export class StoryTalk {
  private lines: TalkLine[] = [];
  private i = -1;
  private timer = 0;
  private root: HTMLElement | null = null;
  private voice = true;
  private gen = 0;
  /** Lines shown so far (tests). */
  shown = 0;
  start(root: HTMLElement | null, lines: TalkLine[], voice: boolean, bossName = '') {
    this.stop();
    this.root = root?.querySelector('.vc-story') ?? null;
    if (!this.root || !lines.length) return;
    this.lines = lines; this.voice = voice; this.i = -1; this.shown = 0;
    this.root.innerHTML = lines.map((l) => `<p class="st-line s${l.side}"><b style="color:${charById(l.who).color}">${l.who === 'basalt' && bossName ? bossName : charById(l.who).name}</b><span>${l.text}</span></p>`).join('');
    this.root.addEventListener('click', this.onTap);
    this.timer = window.setTimeout(() => this.next(), 350);
  }
  private onTap = (e: Event) => { e.stopPropagation(); this.next(); };
  /** Show the next line (or nothing once all are shown). */
  next() {
    window.clearTimeout(this.timer);
    if (!this.root || this.i >= this.lines.length - 1) return;
    this.i++;
    this.shown = this.i + 1;
    const els = this.root.querySelectorAll<HTMLElement>('.st-line');
    els.forEach((el, k) => { el.classList.toggle('on', k <= this.i); el.classList.toggle('cur', k === this.i); });
    const l = this.lines[this.i], gen = ++this.gen;
    const fallback = 0.9 + l.text.length * 0.05;
    const after = (secs: number) => { if (gen === this.gen) this.timer = window.setTimeout(() => this.next(), (Math.max(secs, 0.6) + 0.45) * 1000); };
    if (this.voice) void speakLine(l.who, l.key).then((d) => after(d || fallback)); else after(fallback);
  }
  stop() {
    window.clearTimeout(this.timer);
    this.gen++;
    this.root?.removeEventListener('click', this.onTap);
    this.root = null;
    stopSpoken();
  }
}
