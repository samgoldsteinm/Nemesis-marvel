// Credits screen: everything third-party that ships in the game, with the credit each licence asks for.
// Keep in step with the LICENSE files under public/ (models, fonts, vfx, voices).

interface Credit { what: string; who: string; licence: string }
interface Group { title: string; items: Credit[] }

export const CREDITS: Group[] = [
  { title: 'Characters and animation', items: [
    { what: 'Universal Animation Library 1 & 2, Universal Base Characters, Modular Character Outfits – Fantasy', who: 'Quaternius (quaternius.com)', licence: 'CC0 1.0' },
    { what: 'Head parts from Characters – Fantasy Races Kit and Bestiary – Dungeon Monsters Kit (recoloured)', who: 'Quaternius (quaternius.com)', licence: 'Quaternius Asset License' },
    { what: 'Golem Rock (Basalt’s body)', who: 'Oscar Creativo', licence: 'Free model, credit to the author' },
    { what: 'Motifect Combat and Motifect Martial Arts motion packs (retargeted)', who: 'Motifect (motifect.io)', licence: 'Free for personal and commercial use' },
  ] },
  { title: 'Arenas and effects', items: [
    { what: 'Downtown City MegaKit', who: 'Quaternius (quaternius.com)', licence: 'CC0 1.0' },
    { what: 'City Props 1', who: 'Coding Creature (codingcreature.com)', licence: 'CC0 1.0' },
    { what: 'Muzzle Flash VFX textures; effects inspired by the Stylized Hit, Electric, Explosion, Elemental Magic, Status, Projectile and Beam FX packs', who: 'Binbun3D', licence: 'CC0 1.0' },
  ] },
  { title: 'Fonts', items: [
    { what: 'Anton', who: 'Vernon Adams', licence: 'SIL Open Font License 1.1' },
    { what: 'Oswald', who: 'Vernon Adams, Kalapi Gajjar, Cyreal', licence: 'SIL Open Font License 1.1' },
  ] },
  { title: 'Voices', items: [
    { what: 'Voice synthesis: Piper TTS', who: 'Michael Hansen / Open Home Foundation', licence: 'MIT' },
    { what: 'Rift: voice model en_GB-alba-medium (rhasspy/piper-voices), Alba dataset, CSTR University of Edinburgh', who: 'piper-voices', licence: 'CC BY 4.0' },
    { what: 'Rime: voice "Jenny (Dioco)", en_GB-jenny_dioco-medium', who: 'Dioco', licence: 'Jenny TTS dataset licence (attribution)' },
    { what: 'Wren: voice model en_US-amy-medium', who: 'Mycroft AI mimic3-voices', licence: 'CC BY-SA 4.0' },
    { what: 'Coil: voice model en_GB-northern_english_male-medium (OpenSLR 83, Google)', who: 'piper-voices', licence: 'CC BY-SA 4.0' },
    { what: 'Hackle, Quanta: voice model en_US-libritts-high (LibriTTS corpus, OpenSLR 60)', who: 'piper-voices; LibriTTS by Zen et al., Google', licence: 'CC BY 4.0' },
    { what: 'Winch: voice model en_US-arctic-medium (CMU ARCTIC speaker rms)', who: 'Language Technologies Institute, Carnegie Mellon University', licence: 'CMU ARCTIC licence' },
    { what: 'Base voice model hifi_tts_92 (Hi-Fi Multi-Speaker English TTS Dataset, NVIDIA)', who: 'piper-voices', licence: 'CC BY 4.0' },
    { what: 'Basalt, Tether, Aerin, Shunt, Vanta, Magna, Ember, Lumen, Decibel: Piper voices john, bryce, cori, mike, kristin, norman, joe, kathleen, ljspeech', who: 'piper-voices', licence: 'Public domain / CC0' },
  ] },
  { title: 'Built with', items: [
    { what: 'three.js', who: 'three.js authors', licence: 'MIT' },
    { what: 'Vite, TypeScript', who: 'their authors', licence: 'MIT / Apache 2.0' },
  ] },
];

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

export function renderCredits(): string {
  return `
    <div class="screen settings-screen credits-screen">
      <div class="topbar"><button class="pill" data-nav data-act="credits-back">← Back</button><h2>Credits</h2><span></span></div>
      <div class="set-grid">
        <section class="set-sec"><h3>Breakline</h3><p class="cr-note">An original game. Characters, story, music and sound effects were made for it.</p></section>
        ${CREDITS.map((g) => `<section class="set-sec"><h3>${esc(g.title)}</h3><ul class="cr-list">${g.items.map((c) =>
          `<li><b>${esc(c.what)}</b><span>${esc(c.who)} · <i>${esc(c.licence)}</i></span></li>`).join('')}</ul></section>`).join('')}
      </div>
    </div>`;
}
