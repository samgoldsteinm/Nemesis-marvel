import { renderCredits } from './credits';
import { Online } from './online';
import { playerName, setPlayerName, nameOr, NAME_MAX } from './profile';
import { shownName, hidePlayer, unhideAll, hiddenCount, reportPlayer } from './names';
import { Friends, fmtCode, cleanCode } from './friends';
import { netlog, netDebug, netLogLines, netLogSaved } from './net';
import { CANON, toCanonical, MatchCfg } from './netplay';
import { FightIntro, VictoryCine, BreakCine, introVoicesReady } from './intro';
import { updatePadCursor, hidePadCursor, cursorSpeed, setCursorSpeed, padListNav, padCursorActive } from './padcursor';
import { VFX } from './vfx';
import { TRAITS } from './traits';
import * as THREE from 'three';
import { Arena, LAYOUTS, LayoutId, layoutOr, BOUNDS, SHAPE } from './arena';
import { FX } from './fx';
import { VersusCamera, CamAnchor } from './camera';
import { Match } from './match';
import { HUD } from './hud';
import { Feel, vibrationEnabled, setVibration } from './feel';
import { CPU, Difficulty } from './ai';
import { ROSTER, CharacterDef, charById } from './characters';
import { EdgeTracker, installKeyboard, installTouch, readDevices, readGamepad, emptyRaw, RawState, DeviceBinding, connectedPads, padSeatsCompact, padSlot, isTouchActive, refreshTouchLabels, padLayout, setPadLayout, autoLayoutForPads, layoutText, actionLabel, getBinding, saveBinding, bindingFor, PadBinding, PadSrc, ACTIONS, keyDown, endInputRead, padActivity, noteInput, lastInputKind, setTouchContext, kbKey, keyName, setKbKey, resetKbKeys, kbCustomised, KB_SLOTS, type KbSlot } from './input';
import { initAudio, musicAhead, sfx, startMusic, stopMusic, setMuted, muted, setIntensity, musicOn, sfxOn, setMusicOn, setSfxOn } from './audio';
import { TUNING } from './fighter';
import { RIM_COLOR } from './characters';
import { renderPortraits, portraitOf, comicOf, faceOf, profileOf, bustOf } from './portraits';
import { loadBodyModels, loadPropModels } from './skinned';
import { loadCityKit, hasCityKit } from './citykit';
import { PROP_MODELS } from './arena';
import { Training, renderTrainingMenu } from './training';
import { Tutorial } from './tutorial';
import { Trials, renderTrialsScreen } from './trials';
import { FfaHud, ffaLineup, renderFfaResult } from './ffa';
import { Post } from './post';
import { PHONE, LIGHT, CRASHED, step, loadEach, eachTexture } from './gpumem';
import { Recorder, Player, type Replay } from './replay';
import { simRng } from './rng';
import { bossDef } from './arcade';
import { Party, isPartyCode, type PartyCfg, type PartyMode } from './party';
import { ranked, fetchMe, reportResult, rankBadge, rankResultLine, TIERS, board, fetchBoard, tierOf } from './ranked';
import { checksum } from './netplay';
import { StoryTalk, fightLines, endingOf } from './story';
import { speakLine, stopSpoken } from './intro';
import { defaultPartner, renderTagResult } from './tag';
import { MOBS, MOB_ORDER } from './mobs';
import { survival, survivalBegin, survivalBeginCoop, survivalEnd, survivalDefs, survivalStart, survivalBeforeTick, survivalAfterTick, renderSurvivalResult, survivalHud } from './survival';
// Arcade ladder, unlocks and stats (single-player progression): logic lives in these modules.
import { arcade, arcadeBegin, arcadeStart, arcadeEnd, arcadeContinue, arcadeOppDef, beforeTick, afterTick, renderLadder, renderVersusCard, renderArcadeResult, arcadeCpuLabel, arcadeBossName, lastUnlocks, clearLastUnlocks, ARCADE_LIVES, ladderFor } from './arcade';
import { progress, resetProgress, lastAlt, rememberAlt, recordLine, isUnlocked } from './progress';
import { renderRewards, rewardsState, altPicker, RewardsTab } from './rewards';
import { skinDef, altCss, validAlt } from './alts';
import { QuickMatch } from './quickmatch';
import { a11y } from './a11y';
import { MOVE_DESC, moveCost } from './movedesc';
import { Pacer } from './pacing';
import { FinisherCine, ALT_FINISHER, ALT_FINISHER_WINDOW } from './finishers';
import { BREAKTHROUGH } from './breakthrough';
import { MOD_LIST, type Mods } from './match';
import { desktop, NATIVE, shareBase } from './site';


// ============================================================ renderer & scene
const container = document.getElementById('app')!;
/** Anchored gameplay view per arena (heading from the action to the camera, pitch, closest distance). */
const CAM_ANCHORS: Record<string, CamAnchor> = {
  rooftop: { yaw: 0, pitch: 38, minDist: 7 },
  overpass: { yaw: 0, pitch: 34, minDist: 7.5 },
  construction: { yaw: 0, pitch: 40, minDist: 7 },
  market: { yaw: 0, pitch: 40, minDist: 7 },
  archive: { yaw: 0, pitch: 40, minDist: 7 },
  foundry: { yaw: 0, pitch: 40, minDist: 7 },
  lab: { yaw: 0, pitch: 40, minDist: 6 },
};
/** Phones: a 4-tap bilinear shadow filter instead of three's 25 samples per lit pixel (before any shader is built). */
if (PHONE) {
  const src = THREE.ShaderChunk.shadowmap_pars_fragment, a = src.indexOf('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )'), b = src.indexOf('#elif defined( SHADOWMAP_TYPE_VSM )');
  if (a > 0 && b > a) THREE.ShaderChunk.shadowmap_pars_fragment = src.slice(0, a) + `#elif defined( SHADOWMAP_TYPE_PCF_SOFT )
    vec2 texel = vec2( 1.0 ) / shadowMapSize;
    vec2 uv = shadowCoord.xy, f = fract( uv * shadowMapSize + 0.5 );
    uv -= f * texel;
    shadow = mix(
      mix( texture2DCompare( shadowMap, uv, shadowCoord.z ), texture2DCompare( shadowMap, uv + vec2( texel.x, 0.0 ), shadowCoord.z ), f.x ),
      mix( texture2DCompare( shadowMap, uv + vec2( 0.0, texel.y ), shadowCoord.z ), texture2DCompare( shadowMap, uv + texel, shadowCoord.z ), f.x ), f.y );
    ` + src.slice(b);
}
const renderer = new THREE.WebGLRenderer({ antialias: window.devicePixelRatio < 2, powerPreference: 'high-performance' });
renderer.localClippingEnabled = true; // wall cut-away for the anchored camera (Arena.setCutaway)
let pixelRatio = Math.min(window.devicePixelRatio, LIGHT ? 1.1 : PHONE ? 1.5 : 2);
const minPixelRatio = Math.min(window.devicePixelRatio, 1);
renderer.setPixelRatio(pixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.98;
renderer.outputColorSpace = THREE.SRGBColorSpace;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
function skyTexture(stops: [number, string][]) {
  const c = document.createElement('canvas');
  c.width = 4; c.height = 256;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 256);
  for (const [o, col] of stops) grad.addColorStop(o, col);
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
{
  // Dusk sky: deep violet overhead to a burnt-orange horizon. Warm rooftop light, cool fill.
  const c = document.createElement('canvas');
  c.width = 4; c.height = 256;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#120a24');
  grad.addColorStop(0.45, '#3a1c48');
  grad.addColorStop(0.7, '#a0405a');
  grad.addColorStop(0.85, '#ff9a5a');
  grad.addColorStop(1, '#2a1622');
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  scene.background = tex;
  scene.fog = new THREE.Fog(0x4a2a48, 70, 230);
}
const hemi = new THREE.HemisphereLight(0x9a86c8, 0x2a1e30, 0.75);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffb27a, 2.6);
sun.position.set(-28, 22, 14);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
const sc = sun.shadow.camera as THREE.OrthographicCamera;
sc.left = -24; sc.right = 24; sc.top = 20; sc.bottom = -20; sc.near = 1; sc.far = 80;
sun.shadow.bias = -0.0008;
sun.shadow.normalBias = 0.035;
sun.shadow.radius = 3;
scene.add(sun.target);
scene.add(sun);
const rim = new THREE.DirectionalLight(0x6c7cff, 0.9);
rim.position.set(25, 12, -20);
scene.add(rim);
// Soft key light that follows the camera so silhouettes stay readable from any framing.
const keyLight = new THREE.DirectionalLight(0xfff0e0, 0.6);
scene.add(keyLight, keyLight.target);

const SHADOW_HALF = 17;
const sunDir = new THREE.Vector3(-22, 26, 12).normalize();
// Per-venue palette: each arena has its own hour, light and colour grade.
interface Palette {
  sky: [number, string][]; fog: number; fogNear: number; fogFar: number;
  hemi: [number, number, number]; sun: [number, number]; sunPos: [number, number, number]; rim: [number, number];
  shadow: [number, number]; // half-extents of the sun's shadow box (x, z)
  grade: { sat: number; lift: [number, number, number]; shadowTint: [number, number, number]; highTint: [number, number, number]; gamma: number };
  bloom: [number, number, number]; // strength, radius, threshold
  look: { vig: number; contrast: number; key: number }; // vignette strength, S-curve amount, camera key light
}
// Low-key looks (11-29): one dominant hue per arena, mostly near-black, with a warm accent; the floor is lit by the
// light pools in arenalook.ts rather than by ambient light. `look.key` keeps the camera-following key light up so
// fighters stay readable in the dark; `vig`/`contrast` drive the grade's vignette and S-curve.
const PALETTES: Record<LayoutId, Palette> = {
  // Violet dusk over the roof; warm windows and hut lamp.
  rooftop: {
    sky: [[0, '#0c0818'], [0.45, '#2a1a40'], [0.72, '#5a2a5a'], [0.86, '#b0605a'], [1, '#1a1020']], fog: 0x2e2040, fogNear: 40, fogFar: 170,
    hemi: [0x8a78c0, 0x1a1420, 0.3], sun: [0xc8a8ff, 0.85], sunPos: [-22, 26, 12], rim: [0xa890ff, 1.3], shadow: [26, 22],
    grade: { sat: 0.85, lift: [0.02, 0.012, 0.035], shadowTint: [0.9, 0.82, 1.2], highTint: [1.06, 0.96, 0.86], gamma: 0.98 }, bloom: [0.48, 0.45, 0.78],
    look: { vig: 1.1, contrast: 0.22, key: 1.1 },
  },
  // Cyan night under a purple sky; sodium lamp pools down both rails.
  overpass: {
    sky: [[0, '#08041a'], [0.45, '#241250'], [0.75, '#3a2a7a'], [0.9, '#1a3a5a'], [1, '#081018']], fog: 0x12283a, fogNear: 30, fogFar: 140,
    hemi: [0x6ab0d0, 0x0a1418, 0.36], sun: [0x9adfff, 1.05], sunPos: [10, 34, 14], rim: [0x7adfff, 1.4], shadow: [34, 14],
    grade: { sat: 0.88, lift: [0.01, 0.025, 0.04], shadowTint: [0.78, 1.0, 1.22], highTint: [1.08, 0.98, 0.86], gamma: 0.98 }, bloom: [0.5, 0.5, 0.76],
    look: { vig: 1.1, contrast: 0.22, key: 1.1 },
  },
  // Blue hour on the unfinished floor; tungsten work lights.
  construction: {
    sky: [[0, '#060a1a'], [0.45, '#14224a'], [0.72, '#2a3a6a'], [0.88, '#7a5a6a'], [1, '#141824']], fog: 0x1c2846, fogNear: 50, fogFar: 200,
    hemi: [0x7a90c8, 0x14161e, 0.36], sun: [0xa8b8ff, 1.1], sunPos: [-18, 14, 22], rim: [0x8aa8ff, 1.2], shadow: [24, 18],
    grade: { sat: 0.85, lift: [0.012, 0.018, 0.04], shadowTint: [0.82, 0.92, 1.2], highTint: [1.08, 0.96, 0.84], gamma: 0.98 }, bloom: [0.46, 0.45, 0.78],
    look: { vig: 1.1, contrast: 0.2, key: 1.1 },
  },
  // Sickly green street; amber shop windows.
  market: {
    sky: [[0, '#020604'], [0.5, '#08160e'], [0.82, '#14302a'], [1, '#040a08']], fog: 0x12261e, fogNear: 25, fogFar: 110,
    hemi: [0x6aa088, 0x0a1210, 0.3], sun: [0xb8ffd8, 0.75], sunPos: [-10, 30, 14], rim: [0x6affc0, 1.3], shadow: [22, 16],
    grade: { sat: 0.85, lift: [0.01, 0.03, 0.022], shadowTint: [0.82, 1.1, 1.0], highTint: [1.08, 1.0, 0.82], gamma: 0.98 }, bloom: [0.52, 0.5, 0.76],
    look: { vig: 1.2, contrast: 0.25, key: 1.1 },
  },
  // Cold violet hall; blue window light, warm lamps and fire.
  archive: {
    sky: [[0, '#04040c'], [0.5, '#0c0c22'], [1, '#06060e']], fog: 0x14122a, fogNear: 22, fogFar: 85,
    hemi: [0x7a7ad0, 0x0e0a14, 0.5], sun: [0xa8b8ff, 1.6], sunPos: [16, 30, 6], rim: [0x9aa8ff, 1.2], shadow: [20, 14],
    grade: { sat: 0.82, lift: [0.015, 0.015, 0.04], shadowTint: [0.86, 0.86, 1.25], highTint: [1.08, 0.98, 0.88], gamma: 0.98 }, bloom: [0.5, 0.5, 0.78],
    look: { vig: 1.2, contrast: 0.25, key: 0.9 },
  },
  // Sepia smog over the foundry; molten-orange accents.
  foundry: {
    sky: [[0, '#1a1208'], [0.45, '#4a3a22'], [0.75, '#8a6a3a'], [1, '#2a1e12']], fog: 0x4a3a24, fogNear: 25, fogFar: 120,
    hemi: [0xc8a878, 0x1a1208, 0.4], sun: [0xffd0a0, 1.3], sunPos: [-20, 22, 14], rim: [0xffd8a8, 1.0], shadow: [22, 16],
    grade: { sat: 0.7, lift: [0.03, 0.022, 0.01], shadowTint: [1.05, 0.92, 0.78], highTint: [1.1, 0.98, 0.8], gamma: 0.98 }, bloom: [0.46, 0.5, 0.78],
    look: { vig: 1.15, contrast: 0.22, key: 1.05 },
  },
  // Dark purple reactor chamber; teal floor, red reactor.
  lab: {
    sky: [[0, '#04020a'], [1, '#0a0614']], fog: 0x0e0a1a, fogNear: 22, fogFar: 75,
    hemi: [0x7a6ac0, 0x08060e, 0.42], sun: [0xc0c8ff, 1.1], sunPos: [4, 30, 10], rim: [0x3affd8, 1.4], shadow: [18, 14],
    grade: { sat: 0.92, lift: [0.02, 0.012, 0.04], shadowTint: [0.92, 0.82, 1.22], highTint: [1.02, 0.96, 1.04], gamma: 0.98 }, bloom: [0.55, 0.5, 0.74],
    look: { vig: 1.2, contrast: 0.22, key: 0.9 },
  },
};
// Sky reflections: an environment map rendered from the palette's sky and sun, so car paint,
// glass, metal and puddles reflect something instead of looking matte.
const pmrem = new THREE.PMREMGenerator(renderer);
let envRT: THREE.WebGLRenderTarget | null = null;
const envCache = new Map<Palette, THREE.WebGLRenderTarget>();
function buildEnvironment(p: Palette) {
  const cached = envCache.get(p);
  if (cached) { envRT = cached; scene.environment = cached.texture; return; }
  const envScene = new THREE.Scene();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.MeshBasicMaterial({ map: skyTexture(p.sky), side: THREE.BackSide }));
  envScene.add(sky);
  const sunBall = new THREE.Mesh(new THREE.SphereGeometry(4, 16, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(p.sun[0]).multiplyScalar(6) }));
  sunBall.position.copy(new THREE.Vector3(...p.sunPos).normalize().multiplyScalar(40));
  envScene.add(sunBall);
  // A darker ground hemisphere so reflections read as "city below, sky above".
  const ground = new THREE.Mesh(new THREE.SphereGeometry(49, 32, 16, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(p.hemi[1]).multiplyScalar(1.2), side: THREE.BackSide }));
  envScene.add(ground);
  envRT = pmrem.fromScene(envScene, 0.02);
  envCache.set(p, envRT);
  scene.environment = envRT.texture;
  (scene as any).environmentIntensity = 0.42;
}

const skyCache = new Map<Palette, THREE.Texture>();
function applyPalette(id: LayoutId) {
  const p = PALETTES[id];
  buildEnvironment(p);
  scene.background = skyCache.get(p) ?? skyCache.set(p, skyTexture(p.sky)).get(p)!;
  scene.fog = new THREE.Fog(p.fog, p.fogNear, p.fogFar);
  hemi.color.setHex(p.hemi[0]); hemi.groundColor.setHex(p.hemi[1]); hemi.intensity = p.hemi[2];
  sun.color.setHex(p.sun[0]); sun.intensity = p.sun[1]; sun.position.set(...p.sunPos);
  rim.color.setHex(p.rim[0]); rim.intensity = p.rim[1];
  // Tight shadow box that follows the action (see frame loop): crisp, soft shadows where it matters.
  sc.left = -SHADOW_HALF; sc.right = SHADOW_HALF; sc.top = SHADOW_HALF; sc.bottom = -SHADOW_HALF;
  sc.near = 1; sc.far = 120;
  sc.updateProjectionMatrix();
  sunDir.set(...p.sunPos).normalize();
  RIM_COLOR.value.setHex(p.rim[0]).lerp(new THREE.Color(0xffffff), 0.35);
  const u = grade.uniforms;
  u.sat.value = p.grade.sat;
  u.lift.value.set(...p.grade.lift);
  u.shadowTint.value.set(...p.grade.shadowTint);
  u.highTint.value.set(...p.grade.highTint);
  u.gamma.value = p.grade.gamma;
  u.vig.value = p.look.vig;
  u.contrast.value = p.look.contrast;
  keyLight.intensity = p.look.key;
  // Tighter glow than the palette's raw radius: keeps highlights from hazing over edges.
  bloom.strength = p.bloom[0] * 0.9; bloom.radius = p.bloom[1] * 0.55; bloom.threshold = p.bloom[2];
}

// ------------------------------------------------------------ arena previews (arena select screen)
/**
 * Establishing shots of each arena, rendered from the real scene through the full post stack, one per frame
 * while a menu is up (never during a match), cached as JPEG data URLs. The layout that was showing is restored.
 */
const arenaPreviews = new Map<LayoutId, string>();
// Shipped thumbnails (tools/arena-previews.cjs regenerates them). Rendering them live compiled every arena's shaders
// on the main thread while the arena screen was open (measured 3-17 s per arena with a software GPU, seconds on
// phones): taps and online 'start' messages waited behind it. Live capture stays as the fallback (?livepreviews,
// or when a file is missing).
if (!new URLSearchParams(location.search).has('livepreviews')) for (const l of LAYOUTS) arenaPreviews.set(l.id, `previews/${l.id}.jpg`);
(window as any).__prevMissing = (img: HTMLImageElement) => {
  const id = img.dataset.prev as LayoutId;
  if (!arenaPreviews.get(id)?.startsWith('previews/')) return;
  arenaPreviews.delete(id);
  img.classList.add('wait');
  queueArenaPreviews();
};
let previewQueue: LayoutId[] = [];
let previewRestore: LayoutId | null = null;
const previewCam = new THREE.PerspectiveCamera(40, 16 / 9, 0.5, 900);
const PREVIEW_SHOT: Record<LayoutId, { pos: [number, number, number]; look: [number, number, number]; fov: number }> = {
  rooftop: { pos: [17, 15, 30], look: [0, 0, 0], fov: 46 },
  overpass: { pos: [15, 19, 17], look: [-1, 0, 0], fov: 50 },
  construction: { pos: [17, 14, 27], look: [0, 1, 0], fov: 46 },
  market: { pos: [12, 7, 10], look: [-2, 1.5, -3], fov: 58 },
  archive: { pos: [12, 8, 9], look: [-2, 2.5, -3], fov: 58 },
  foundry: { pos: [12, 8, 10], look: [-2, 1.5, -3], fov: 58 },
  lab: { pos: [11, 7, 9], look: [-2, 2, -3], fov: 58 },
};
function queueArenaPreviews() {
  if (previewQueue.length) return;
  const ids = LAYOUTS.map((l) => l.id).filter((id) => !arenaPreviews.has(id));
  if (!ids.length) return;
  ids.sort((a, b) => Number(b === setup.arena) - Number(a === setup.arena)); // the highlighted arena first
  previewQueue = ids;
  previewRestore = arena.layout;
}
/**
 * True while an arena preview's shaders compile asynchronously; the frame loop then doesn't draw the scene (that
 * draw would compile them synchronously: measured 10-12 s frames on the arena screen with a software GPU, which
 * also held up the host's FIGHT press and the guest's handling of 'start').
 */
let previewBusy = false;
function captureArenaPreview() {
  if (previewBusy) return;
  const id = previewQueue[0];
  if (arena.layout !== id) arena.setLayout(id);
  applyPalette(id);
  previewBusy = true;
  renderer.compileAsync(scene, previewCam).catch(() => {}).then(() => {
    previewBusy = false;
    if (previewQueue[0] !== id || screen === 'none' || match) return; // left the menus meanwhile
    shootArenaPreview();
  });
}
/** A still of an arena from a given camera (jpeg data URL). */
function shootArena(id: LayoutId, sh: { pos: [number, number, number]; look: [number, number, number]; fov: number }, w = 640, h = 360, q = 0.85) {
  if (arena.layout !== id) arena.setLayout(id);
  applyPalette(id);
  const W = renderer.domElement.width, H = renderer.domElement.height;
  const cw = Math.min(W, (H * 16) / 9), ch = (cw * 9) / 16;
  // Full-canvas camera whose centred 16:9 crop has the shot's field of view.
  previewCam.aspect = W / H;
  previewCam.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(sh.fov / 2)) * (H / ch)));
  previewCam.position.set(...sh.pos);
  previewCam.lookAt(...sh.look);
  previewCam.updateProjectionMatrix();
  const blurWas = post.blur, flash = grade.uniforms.flash.value;
  post.blur = 0; grade.uniforms.flash.value = 0;
  post.camera = previewCam;
  if (postOn) post.render(); else renderer.render(scene, previewCam);
  post.camera = vcam.cam;
  post.blur = blurWas; grade.uniforms.flash.value = flash;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d')!.drawImage(renderer.domElement, (W - cw) / 2, (H - ch) / 2, cw, ch, 0, 0, w, h);
  return c.toDataURL('image/jpeg', q);
}
function shootArenaPreview() {
  const id = previewQueue.shift()!;
  const url = shootArena(id, PREVIEW_SHOT[id]);
  arenaPreviews.set(id, url);
  if (!previewQueue.length && previewRestore) {
    if (arena.layout !== previewRestore) arena.setLayout(previewRestore);
    applyPalette(previewRestore);
    previewRestore = null;
  }
  if (PHONE) arena.trim();
  menu.querySelectorAll<HTMLImageElement>(`img[data-prev="${id}"]`).forEach((img) => { img.src = url; img.classList.remove('wait'); });
}

const fx = new FX(scene);
fx.vfx = new VFX(scene, '');
const arena = new Arena(scene, fx);
const vcam = new VersusCamera(window.innerWidth / window.innerHeight);
// Bloom: hazy highlights on lamps, sparks, explosions and power effects. First thing dropped when slow.
// Multisampled scene target, one final pass (post.ts). Motion blur only switches on for fast moves and big impacts.
const isTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
if (isTouch) sun.shadow.mapSize.set(LIGHT ? 1024 : 1536, LIGHT ? 1024 : 1536);
const post = new Post(renderer, scene, vcam.cam, LIGHT ? 2 : 4, PHONE ? 0.5 : 1);
const bloom = post.bloom, grade = { uniforms: post.uniforms };
let bloomOn = !new URLSearchParams(location.search).has('nobloom');
let postOn = !new URLSearchParams(location.search).has('nopost');
const hud = new HUD(document.getElementById('hud')!);
hud.show(false);
// Training room + guided tutorial (training.ts, tutorial.ts): hooks in startMatch, simTick, the frame loop and menus.
const trainer = new Training(vcam);
const tutorial = new Tutorial(trainer);
tutorial.onComplete = () => { paused = true; showScreen('tutdone'); };
const trials = new Trials(trainer);
/** Fighter trials: the fighter whose trials the screen shows, and the trial to start. */
let trialFighter = 'tether', trialIdx = 0;
const keysHint = document.createElement('div');
keysHint.className = 'keys';
document.getElementById('hud')!.appendChild(keysHint);
const perfEl = document.createElement('div');
perfEl.id = 'perf';
perfEl.style.display = new URLSearchParams(location.search).has('perf') ? '' : 'none';
document.getElementById('hud')!.appendChild(perfEl);
/** Settings → Show FPS: frames per second and the current graphics level. */
const fpsEl = document.createElement('div');
fpsEl.className = 'fps-tag';
document.body.appendChild(fpsEl);
let showFps = false, fpsAt = 0, fpsN = 0;
function setShowFps(on: boolean) { showFps = on; fpsEl.classList.toggle('on', on); try { localStorage.setItem('bl.fps', on ? '1' : '0'); } catch { /* */ } }
try { if (localStorage.getItem('bl.fps') === '1') setShowFps(true); } catch { /* */ }

installKeyboard();
const touchRoot = document.getElementById('touch')!;
installTouch(touchRoot);

// Grab-target markers: show what X will pick up or grapple right now.
const markers = [a11y.playerColor(0), a11y.playerColor(1)].map((c) => {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.72, 4), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }));
  m.rotation.x = -Math.PI / 2;
  m.visible = false;
  scene.add(m);
  return m;
});

function fitView() {
  const w = window.innerWidth, h = window.innerHeight, aspect = w / h;
  renderer.setSize(w, h);
  post.resize();
  vcam.cam.aspect = aspect;
  // Wide landscape: the horizontal view is wider, so frame closer (fighters read bigger on phones).
  // Small screens get a little extra zoom; portrait pulls back so both fighters fit.
  const wide = aspect > 1.6 ? THREE.MathUtils.clamp(Math.sqrt(1.6 / aspect), 0.8, 1) : aspect < 1 ? 1.25 : 1;
  vcam.zoomMul = wide * (h < 500 && aspect > 1 ? 0.92 : 1);
  vcam.cam.fov = aspect < 1 ? 66 : 57;
  vcam.cam.updateProjectionMatrix();
  document.body.classList.toggle('landscape-short', aspect > 1 && h < 560);
  // Big monitors: menus and the HUD are laid out for about 1280×720, so they grow with the window (index.html, --ui). Touch screens keep 1.
  const ui = window.matchMedia('(pointer: coarse)').matches ? 1 : THREE.MathUtils.clamp(Math.min(w / 1300, h / 740), 1, 4);
  document.documentElement.style.setProperty('--ui', ui.toFixed(3));
}
window.addEventListener('resize', fitView);
window.addEventListener('orientationchange', () => setTimeout(fitView, 250));
fitView();

/** On phones: go fullscreen and lock to landscape when a match starts (needs a user gesture; silently ignored where unsupported). */
function goLandscape() {
  if (NATIVE) return; // the apps already fill the screen, and on iOS 26 asking WebKit for fullscreen kills the app
  if (!(('ontouchstart' in window) || navigator.maxTouchPoints > 0)) return;
  const el = document.documentElement as any;
  if (document.fullscreenElement || !el.requestFullscreen) return;
  el.requestFullscreen({ navigationUI: 'hide' }).then(() => (window.screen.orientation as any)?.lock?.('landscape')).catch(() => {});
}

// ============================================================ app state
type Mode = 'cpu' | 'versus' | 'online' | 'training' | 'tutorial' | 'trials' | 'ffa' | 'tag';
interface Setup { mode: Mode; p1: string; p2: string; diff: Difficulty; p1Human: boolean; arena: LayoutId; lives: number; alts: [string, string]; mods: Mods; tagVs: 'cpu' | 'versus'; partners: [string, string] }
const setup: Setup = { mode: 'cpu', p1: 'tether', p2: 'basalt', diff: 'normal', p1Human: true, arena: 'rooftop', lives: 1, alts: ['', ''], mods: {}, tagVs: 'cpu', partners: ['', ''] };
/** 2v2 Tag: each side's partner (picked on fighter select; defaults to someone not already on the floor). */
function tagPartners(): [string, string] {
  const [a, b] = setup.partners;
  const pa = a && a !== setup.p1 ? a : defaultPartner(setup.p1, [setup.p2]);
  const pb = b && b !== setup.p2 ? b : defaultPartner(setup.p2, [setup.p1, pa], 1);
  return (setup.partners = [pa, pb]);
}
try { const m = JSON.parse(localStorage.getItem('bl.mods') || '{}'); for (const [k] of MOD_LIST) if (m[k]) setup.mods[k] = true; } catch { /* storage optional */ }
/** Party modifiers apply to local versus / CPU matches only (not arcade, online, training or the tutorial). */
/** Versus picks its opponent from the controllers: Player 2 when a second pad is connected, the CPU otherwise. */
let vsAuto = false;
const twoPads = () => connectedPads().length >= 2;
const vsAutoMode = () => (twoPads() ? 'versus' as const : 'cpu' as const);
/** While picking a Versus match (and not overridden), follow pads connecting / leaving. True if it switched. */
function vsAutoSwitch() {
  if (match || (!vsAuto && !twoPads()) || (setup.mode !== 'cpu' && setup.mode !== 'versus' && setup.mode !== 'tag') || arcade.picking || survival.picking || arcade.run || survival.run) return false;
  const m = vsAutoMode();
  if (m === (setup.mode === 'tag' ? setup.tagVs : setup.mode)) return false;
  if (setup.mode === 'tag') setup.tagVs = m; else setup.mode = m;
  vsAuto = true;
  toast(m === 'versus' ? 'Second controller: Player 2 picks the other fighter' : 'Back to the CPU');
  return true;
}
/** The right-hand side is the computer (or a training dummy), not a player. */
const foeIsCpu = () => setup.mode === 'cpu' || setup.mode === 'ffa' || setup.mode === 'training' || setup.mode === 'tutorial' || setup.mode === 'trials' || (setup.mode === 'tag' && setup.tagVs === 'cpu');
/** Whether to offer the choice: two controllers are always two players, and a phone without them is always vs the CPU (a computer can share its keyboard). */
const canP2 = () => !PHONE && !twoPads();
/** Free-for-all: fighter select is picking the player's fighter (the other three seats are CPUs). */
let ffaPicking = false;
const modsAllowed = () => (setup.mode === 'cpu' || setup.mode === 'versus' || setup.mode === 'ffa' || setup.mode === 'tag') && !arcade.run && !arcade.picking && !survival.run && !survival.picking;
try { const l = Number(localStorage.getItem('bl.lives')); if ([1, 2, 3, 5].includes(l)) setup.lives = l; } catch { /* storage optional */ }
let match: Match | null = null;
let cpus: (CPU | null)[] = [null, null];
// One per fighter (Survival has up to 8: the player and the monster slots).
const trackers = Array.from({ length: 10 }, () => new EdgeTracker());
/** CPU controllers for a match: the CPU seat in CPU modes; every seat but the player's in a free-for-all. */
/** Free-for-all seats: seat 1 is always player 1; seats 2–4 are players on pads 2–4 when those are connected
 *  (read at the start of each match), CPUs otherwise. Labels for the HUD/results: P1…P4 or CPU. */
let ffaHuman: boolean[] = [true, false, false, false];
function ffaSeatsFor(pads: number[]): string[] {
  let n = 1;
  return [0, 1, 2, 3].map((i) => (i === 0 ? 'P1' : pads.includes(i) ? `P${++n}` : 'CPU'));
}
function makeCpus(m: Match): (CPU | null)[] {
  if (survival.run) return m.fighters.map((f) => (f.def.mob ? new CPU(f, m, 'normal') : null));
  if (partyCfg) return m.fighters.map((f, i) => ((partyCfg!.owners[i] ?? -1) < 0 ? new CPU(f, m, partyCfg!.diff) : null));
  if (m.tag) return m.fighters.map((f) => (m.teams[f.idx] === 1 && setup.tagVs === 'cpu' ? new CPU(f, m, setup.diff) : null));
  if (m.multi) return m.fighters.map((f, i) => (i === 0 || ffaHuman[i] ? null : new CPU(f, m, setup.diff)));
  return [null, setup.mode === 'cpu' ? new CPU(m.fighters[1], m, setup.diff) : null];
}
let paused = false;
/** After un-pausing: a 3-2-1 countdown (ms left) before the fight goes on; the sim holds while it runs. Online, both
 *  players count down when the pause ends (whoever paused). */
const RESUME_MS = 3000;
let resumeCd = 0, onlinePausedPrev = false, resumePausePrev = false;
const resumeEl = document.createElement('div');
resumeEl.id = 'resumecd';
document.body.appendChild(resumeEl);
type Screen = 'board' | 'party' | 'start' | 'title' | 'mode' | 'select' | 'map' | 'result' | 'pause' | 'moves' | 'settings' | 'credits' | 'padsetup' | 'online' | 'profile' | 'friends' | 'training' | 'tutdone' | 'trials' | 'arcade' | 'vscard' | 'rewards' | 'none';
// Boot on Press Start (loading): anything that redraws the current screen before the models and portraits are in
// (a resize or phone rotation, a pad connecting) used to draw the title menu with blank pictures first.
let screen: Screen = 'start' as Screen;
/** Models, props and portraits are loaded (Press Start works). */
let assetsReady = false;
/** Test/automation override: when set, replaces a player's raw input each tick. */
const forced: (RawState | null)[] = [null, null];
/** Online party match (party.ts) being played: who drives each fighter, names, rules. */
let partyCfg: PartyCfg | null = null;
/** Replays (replay.ts): the recorder keeps the last fight; `replay` is set while one plays back. */
const recorder = new Recorder();
let replay: Player | null = null;
let replayRep: Replay | null = null;
let partySeat = -1;
let simSpeed = 1;
let manualStep = false;
/** Presentation-only combat feel: finisher/K.O. slow-mo (offline only), white flash, boom, rumble (feel.ts). */
const feel = new Feel();
const rumbleSeat = (b?: DeviceBinding) => (b?.gamepad === 'any' ? 0 : b?.gamepad ?? null);
feel.padFor = (i) => (setup.mode === 'online' ? (i === online.side ? rumbleSeat(bindings()[0]) : null) : cpus[i] ? null : rumbleSeat(bindings()[i]));

function bindings(): DeviceBinding[] {
  if (setup.mode === 'ffa') return ffaHuman.map((h, i) => (i === 0 ? { keyboard: ffaHuman.some((x, k) => k > 0 && x) ? [0] : [0, 1], gamepad: ffaHuman.some((x, k) => k > 0 && x) ? 0 : 'any', touch: true } : h ? { keyboard: [], gamepad: i, touch: false } : { keyboard: [], gamepad: null, touch: false }));
  if (setup.mode !== 'versus' && !(setup.mode === 'tag' && setup.tagVs === 'versus')) return [{ keyboard: [0, 1], gamepad: 'any', touch: true }, { keyboard: [], gamepad: null, touch: false }];
  return [{ keyboard: [0], gamepad: 0, touch: true }, { keyboard: [1], gamepad: 1, touch: false }];
}

/** False while an online match's shaders are compiling (the frame loop then skips drawing the scene). */
let sceneWarm = true;
/** Test-only: ?norender skips drawing the 3D scene (protocol/netcode tests on machines without a real GPU). */
const noRender = new URLSearchParams(location.search).has('norender');
let intro: FightIntro | null = null;
let lastIntroT = -1;
let introsOn = true, voicesOn = true;
try { introsOn = localStorage.getItem('bl.intros') !== '0'; voicesOn = localStorage.getItem('bl.voices') !== '0'; } catch { /* storage optional */ }
/** Camera distance setting: 70 % (closer) … 140 % (wider), 10 % steps, saved per device. */
const ZOOM_MIN = 0.7, ZOOM_MAX = 1.4;
let camZoom = 1;
try { const z = Number(localStorage.getItem('bl.zoom')); if (z >= ZOOM_MIN && z <= ZOOM_MAX) camZoom = z; } catch { /* storage optional */ }
vcam.userZoom = camZoom;
function setZoom(z: number) {
  camZoom = Math.round(THREE.MathUtils.clamp(z, ZOOM_MIN, ZOOM_MAX) * 10) / 10;
  vcam.userZoom = camZoom;
  try { localStorage.setItem('bl.zoom', String(camZoom)); } catch { /* */ }
}
const introEl = document.getElementById('intro')!;
const finCine = new FinisherCine(document.body);
const survHud = document.createElement('div');
survHud.id = 'survhud';
document.body.appendChild(survHud);
let survHudKey = '';
function updateSurvivalHud() {
  const html = match && screen === 'none' ? survivalHud(match, partyCfg ? Math.max(0, partyCfg.owners.indexOf(partySeat)) : 0) : '';
  document.getElementById('hud')?.classList.toggle('horde', !!match?.horde);
  if (html === survHudKey) return;
  survHudKey = html; survHud.innerHTML = html; survHud.classList.toggle('on', !!html);
}
/** The second-finisher prompt names the local player's button (not for CPUs or the online opponent). */
finCine.altPrompt = (f) => {
  if (!match || replay || cpus[f.idx]) return null;
  if (online.active ? f.idx !== online.side : f.idx !== 0 && setup.mode !== 'versus') return null;
  return lastInputKind === 'pad' ? 'D-pad ▼' : lastInputKind === 'touch' ? '▼' : keyName(kbKey(f.idx === 1 && setup.mode === 'versus' ? 1 : 0, 'down'));
};
const ffaHud = new FfaHud(document.body);
/** Everything the view needs for an arena layout (match start, and a breakthrough into the next zone). */
/**
 * Pre-build the zone this arena breaks through into (and compile its shaders), so a breakthrough mid-fight
 * switches instantly. Runs while a match loads and at round intros; free once built.
 */
/**
 * Compile the scene's shaders for the way frames are really drawn: into the post-processing target when it is on
 * (linear colour output). Compiling against the canvas built the sRGB variants instead, so the real ones still
 * compiled on the first frame — after a breakthrough, a long freeze.
 */
function compileScene(async = false): Promise<unknown> {
  // three's compile() keys every material with whatever clipping state the last draw left (it doesn't work it out per
  // material as a real draw does). The arena's static materials carry the cut-away planes, everything else none, so
  // compile in two passes with the state primed by a 1-pixel draw of a material of each kind.
  const prev = renderer.getRenderTarget(), target = postOn ? post.target : null;
  const prime = (mat: THREE.Material) => { primeMesh.material = mat; renderer.setRenderTarget(primeRT); renderer.render(primeScene, vcam.cam); renderer.setRenderTarget(target); };
  // Each pass compiles some of the scene's children, lifted out of it for the call (three gathers lights from both
  // the compiled root and the scene: lifted out, every light counts once, as in a real draw).
  const all = scene.children;
  const go = (roots: THREE.Object3D[]) => {
    const holder = new THREE.Group();
    holder.children = roots;
    scene.children = all.filter((c) => !roots.includes(c));
    try { return async ? renderer.compileAsync(holder, vcam.cam, scene) : (renderer.compile(holder, vcam.cam, scene), Promise.resolve()); }
    finally { scene.children = all; }
  };
  const jobs: Promise<unknown>[] = [];
  try {
    primeCut.clippingPlanes = arena.cutPlanes;
    prime(primeCut);
    jobs.push(go([arena.static]));
    prime(primePlain);
    jobs.push(go(all.filter((c) => c !== arena.static)));
  } finally { scene.children = all; renderer.setRenderTarget(prev); }
  return Promise.all(jobs);
}
const primeScene = new THREE.Scene(), primeRT = new THREE.WebGLRenderTarget(1, 1);
const primeCut = new THREE.MeshBasicMaterial({ clipIntersection: true }), primePlain = new THREE.MeshBasicMaterial();
const primeMesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(new THREE.PlaneGeometry(0.001, 0.001), primePlain);
primeMesh.frustumCulled = false; primeScene.add(primeMesh);
let prewarmed = '';
/** The zone last drawn, and whether drawing waits for a new zone's shaders (breakthrough). */
let zoneSeen = '', zoneHold = false;
function prewarmZone() {
  if (!match?.breakthroughs) return;
  const cur = arena.layout, to = BREAKTHROUGH[cur]?.to;
  // Once per zone per match (the fighters' shaders differ from match to match): built or not, compile it.
  if (!to || prewarmed === `${match.fighters.map((f) => f.def.id).join()}>${to}`) return;
  prewarmed = `${match.fighters.map((f) => f.def.id).join()}>${to}`;
  arena.prewarm(to, () => { applyPalette(to); try { compileScene(); } catch { /* best effort */ } });
  applyPalette(cur);
}
const soon = (p: Promise<unknown>, ms = 8000) => Promise.race([p, new Promise((r) => setTimeout(r, ms))]);
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r(null)));
const warmRT = new THREE.WebGLRenderTarget(64, 64, { type: THREE.HalfFloatType });
/**
 * Draw the whole scene once into a tiny target: everything in it uploads its buffers and textures now, solid and faded,
 * instead of on the first frame that shows it (that was most of the breakthrough freeze).
 */
function warmDraw() {
  const prev = renderer.getRenderTarget(), culled: THREE.Object3D[] = [];
  scene.traverse((o) => { if (o.frustumCulled) { o.frustumCulled = false; culled.push(o); } });
  try {
    renderer.setRenderTarget(postOn ? warmRT : null);
    arena.forceFade(true); renderer.render(scene, vcam.cam);
    arena.forceFade(false); renderer.render(scene, vcam.cam);
    eachTexture(scene, (t) => { if (t.image) renderer.initTexture(t); });
  } catch (e) { console.warn('warm draw failed', e); }
  finally { for (const o of culled) o.frustumCulled = true; renderer.setRenderTarget(prev); }
}
/** The breakthrough zone's shaders (in the background), then its buffers and textures. */
async function warmZone(live: () => boolean) {
  const m = match!, cur = arena.layout, to = m.breakthroughs ? BREAKTHROUGH[cur]?.to : undefined;
  const key = `${m.fighters.map((f) => f.def.id).join()}>${to}`;
  if (to && prewarmed !== key) {
    prewarmed = key;
    let job: Promise<unknown> = Promise.resolve();
    arena.prewarm(to, () => { applyPalette(to); job = compileScene(true); });
    applyPalette(cur);
    await soon(job);
    if (!live() || arena.layout !== cur) return;
    arena.prewarm(to, () => { applyPalette(to); warmDraw(); });
    applyPalette(cur);
    zoneReady = readyKey(to);
  }
  // Its camera collision grid too: built during the breakthrough it cost about a second of slow frames on a phone.
  if (!to || gridBusy) return;
  gridBusy = true;
  try { while (live() && arena.layout === cur && !match?.breakthrough && !arena.camColliderAhead(to, warming || !sceneWarm ? 10 : 3)) await nextFrame(); } finally { gridBusy = false; }
}
let gridBusy = false, zoneReady = '';
/** What a zone's prepared shaders depend on: the fighters, the zone, and the settings that change every shader. */
const readyKey = (id: string) => `${match?.fighters.map((f) => f.def.id).join()}>${id}|${renderer.shadowMap.enabled}|${postOn}`;
/** Everything the match will show, the breakthrough zone included, made ready on the GPU without blocking the page. */
async function warmMatch(live: () => boolean) {
  await nextFrame(); await nextFrame(); // let the overlay paint first
  if (!live()) return;
  step('loading: shaders');
  await soon(compileScene(true));
  if (!live()) return;
  step('loading: models and textures');
  warmDraw();
  if (LIGHT) return; // the next zone waits until it's broken into: less to hold at once
  step('loading: next zone');
  await nextFrame();
  if (!live()) return;
  await warmZone(live);
  if (!live()) return;
  step('loading: effects');
  if (postOn) { const b = post.blur; post.blur = 0.5; post.render(); post.blur = b; post.render(); } // the blur shader and its buffers
}
/** Offline matches load behind this overlay; the fight (and its intro) starts when everything is ready. */
const warmEl = document.createElement('div');
warmEl.className = 'warm-load';
warmEl.innerHTML = '<img class="s0" alt=""><img class="s1" alt=""><img class="s2" alt=""><div class="wl-txt"><b></b><small>Loading…</small></div>';
/** The loading cinematic's camera shots (stills, tools/arena-shots.cjs): CSS moves them, so they keep moving while the page is busy. */
function setLoadCine(id: LayoutId) {
  if (warmEl.dataset.id === id) return;
  warmEl.classList.toggle('lite', LIGHT); // one still, not moving
  warmEl.dataset.id = id;
  warmEl.querySelectorAll('img').forEach((im, i) => { if (!LIGHT || i === 0) im.src = `previews/load/${id}-${i}.jpg`; });
  warmEl.querySelector('b')!.textContent = LAYOUTS.find((l) => l.id === id)?.name ?? '';
}
document.body.appendChild(warmEl);
let warming = false, warmToken = 0, warmMatches = true;
function endWarm() { warmToken++; if (!warming) return; warming = false; sceneWarm = true; musicAhead(); }
let lastCine = '';
function startWarm(then: () => void) {
  const tok = ++warmToken, live = () => tok === warmToken && !!match;
  musicAhead(4);
  warming = true; sceneWarm = false;
  const again = lastCine === arena.layout; lastCine = arena.layout;
  Promise.all([warmMatch(live), new Promise((r) => setTimeout(r, again ? 900 : 2700))]) // all three shots, one on a rematch
   .catch((e) => console.warn('warm-up failed', e)).then(() => { if (!live()) return; endWarm(); acc = 0; step('fight'); then(); });
}
/**
 * Finishers play at FINISHER_PACE of normal speed (fewer sim ticks per second, the same ticks: presentation only) so
 * every move of a fighter's best sequence reads. Online play keeps real time (both sides tick in lockstep).
 */
/** Finishers play at half speed offline (presentation only: same ticks, fewer per second) so the moves read. */
const FINISHER_PACE = 0.5;
function finisherPace() { return match && !online.active && !partyCfg && match.fighters.some((f) => f.state === 'finisher') ? FINISHER_PACE : 1; }
function arenaView(id: LayoutId) {
  applyPalette(id);
  vcam.zLimit = id === 'overpass' ? 5.8 : Infinity;
  vcam.deck = { hw: BOUNDS.hw, hd: BOUNDS.hd, circle: SHAPE.circle };
  vcam.anchor = CAM_ANCHORS[id] ?? null;
  vcam.maxY = id === 'overpass' ? arena.ceiling - 0.3 : Infinity;
  vcam.room = arena.enclosed ? { hw: BOUNDS.hw - 0.3, hd: BOUNDS.hd - 0.3 } : null;
}
/** Active party modifiers, shown small under the HUD's centre during the match. */
const modTag = document.createElement('div');
modTag.className = 'mod-tag';
document.getElementById('hud')?.appendChild(modTag);
function showModTag() {
  const on = MOD_LIST.filter(([k]) => match?.mods[k]).map(([, n]) => n);
  modTag.textContent = on.join(' · ');
  modTag.style.display = on.length ? '' : 'none';
}
function endIntro() { endWarm(); if (intro) { intro.finish(); intro = null; } if (victory) { victory.finish(); victory = null; } victoryDone = false; }
/** Victory cinematic after the final K.O. (presentational only; skipped when intros are off or for test matches). */
let victory: VictoryCine | null = null, victoryDone = false, matchCine = false;
let breakCine: BreakCine | null = null;
let btLogged = false, btProgs = 0;
function startMatch(withIntro = true, seed?: number) {
  endIntro();
  gfxForMatch();
  const practice = setup.mode === 'training' || setup.mode === 'tutorial' || setup.mode === 'trials';
  if (practice) withIntro = false;
  trainer.end(); tutorial.end(); trials.end();
  sceneWarm = true;
  if (match) match.dispose();
  if (setup.mode === 'online' && online.session) { const os = online.session; setup.alts[online.side] = validAlt(os.me.alt); setup.alts[1 - online.side] = validAlt(os.them.alt); } // colours from the lobby picks
  if (setup.mode !== 'cpu' && partyCfg?.mode !== 'survival') { arcadeEnd(); survivalEnd(); }
  // Alt colours are visual only (skinDef keeps every gameplay field); Arcade's last rung is the boss.
  const d: CharacterDef[] = replayRep ? replayRep.setup.fighters.map((id, i) => (replayRep!.setup.special[i] === 'boss' ? bossDef() : skinDef(charById(id), replayRep!.setup.alts[i] ?? '')))
    : partyCfg ? (survival.run ? survivalDefs(partyCfg.fighters.map((id, i) => skinDef(charById(id), partyCfg!.alts[i] ?? '')))! : partyCfg.fighters.map((id, i) => skinDef(charById(id), partyCfg!.alts[i] ?? '')))
    : setup.mode === 'ffa'
    ? ffaLineup(setup.p1).map((id, i) => skinDef(charById(id), i === 0 ? setup.alts[0] : ''))
    : setup.mode === 'tag' ? [skinDef(charById(setup.p1), setup.alts[0]), skinDef(charById(setup.p2), setup.alts[1]), ...tagPartners().map((id) => charById(id))]
    : survival.run ? survivalDefs(skinDef(charById(setup.p1), setup.alts[0]))!
    : [skinDef(charById(setup.p1), setup.alts[0]), arcadeOppDef() ?? skinDef(charById(setup.p2), setup.alts[1])];
  if (setup.mode === 'ffa' || setup.mode === 'tag') withIntro = false; // the fight intro is a one-on-one
  if (partyCfg) ffaHuman = [0, 1, 2, 3].map((i) => (partyCfg!.owners[i] ?? -1) >= 0);
  else if (setup.mode === 'ffa') { const pads = connectedPads(); padSeatsCompact(); ffaHuman = [0, 1, 2, 3].map((i) => i === 0 || i < pads.length); }
  if (arena.layout !== setup.arena) arena.setLayout(setup.arena);
  arenaView(setup.arena);
  step('loading: start');
  setLoadCine(arena.layout);
  // Camera collision against this arena's buildings and solids (built once per layout, cached by the arena;
  // time-sliced: finished by the frame loop over the next frames if it isn't cached yet).
  vcam.collider = arena.camColliderStep(6);
  vcam.deck = { hw: BOUNDS.hw, hd: BOUNDS.hd, circle: SHAPE.circle };
  match = new Match(scene, arena, fx, vcam, d);
  if (setup.mode === 'tag') match.setTag(true);
  match.breakthroughs = !practice && !survival.run;
  match.onArenaChange = (id) => { const t0 = performance.now(); arenaView(id); vcam.collider = null; startMusic('fight', id); if (online.active || party.active) netlog(`arena → ${id} (view ${Math.round(performance.now() - t0)} ms, built: ${arena.isBuilt(id)})`); };
  const netMatch = setup.mode === 'online' || !!partyCfg, warm = warmMatches && !netMatch && !replayRep && !manualStep && !noRender;
  if (!warm && !netMatch) prewarmZone();
  arena.trim(match.breakthroughs ? BREAKTHROUGH[arena.layout]?.to : undefined);
  feel.clear(); feel.attach(match);
  if (seed !== undefined) match.restart(seed);
  match.setLives(arcade.run ? ARCADE_LIVES : survival.run || match.tag ? 1 : setup.lives);
  match.mods = modsAllowed() && !partyCfg ? { ...setup.mods } : {};
  if (replayRep) { const rs = replayRep.setup; match.setLives(rs.lives); match.mods = { ...rs.mods }; match.breakthroughs = rs.breakthroughs; match.hazards = rs.hazards; match.restart(rs.seed); }
  showModTag();
  cpus = replayRep ? [] : makeCpus(match);
  if (match.multi) match.breakthroughs = false;
  trackers.forEach((t) => t.reset());
  const me = nameOr('YOU'), them = online.theirName || 'ONLINE';
  if (practice) { trainer.begin(match); if (setup.mode === 'tutorial') tutorial.begin(match); if (setup.mode === 'trials') trials.begin(match, trialIdx); }
  if (partyCfg) hud.setNames(match, [partyCfg.names[0] ?? 'P1', partyCfg.names[1] ?? 'P2']); else hud.setNames(match, practice ? [me, setup.mode === 'tutorial' ? 'TUTORIAL' : setup.mode === 'trials' ? 'TRIALS' : 'DUMMY'] : setup.mode === 'cpu' ? [me, arcade.run ? arcadeCpuLabel() : survival.run ? 'MONSTERS' : `CPU · ${setup.diff}`] : setup.mode === 'online' ? (online.side === 0 ? [me, them] : [them, me]) : setup.mode === 'tag' && setup.tagVs === 'cpu' ? [me, `CPU · ${setup.diff}`] : [playerName ? `${playerName} · P1` : 'PAD 1 / WASD', 'PAD 2 / ARROWS']);
  hud.setTags(['P1', !partyCfg && foeIsCpu() ? 'CPU' : 'P2']);
  hud.show(true);
  keysHint.innerHTML = keysLine(0) + (setup.mode === 'versus' || (setup.mode === 'tag' && setup.tagVs === 'versus') ? '<br>P2: ' + keysLine(1) : '') + (setup.mode === 'tag' ? '<br>Tag: hold Guard + press Jump' : '');
  if (connectedPads().length) noteInput('pad');
  updateControlOverlay();
  paused = false;
  showScreen('none');
  startMusic('fight', setup.arena);
  setIntensity(0);
  matchCine = introsOn && withIntro;
  const m = match, begin = () => { if (introsOn && withIntro && match === m) intro = new FightIntro(m, vcam, introEl, voicesOn); };
  if (warm) startWarm(begin); else begin();
}

// ------------------------------------------------------------ online play (see online.ts / netplay.ts / net.ts)
const online = new Online({
  show: (s) => showScreen(s as Screen),
  rerender: () => onlineRefresh(),
  toast: (m) => toast(m),
  startMatch: (cfg: MatchCfg) => {
    setup.mode = 'online'; setup.p1 = cfg.p1; setup.p2 = cfg.p2; setup.arena = layoutOr(cfg.arena); setup.lives = cfg.lives;
    goLandscape();
    startMatch(false, cfg.seed);
    sceneWarm = false; // the frame loop stops drawing the scene until its shaders are compiled
    if (match) match.introT = 100000; // fighters hold still until the synced intro / fight
  },
  warmup: async () => {
    // Measured: building the match takes ~150 ms, but its first frame compiled ~70 new shader programs (new
    // fighters' body shaders, lights, shadows, post) synchronously: many seconds of frozen screen on a phone, and
    // the intro clock ran on one side while the other was still frozen. Compile them off the critical path now,
    // behind the "Loading arena…" overlay, then draw one frame (shadow/post variants) before saying we're loaded.
    const t = performance.now();
    const wm = match;
    try { await warmMatch(() => !!match && match === wm); } catch (e) { console.warn('warm-up failed', e); }
    netlog(`shaders compiled in ${Math.round(performance.now() - t)} ms (${renderer.info.programs?.length ?? '?'} programs)`);
    sceneWarm = true;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null))));
    while (!vcam.collider) await new Promise((r) => requestAnimationFrame(() => r(null))); // camera collision grid (built by the frame loop)
    await Promise.race([introVoicesReady(), new Promise((r) => setTimeout(r, 4000))]); // intro timing uses the voice manifest
  },
  playIntro: () => {
    if (!match || !introsOn) return false;
    matchCine = true;
    intro = new FightIntro(match, vcam, introEl, voicesOn, true);
    return true;
  },
  cutIntro: () => { if (intro) { intro.finish(); intro = null; } },
  match: () => match,
  simulate: (pair) => {
    forced[0] = pair[0]; forced[1] = pair[1]; simTick(); forced[0] = forced[1] = null;
    // Every online 1v1 is rated: report the final result once (match id = room + seed; both sides send the same
    // final-state checksum). Needs both friend codes.
    const s = online.session;
    if (match?.ended && match.finalBout && s?.them.fid && rankedSent !== match.seed) {
      rankedSent = match.seed;
      const mine = match.ended.winner.idx === online.side;
      void reportResult({ match: `${online.code}-${match.seed}`, id: friends.id, opp: s.them.fid, winner: mine ? friends.id : s.them.fid, sum: (checksum(match) >>> 0).toString(16), name: playerName });
    }
  },
  sample: () => {
    if (!match || (screen !== 'none' && screen !== 'pause')) return emptyRaw();
    if (screen === 'pause') return emptyRaw();
    const raw = readDevices(bindings()[0]);
    // Pause isn't part of the synced input; it opens this side's menu, which pauses the match for both players.
    const pz = raw.pause && !onlinePausePrev; onlinePausePrev = raw.pause;
    if (pz && online.phase === 'fight' && !match.ended) { paused = true; showScreen('pause'); return emptyRaw(); }
    return toCanonical(raw, vcam.fwd, vcam.right);
  },
  onFight: () => { trackers.forEach((t) => t.reset()); paused = false; if (screen !== 'none' && screen !== 'pause') showScreen('none'); },
  leave: () => { endIntro(); sceneWarm = true; if (match) { match.dispose(); match = null; } hud.show(false); touchRoot.classList.add('off'); paused = false; setup.mode = 'cpu'; startMusic('menu'); },
});
let rankedSent = -1;
let rankFetching = false;
/** Quick Match: random opponent over the relay; it hosts/joins an ordinary room, then the online lobby takes over. */
const qm = new QuickMatch({
  host: () => { online.host(); return online.code; },
  join: (code) => online.join(code),
  drop: () => { online.close(); online.error = ''; if (qm.searching) showScreen('online'); },
  connected: () => online.connected,
  onChange: () => { if (screen === 'online') rerender(); },
});
ranked.onChange = () => { if (screen === 'online' || screen === 'result' || screen === 'profile' || screen === 'board') rerender(); };
// ------------------------------------------------------------ party rooms (party.ts): online free-for-all / 2v2 Tag
let partyPausePrev = false;
const party = new Party({
  show: (s) => showScreen(s as Screen),
  rerender: () => { if (screen === 'party' || screen === 'result') rerender(); },
  toast: (m) => toast(m),
  startMatch: (cfg, seat) => {
    partyCfg = cfg; partySeat = seat;
    setup.mode = cfg.mode === 'survival' ? 'ffa' : cfg.mode; setup.arena = layoutOr(cfg.arena); setup.diff = cfg.diff; setup.lives = cfg.lives;
    // Survival co-op: the players against the monsters (survival.ts), the same run on every machine.
    if (cfg.mode === 'survival') survivalBeginCoop(cfg.fighters, cfg.names, layoutOr(cfg.arena)); else survivalEnd();
    goLandscape();
    startMatch(false, cfg.seed);
    if (match && survival.run) { survivalStart(match); hud.setNames(match, [cfg.names[0] ?? 'P1', 'MONSTERS']); }
    sceneWarm = false;
    if (match) match.introT = 100000; // everyone holds still until all are loaded
    showScreen('none');
  },
  warmup: async () => {
    const wm = match;
    try { await warmMatch(() => !!match && match === wm); } catch (e) { console.warn('warm-up failed', e); }
    sceneWarm = true;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null))));
    while (!vcam.collider) await new Promise((r) => requestAnimationFrame(() => r(null)));
  },
  match: () => match,
  simulate: (raws) => {
    const c = partyCfg;
    if (!c || !match) return;
    for (let i = 0; i < match.fighters.length; i++) forced[i] = (c.owners[i] ?? -1) >= 0 ? raws[c.owners[i]] : null;
    simTick();
    for (let i = 0; i < forced.length; i++) forced[i] = null;
  },
  sample: () => {
    if (!match) return emptyRaw();
    if (party.members[party.seat]?.spec || party.seat < 0) return emptyRaw();
    const raw = readDevices({ keyboard: [0, 1], gamepad: 'any', touch: true });
    // Pause opens this player's menu only; the match keeps running for everyone (this player stands still).
    const pz = raw.pause && !partyPausePrev; partyPausePrev = raw.pause;
    if (pz && screen === 'none' && !match.ended) { showScreen('pause'); return emptyRaw(); }
    if (screen !== 'none') return emptyRaw();
    return toCanonical(raw, vcam.fwd, vcam.right);
  },
  onFight: () => {
    trackers.forEach((t) => t.reset()); paused = false; if (screen !== 'none' && screen !== 'pause') showScreen('none');
    // Survival co-op: the party's restart put every monster slot on the floor; park them again (keeps READY…FIGHT).
    if (match && survival.run && match.tick === 0) { const it = match.introT; survivalStart(match); match.introT = it; }
  },
  leave: () => { endIntro(); sceneWarm = true; if (match) { match.dispose(); match = null; } hud.show(false); touchRoot.classList.add('off'); paused = false; partyCfg = null; survivalEnd(); startMusic('menu'); },
  me: () => ({ name: playerName, fid: friends.id }),
});
// Closing the page leaves the party room at once (tells the others), instead of timing out.
window.addEventListener('pagehide', () => { if (party.active) party.close(); });
// ------------------------------------------------------------ replays (replay.ts)
function practiceMode() { return setup.mode === 'training' || setup.mode === 'tutorial' || setup.mode === 'trials'; }
function replayTitle() {
  if (!match) return 'Replay';
  const names = match.fighters.map((f) => f.def.name);
  return names.length > 2 ? `${match.tag ? '2v2 Tag' : 'Free-for-all'} · ${names.join(', ')}` : `${names[0]} vs ${names[1]}`;
}
/** Replays are offline only (watching one rebuilds the match, which an online room can't allow). */
const canReplay = () => !!((recorder.cur && recorder.cur.ticks > 30) || recorder.last) && !online.active && !party.active && !replay && !survival.run;
let replayBack: () => void = () => {};
function startReplay() {
  recorder.finish();
  const rep = recorder.last;
  if (!rep || !canReplay()) return;
  // Leaving the replay fast-forwards to the end, so the results screen comes back exactly as it was.
  replayBack = () => { showScreen('result'); };
  replayRep = rep;
  replay = new Player(rep);
  setup.arena = rep.setup.arena;
  startMatch(false, rep.setup.seed);
  if (match && rep.setup.tag && !match.tag) match.setTag(true);
  if (match) match.restart(rep.setup.seed);
  hud.setNames(match!, ['REPLAY', rep.setup.title]);
  replayBar.classList.add('on');
  keysHint.style.visibility = 'hidden';
}
function endReplay() {
  if (!replay) return;
  // Fast-forward whatever is left (no drawing), so the match ends where the real one did.
  replay.paused = false;
  let n = 0;
  while (replay && !replay.done && match && n++ < 60 * 60 * 8) simTick();
  replay = null; replayRep = null;
  replayBar.classList.remove('on');
  keysHint.style.visibility = '';
  if (match?.ended) replayBack(); else act('title');
}
/** Adds a Watch replay button to a result screen's button row. */
function withReplay(html: string) { return canReplay() ? html.replace('<div class="row-btns">', '<div class="row-btns"><button class="btn2" data-nav data-act="replay">▶ Watch replay</button>') : html; }
function replayEnd() {
  return `
    <div class="screen result-screen ar-result">
      <div class="result-body ffa-result">
        <p class="kicker">Replay</p>
        <h1 class="result-big">${match?.ended ? `${match.ended.winner.def.name} wins` : 'Replay over'}</h1>
        <p class="sub">${replay?.rep.setup.title ?? ''}</p>
        <div class="row-btns"><button class="btn2 primary" data-nav data-act="replay-again">↻ Watch again</button><button class="btn2" data-nav data-act="replay-exit">Back to the results</button></div>
      </div>
    </div>`;
}
const replayBar = document.createElement('div');
replayBar.id = 'replaybar';
replayBar.innerHTML = '<span class="rb-tag">● REPLAY</span><button class="pill" data-rb="pause">❚❚</button><button class="pill" data-rb="slow">½×</button><button class="pill" data-rb="norm">1×</button><button class="pill" data-rb="fast">2×</button><button class="pill" data-rb="exit">✕ Exit</button><i class="rb-prog"><s></s></i>';
document.body.appendChild(replayBar);
/** Replay seeking: restore the keyframe before the target tick and simulate silently up to it. */
function replaySeek(tick: number) {
  if (!replay || !match || match.ended) return;
  const n = replay.seek(Math.min(tick, replay.rep.ticks - 2));
  fx.hitstop = 0; acc = 0;
  for (const tr of trackers) tr.reset();
  for (const row of replay.before(300)) row.forEach((r, i) => trackers[i]?.update(r));
  for (let i = 0; i < n && replay && !replay.done; i++) simTick();
  updateReplayBar();
}
// Drag (or tap) the progress bar to seek.
{
  const prog = replayBar.querySelector('.rb-prog') as HTMLElement;
  const at = (e: PointerEvent) => { if (!replay) return; const r = prog.getBoundingClientRect(); replaySeek(((e.clientX - r.left) / Math.max(1, r.width)) * replay.rep.ticks); };
  prog.addEventListener('pointerdown', (e) => { e.stopPropagation(); prog.setPointerCapture(e.pointerId); at(e); });
  prog.addEventListener('pointermove', (e) => { if (prog.hasPointerCapture(e.pointerId)) at(e); });
}
/** Controller on the replay bar: left stick (or d-pad) left/right moves between the buttons, A presses, B exits;
 *  the right stick scrubs through the fight (further = faster). */
const rbPad = { focus: 2, hold: 0, prevA: false, prevB: false, scrub: 0 };
function replayPad(dtMs: number) {
  if (!replay || !match || screen !== 'none') return;
  const pad = navigator.getGamepads ? Array.from(navigator.getGamepads()).find((g) => g && g.connected) : null;
  if (!pad) return;
  const btns = Array.from(replayBar.querySelectorAll<HTMLElement>('[data-rb]'));
  const lx = Math.abs(pad.axes[0] ?? 0) > 0.5 ? Math.sign(pad.axes[0]) : pad.buttons[14]?.pressed ? -1 : pad.buttons[15]?.pressed ? 1 : 0;
  if (lx) {
    if (rbPad.hold <= 0) { rbPad.focus = (rbPad.focus + lx + btns.length) % btns.length; rbPad.hold = rbPad.hold === 0 ? 320 : 150; }
    else rbPad.hold -= dtMs;
    if (rbPad.hold <= 0) rbPad.hold = -1;
  } else rbPad.hold = 0;
  btns.forEach((b, i) => b.classList.toggle('rb-focus', i === rbPad.focus));
  const a = !!pad.buttons[0]?.pressed, bk = !!pad.buttons[1]?.pressed;
  if (a && !rbPad.prevA) btns[rbPad.focus]?.click();
  if (bk && !rbPad.prevB) endReplay();
  rbPad.prevA = a; rbPad.prevB = bk;
  // Right stick: scrub up to 12 s of fight per second held, in steps (each step restores a keyframe).
  const rx = pad.axes[2] ?? 0;
  if (Math.abs(rx) > 0.25 && replay) {
    rbPad.scrub += Math.sign(rx) * (Math.abs(rx) - 0.2) / 0.8 * 12 * 60 * (dtMs / 1000);
    if (Math.abs(rbPad.scrub) >= 20) { replaySeek(replay.t + Math.trunc(rbPad.scrub)); rbPad.scrub = 0; }
  } else rbPad.scrub = 0;
}
replayBar.addEventListener('click', (e) => {
  const k = (e.target as HTMLElement).closest<HTMLElement>('[data-rb]')?.dataset.rb;
  if (!replay || !k) return;
  e.stopPropagation();
  if (k === 'pause') replay.paused = !replay.paused;
  else if (k === 'slow') replay.speed = 0.5; else if (k === 'norm') replay.speed = 1; else if (k === 'fast') replay.speed = 2;
  else if (k === 'exit') endReplay();
  updateReplayBar();
});
function updateReplayBar() {
  if (!replay) return;
  (replayBar.querySelector('[data-rb="pause"]') as HTMLElement).textContent = replay.paused ? '▶' : '❚❚';
  replayBar.querySelectorAll<HTMLElement>('[data-rb="slow"],[data-rb="norm"],[data-rb="fast"]').forEach((b) => b.classList.toggle('on', ({ slow: 0.5, norm: 1, fast: 2 } as Record<string, number>)[b.dataset.rb!] === replay!.speed));
  (replayBar.querySelector('.rb-prog s') as HTMLElement).style.width = `${(replay.progress * 100).toFixed(1)}%`;
}
/** Free-for-all HUD / results labels in a party: YOU, the other players' names, CPU. */
function partySeatLabels() {
  const c = partyCfg;
  if (!c) return ['P1', 'CPU', 'CPU', 'CPU'];
  return c.owners.map((o, i) => (o < 0 ? 'CPU' : o === partySeat && c.mode !== 'tag' ? 'YOU' : c.names[i] || `P${o + 1}`));
}
function partyResult() {
  if (!match) return '';
  if (survival.run) {
    const inner = party.isHost
      ? '<button class="btn2 primary" data-nav data-act="party-again">↻ Play again</button><button class="btn2" data-nav data-act="party-lobby">Back to the room</button><button class="btn2" data-nav data-act="party-leave">Close the room</button>'
      : '<span class="note">Waiting for the host: again or back to the room…</span><button class="btn2" data-nav data-act="party-leave">Leave</button>';
    const e = match.ended;
    return renderSurvivalResult(e?.how === 'ringout' ? 'Ring out' : 'K.O.', match, inner);
  }
  const html = match.tag ? renderTagResult(match, [partyCfg?.owners.some((o, i) => o >= 0 && match!.teams[i] === 0) ?? true, partyCfg?.owners.some((o, i) => o >= 0 && match!.teams[i] === 1) ?? true]) : renderFfaResult(match, partySeatLabels());
  const btns = party.isHost
    ? '<div class="row-btns"><button class="btn2 primary" data-nav data-act="party-again">↻ Rematch</button><button class="btn2" data-nav data-act="party-lobby">Back to the room</button><button class="btn2" data-nav data-act="party-leave">Close the room</button></div>'
    : '<div class="row-btns"><span class="note">Waiting for the host: rematch or back to the room…</span><button class="btn2" data-nav data-act="party-leave">Leave</button></div>';
  return html.replace(/<div class="row-btns">[\s\S]*?<\/div>/, btns);
}
/** The party room: seats, rules (the host sets them), your fighter, ready, start. */
function renderParty() {
  const p = party;
  if (p.phase === 'connecting' || p.seat < 0) return `
    <div class="screen online-screen">
      <div class="topbar"><button class="pill" data-nav data-act="party-leave">← Leave</button><h2>Party room</h2><span></span></div>
      <div class="net-body"><p class="note">Party code</p><div class="net-code">${p.code}</div>
        <p class="net-status"><span class="dot"></span>Joining the party…</p></div>
    </div>`;
  const host = p.isHost, tag = p.mode === 'tag', surv = p.mode === 'survival';
  const me = p.members[p.seat];
  const seatName = (s: number) => (tag ? `${s % 2 === 0 ? 'Side A' : 'Side B'} · P${s + 1}` : `P${s + 1}`);
  const seats = [0, 1, 2, 3].map((s) => {
    const m = p.members[s];
    const c = m && !m.spec ? charById(m.pick) : null;
    const mate = p.members[(s + 2) % 4];
    const empty = tag ? (mate ? `${mate.name || `P${((s + 2) % 4) + 1}`}'s partner` : 'CPU') : p.cpuFill ? 'CPU' : 'Open';
    return `<div class="pt-seat ${m ? '' : 'open'} ${s === p.seat ? 'me' : ''} ${tag ? (s % 2 === 0 ? 'ta' : 'tb') : ''}" style="--c:${c?.color ?? '#555'}">
      <span class="pt-n">${seatName(s)}${s === 0 ? ' · host' : ''}</span>
      ${c && faceOf(c) ? `<img class="pt-face" src="${faceOf(c)}" alt="">` : `<b class="pt-face ini">${c ? c.name[0] : '?'}</b>`}
      <span class="pt-who">${m ? (s === p.seat ? (m.name ? `${m.name} (you)` : 'You') : m.name || `Player ${s + 1}`) : empty}</span>
      <span class="pt-pick">${c ? c.name : ''}</span>
      <em class="${m?.locked ? 'ok' : ''}">${m ? (m.spec ? '👁 WATCHING' : m.locked ? 'READY ✓' : 'picking…') : ''}</em></div>`;
  }).join('');
  const seg = (act: string, cur: string, opts: [string, string][]) => `<div class="seg">${opts.map(([v, l]) => `<button class="segbtn ${cur === v ? 'on' : ''}" data-nav data-act="${act}" data-arg="${v}" ${host ? '' : 'disabled'}>${l}</button>`).join('')}</div>`;
  const arenaName = LAYOUTS.find((l) => l.id === p.arena)?.name ?? p.arena;
  return `
    <div class="screen online-screen party-screen">
      <div class="topbar"><button class="pill" data-nav data-act="party-leave">← ${host ? 'Close room' : 'Leave'}</button><h2>Party room <small>${p.code}</small></h2><span class="note">${p.ping ? p.ping + ' ms' : ''}</span></div>
      <div class="net-body">
        ${host ? `<div class="net-link"><input readonly value="${p.shareUrl}"><button class="pill" data-nav data-act="party-copy">Copy link</button><button class="pill" data-nav data-act="party-copy-watch">Copy watch link</button></div>` : ''}
        <div class="pt-seats">${seats}</div>
        <div class="options pt-rules">
          <div class="opt"><span class="opt-label">Mode</span>${seg('party-mode', p.mode, [['ffa', 'Free-for-all'], ['tag', '2v2 Tag'], ['survival', 'Survival co-op']])}</div>
          <div class="opt"><span class="opt-label">Arena</span><div class="seg"><button class="segbtn on" data-nav data-act="party-arena" ${host ? '' : 'disabled'}>${arenaName} ▸</button></div></div>
          ${tag || surv ? '' : `<div class="opt"><span class="opt-label">Lives</span>${seg('party-lives', String(p.lives), [['1', '1 ♥'], ['2', '2 ♥'], ['3', '3 ♥']])}</div>
          <div class="opt"><span class="opt-label">Empty seats</span>${seg('party-cpu', p.cpuFill ? '1' : '0', [['1', 'CPU'], ['0', 'Empty']])}</div>`}
          ${surv ? '<p class="note">Survival co-op: everyone against the monsters. A player who goes down is back next wave; the run ends when all of you are down.</p>' : ''}<div class="opt"${surv ? ' style="display:none"' : ''}><span class="opt-label">CPU level</span>${seg('party-diff', p.diff, [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']])}</div>
        </div>
        <div class="strip pt-strip">${ROSTER.map((c) => `<button class="th ${me?.pick === c.id ? 'pick1' : ''}" data-nav data-act="party-pick" data-arg="${c.id}" style="--c:${c.color}" title="${c.name}"><span class="thi">${faceOf(c) ? `<img src="${faceOf(c)}" alt="${c.name}">` : `<b>${c.name[0]}</b>`}</span><span class="thn">${c.name}</span></button>`).join('')}</div>
        <div class="row-btns pt-go">
          ${me?.spec ? '' : `<button class="btn2 ${me?.locked ? '' : 'primary'}" data-nav data-act="party-ready">${me?.locked ? 'Change fighter' : `✓ Ready · ${me ? charById(me.pick).name : ''}`}</button>`}
          <button class="btn2" data-nav data-act="party-watch">${me?.spec ? '🎮 Play instead' : '👁 Just watch'}</button>
          ${host ? `<button class="fight" data-nav data-act="party-start" ${p.canStart ? '' : 'disabled'}>START ▶</button>` : ''}
        </div>
        <p class="note">${host ? (p.humans < 2 ? 'Waiting for players: share the code or the link.' : p.canStart ? 'Everyone is ready.' : 'Waiting for everyone to be ready.') : 'The host sets the rules and starts the match.'}${tag ? ' Tag: hold Guard and press Jump to tag your partner in.' : ''}</p>
      </div>
    </div>`;
}
// ------------------------------------------------------------ friends (see friends.ts)
const friends = new Friends();
online.fid = friends.id;
let friendsReturn: Screen = 'title';
const STATUS_TXT: Record<string, string> = { menu: 'Online', room: 'In an online room', match: 'In a match', off: 'Offline' };
function friendRows() {
  const l = friends.sorted();
  if (!l.length) return '<p class="note fr-empty">No friends yet. Share your code, or add theirs above.</p>';
  return l.map((f) => {
    const on = f.status !== 'off';
    return `<div class="fr-row ${f.status}">
      <span class="dot ${on ? 'ok' : ''}"></span>
      <div class="fr-who"><b>${f.name || 'Unnamed fighter'}${f.rec ? ` <em class="fr-rec">${f.rec}</em>` : ''}</b><small>${fmtCode(f.id)} · ${STATUS_TXT[f.status]}</small><span class="fr-seen">${Friends.lastOnline(f)}</span></div>
      ${f.status === 'menu' || f.status === 'room' ? `<button class="btn2 primary fr-inv" data-nav data-act="fr-invite" data-arg="${f.id}">Invite</button>` : ''}
      <button class="pill fr-rm" data-nav data-act="fr-remove" data-arg="${f.id}" aria-label="Remove">✕</button>
    </div>`;
  }).join('');
}
function renderFriends() {
  const link = (() => { const u = shareBase(); u.searchParams.set('friend', friends.id); return u.toString(); })();
  const on = friends.list.filter((f) => f.status !== 'off').length;
  return `
    <div class="screen online-screen friends-screen">
      <div class="topbar"><button class="pill" data-nav data-act="fr-back">← Back</button><h2>Friends <small>${on} online</small></h2><span></span></div>
      <div class="net-body fr-body">
        <div class="fr-me">
          <div><span class="opt-label">Your friend code</span><div class="fr-code">${fmtCode(friends.id)}</div><small>Playing as <b>${playerName || 'no name yet'}</b>${recordLine() ? ` <em class="fr-rec">${recordLine()}</em>` : ''} · <button class="linkbtn" data-nav data-act="profile">${playerName ? 'change' : 'set your name'}</button></small></div>
          <div class="fr-share"><button class="pill" data-nav data-act="fr-copy" data-arg="${link}">Copy invite link</button></div>
        </div>
        <div class="fr-add"><input id="frCode" class="net-code-in" maxlength="9" placeholder="FRIEND CODE" autocomplete="off" autocapitalize="characters" spellcheck="false" onkeydown="if(event.key==='Enter'){event.preventDefault();window.__game.act('fr-add')}"><button class="btn2 primary" data-nav data-act="fr-add">Add</button></div>
        <div class="fr-list" id="frList">${friendRows()}</div>
        <p class="note">Friends are saved on this device. Anyone with your code can see when you're online.</p>
      </div>
    </div>`;
}
/** Presence changed: refresh just the list (a full re-render would wipe a code being typed). */
friends.onChange = () => {
  if (screen !== 'friends') return;
  const el = document.getElementById('frList');
  if (el) el.innerHTML = friendRows();
  const h = menu.querySelector('.friends-screen h2 small');
  if (h) h.textContent = `${friends.list.filter((f) => f.status !== 'off').length} online`;
};
// Invite / "added you" banner (works on any screen, also mid-match).
const frNote = document.createElement('div');
frNote.id = 'frnote';
document.body.appendChild(frNote);
let frNoteT = 0, frNoteAct: (() => void) | null = null;
function showFrNote(text: string, okLabel: string, ok: () => void) {
  frNote.innerHTML = `<span>${text}</span><button class="btn2 primary" data-fr="ok">${okLabel}</button><button class="pill" data-fr="no">Not now</button>`;
  frNote.classList.add('on');
  frNoteAct = ok;
  clearTimeout(frNoteT);
  frNoteT = window.setTimeout(() => frNote.classList.remove('on'), 30000);
  sfx.menu();
}
frNote.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button');
  if (!b) return;
  frNote.classList.remove('on');
  if (b.dataset.fr === 'ok') frNoteAct?.();
  frNoteAct = null;
});
friends.onInvite = (inv) => showFrNote(`<b>${inv.name}</b> invited you to fight`, 'Join', () => {
  if (online.active) online.close();
  if (match) act('title');
  online.join(inv.code);
});
friends.onAdded = (id, name) => showFrNote(`<b>${name || fmtCode(id)}</b> added you as a friend`, 'Add back', () => { friends.add(id, name); toast(`${name || fmtCode(id)} added`); });
/** ?friend=CODE link: add that player after Press Start. */
let pendingFriend = '';
try { pendingFriend = cleanCode(new URLSearchParams(location.search).get('friend') || ''); } catch { /* */ }
const presenceOff = navigator.webdriver && new URLSearchParams(location.search).get('net') !== 'local'; // test runs: no relay sockets

let onlinePausePrev = false;
/** Online select: Back leaves the room only when pressed twice (the first press just warns). */
let leaveArmedAt = 0;
function onlineLeaveAsk() {
  if (performance.now() - leaveArmedAt < 2500) { leaveArmedAt = 0; online.close(); online.error = ''; act('title-raw'); return; }
  leaveArmedAt = performance.now();
  toast('Press Back again to leave the room');
}
/** A ?room=CODE link joins that room after Press Start. */
let pendingRoom = '';
let pendingWatch = false;
try { const q = new URLSearchParams(location.search); pendingWatch = !!q.get('watch'); pendingRoom = (q.get('room') || q.get('party') || q.get('watch') || '').toUpperCase(); } catch { /* */ }
function syncOnlineSelect() {
  const s = online.session;
  if (!s) return;
  setup.mode = 'online';
  const mine = s.me, theirs = s.them;
  if (online.side === 0) { setup.p1 = mine.pick; setup.p2 = theirs.pick; } else { setup.p1 = theirs.pick; setup.p2 = mine.pick; }
  setup.alts[online.side] = validAlt(mine.alt); setup.alts[1 - online.side] = validAlt(theirs.alt);
  locked[online.side] = mine.locked; locked[1 - online.side] = theirs.locked;
  selectSide = online.side;
  setup.arena = layoutOr(s.arena); setup.lives = s.lives;
}
/** Lobby state changed: both locked in → everyone moves on to the arena screen; an unlock sends both back. */
function onlineRefresh() {
  if (screen === 'select' || screen === 'map') {
    syncOnlineSelect();
    const both = locked[0] && locked[1];
    if (screen === 'select' && both) { showScreen('map'); return; }
    if (screen === 'map' && !both) { showScreen('select'); return; }
  }
  if (screen === 'select' || screen === 'map' || screen === 'online' || screen === 'result') rerender();
}
/** Online versions of select-screen actions. Returns true when handled. */
function onlineAct(a: string, arg?: string): boolean {
  const s = online.session;
  if (!online.active) return false;
  switch (a) {
    case 'pick': if (!s) return true; if (s.me.locked) { s.setPick(arg!, false); return true; } s.setPick(arg!, s.me.pick === arg, s.me.pick === arg ? s.me.alt : lastAlt(arg!)); return true;
    case 'alt': { if (!s) return true; const [sd, al] = (arg ?? '').split(':'); if (Number(sd) === online.side && isUnlocked(s.me.pick, al)) { rememberAlt(s.me.pick, al); s.setPick(s.me.pick, s.me.locked, al); } return true; }
    case 'confirm': if (s) s.setPick(s.me.pick, true); return true;
    case 'side': return true;
    case 'fight': if (s && online.isHost && screen === 'map') s.go(); return true;
    case 'mapback': if (s) s.setPick(s.me.pick, false); return true;
    case 'arena': if (s && online.isHost) s.setCfg(arg!, s.lives); return true;
    case 'diff': return true;
    case 'arenaStep': if (s && online.isHost) { const i = LAYOUTS.findIndex((l) => l.id === s.arena); const n = LAYOUTS[(i + Number(arg) + LAYOUTS.length) % LAYOUTS.length]; s.setCfg(n.id, s.lives); } return true;
    case 'lives': if (s && online.isHost) s.setCfg(s.arena, Number(arg)); return true;
    case 'rematch': online.rematch(); rerender(); return true;
    case 'swap': return true;
    case 'select': case 'netlobby': online.changeFighters(); return true;
    case 'netleave': onlineLeaveAsk(); return true;
    case 'title': case 'online-leave': qm.stop(false); online.close(); online.error = ''; act('title-raw'); return true;
    case 'resume': paused = false; showScreen('none'); return true;
  }
  return false;
}
function renderOnline() {
  if (ranked.status === 'unknown' && !rankFetching) { rankFetching = true; void fetchMe(friends.id).finally(() => { rankFetching = false; }); }
  const err = online.error ? `<p class="net-err">${online.error}</p>` : '';
  if (qm.searching) {
    const n = qm.others;
    return `
    <div class="screen online-screen">
      <div class="topbar"><button class="pill" data-nav data-act="qm-cancel">← Cancel</button><h2>Quick match</h2><span></span></div>
      <div class="net-body qm-body">
        <div class="qm-radar"><span></span><span></span><span></span></div>
        <p class="net-status"><span class="dot ${qm.stage !== 'search' ? 'ok' : ''}"></span>${qm.stage === 'search' ? 'Searching for an opponent…' : 'Opponent found, connecting…'}</p>
        <p class="note">${n ? `${n} other player${n === 1 ? '' : 's'} searching` : 'No one else is searching right now. Keep this open, or invite a friend.'} · ${qm.seconds}s</p>
      </div>
    </div>`;
  }
  if (!online.active) return `
    <div class="screen online-screen">
      <div class="topbar"><button class="pill" data-nav data-act="title">← Back</button><h2>Play online</h2><span></span></div>
      <div class="net-body">
        ${err}
        <div class="net-me"><span>Playing as</span><b>${playerName || 'no name yet'}</b><button class="pill" data-nav data-act="profile">${playerName ? 'Change name' : 'Set your name'}</button><button class="pill" data-nav data-act="friends">👥 Friends</button></div>
        <div class="net-cards">
          <div class="net-card"><h3>Quick match</h3><p>Play the next person who's also searching (players near your rank first). No code needed.</p><button class="btn2 primary" data-nav data-act="qm-start">Find opponent</button></div>
          <div class="net-card rk-card"><h3>Your rank</h3>${ranked.status === 'off' ? '<p>Ranks are unavailable right now (the rank service can\'t be reached). Online games still work, unrated.</p>' : `<p>${ranked.me ? rankBadge(ranked.me) : 'Loading your rank…'}</p><p class="note">Every online 1v1 counts: Quick Match and games with friends · season ${ranked.me?.season ?? '…'}.</p><button class="btn2" data-nav data-act="rk-board">🏆 Leaderboard</button>`}</div>
          <div class="net-card pt-card"><h3>Party room</h3><p>Up to 4 players: free-for-all, 2v2 Tag or Survival co-op against the monsters. Friends join with the 6-letter code.</p><button class="btn2 primary" data-nav data-act="party-host">Host a party</button><button class="btn2" data-nav data-act="party-host-surv">Host Survival co-op</button></div>
          <div class="net-card"><h3>Host a match</h3><p>Get a room code and send it (or the link) to a friend.</p><button class="btn2 primary" data-nav data-act="online-host">Host</button></div>
          <div class="net-card"><h3>Join a match</h3><p>Enter the code your friend gave you (5 letters for 1v1, 6 for a party).</p>
            <input id="roomCode" class="net-code-in" maxlength="6" placeholder="CODE" autocomplete="off" autocapitalize="characters" spellcheck="false">
            <button class="btn2 primary" data-nav data-act="online-join">Join</button></div>
        </div>
        <p class="note">1v1 over the internet. Players connect directly when possible and through a relay otherwise; no sign-up needed (your name is saved on this device).</p>
      </div>
    </div>`;
  const host = online.isHost;
  return `
    <div class="screen online-screen">
      <div class="topbar"><button class="pill" data-nav data-act="online-leave">← Leave</button><h2>${host ? 'Hosting' : 'Joining'}</h2><span></span></div>
      <div class="net-body">
        ${err}
        <p class="note">Room code</p>
        <div class="net-code">${online.code}</div>
        ${host ? `<p class="note">Send this code to a friend, or share the link:</p><div class="net-link"><input readonly value="${online.shareUrl}"><button class="pill" data-nav data-act="online-copy">Copy link</button></div>` : ''}
        <p class="net-status"><span class="dot ${online.connected ? 'ok' : ''}"></span>${online.connected ? 'Connected!' : host ? 'Waiting for your opponent to join…' : 'Connecting to the room…'}</p>
      </div>
    </div>`;
}
const netStat = document.createElement('div');
netStat.id = 'netstat';
document.body.appendChild(netStat);
/** Start-up / stall overlay: spinner, what we're waiting for, and Retry / Leave once it drags on. */
const netWait = document.createElement('div');
netWait.id = 'netwait';
netWait.innerHTML = '<div class="nw-box"><span class="nw-spin"></span><div class="nw-txt"><b></b><small></small></div><div class="nw-btns"><button class="pill" data-nw="retry">Retry</button><button class="pill" data-nw="leave">Leave</button></div></div><div class="nw-hint"></div>';
netWait.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('[data-nw]') as HTMLElement | null;
  if (!b) return;
  if (b.dataset.nw === 'retry') online.retry(); else act('online-leave');
});
document.body.appendChild(netWait);
const netDbg = document.createElement('pre');
netDbg.id = 'netdebug';
if (netDebug) document.body.appendChild(netDbg);
// ?netdebug: attribute long frames (script vs style/layout/paint) with the Long Animation Frames API where available.
if (netDebug) try {
  new PerformanceObserver((list) => {
    for (const e of list.getEntries() as any[]) {
      if (e.duration < 200) continue;
      const scripts = (e.scripts ?? []).slice().sort((a: any, b: any) => b.duration - a.duration).slice(0, 2)
        .map((x: any) => `${x.invoker || x.name}${x.sourceFunctionName ? " (" + x.sourceFunctionName + " " + String(x.sourceURL || "").split("/").pop() + ")" : ""} ${Math.round(x.duration)}ms`).join(', ');
      const render = e.renderStart ? Math.round(e.startTime + e.duration - e.renderStart) : 0;
      const layout = e.styleAndLayoutStart ? Math.round(e.startTime + e.duration - e.styleAndLayoutStart) : 0;
      netlog(`LoAF ${Math.round(e.duration)} ms: render ${render} (style+layout+paint ${layout}) · scripts ${scripts || '-'}`);
    }
  }).observe({ type: 'long-animation-frame', buffered: false });
} catch { /* not supported */ }
let netWaitKey = '';
function updateNetWait() {
  const w = online.active && match ? online.wait : null;
  const hint = online.active && online.opponentWaiting ? 'Your opponent is ready · press any button to skip' : '';
  const key = (w ? `${w.text}|${w.sub}|${w.long}|${Math.floor(w.secs)}` : '') + '|' + hint;
  if (key === netWaitKey) return;
  netWaitKey = key;
  netWait.classList.toggle('on', !!w);
  netWait.classList.toggle('long', !!w?.long);
  netWait.classList.toggle('dim', online.phase === 'loading');
  netWait.classList.toggle('hinted', !!hint);
  (netWait.querySelector('.nw-hint') as HTMLElement).textContent = hint;
  if (!w) return;
  netWait.querySelector('b')!.textContent = w.text;
  netWait.querySelector('small')!.textContent = w.long ? `${w.sub} · ${Math.floor(w.secs)} s — still trying` : w.sub;
}
function updateNetDebug() {
  if (!netDebug) return;
  const l = online.link, lk = online.lock, s = online.session;
  netDbg.textContent = `phase ${online.phase} · ${l ? (l.direct ? 'direct' : 'relay') + (l.relayUp ? '' : ' (relay down)') : '-'} · rtt ${online.ping} · unacked ${l?.pending ?? 0} · rtx ${l?.retransmits ?? 0}\n`
    + `loaded ${s?.loadedMine ? 1 : 0}/${s?.loadedTheirs ? 1 : 0} ready ${s?.readyMine ? 1 : 0}/${s?.readyTheirs ? 1 : 0} · tick ${lk?.tick ?? '-'} delay ${lk?.delay ?? '-'} desync ${lk?.desyncs ?? 0}\n`
    + netLogLines.slice(-14).join('\n');
}
function updateNetStat() {
  updateNetWait();
  updateNetDebug();
  const show = online.active && !!match && (screen === 'none' || screen === 'pause');
  netStat.style.display = show ? '' : 'none';
  if (!show) return;
  const p = online.ping;
  netStat.className = p < 90 ? 'good' : p < 180 ? 'ok' : 'bad';
  netStat.innerHTML = `<i></i>${p ? p + ' ms' : '…'} · ${online.direct ? 'direct' : 'relay'}${online.waiting ? ' · <b>waiting for opponent…</b>' : ''}`;
}

function rematch(swap = false) {
  if (swap) { const t = setup.p1; setup.p1 = setup.p2; setup.p2 = t; }
  if (swap || !match) startMatch();
  else { endIntro(); match.restart(); cpus = makeCpus(match); trackers.forEach((t) => t.reset()); paused = false; showScreen('none'); }
}

/** Show touch buttons only for touch players and key hints only for keyboard players; a gamepad hides both. */
function updateControlOverlay() {
  if (padActivity()) { noteInput('pad'); useMenu(); }
  const inMatch = !!match && screen === 'none';
  touchRoot.classList.toggle('off', !(inMatch && lastInputKind === 'touch'));
  keysHint.style.display = inMatch && lastInputKind === 'keys' ? '' : 'none';
  document.body.classList.toggle('in-match', inMatch);
  document.body.classList.toggle('touch-mode', lastInputKind === 'touch');
  // Contextual touch buttons (Rage, Finish, Recover, Charge, Throw) for the local touch player.
  if (inMatch && lastInputKind === 'touch' && match) {
    const f = match.tag ? match.fighters[match.point[0]] : match.fighters[setup.mode === 'online' ? online.side : 0];
    setTouchContext({
      tag: match.canTag(0),
      rage: f.alive && f.rage >= 100 && !f.raging,
      finish: f.alive && f.opp.danger && f.hasEnergy(TUNING.finisherCost),
      recover: f.alive && f.state === 'launched' && f.t > 6 && f.hasEnergy(TUNING.recoveryCost),
      holding: !!f.heldProp,
      charge: f.alive && f.onGround && (f.state === 'ground' || f.state === 'charge') && f.energy < 100 && !f.raging,
      guarding: f.state === 'guard' || f.state === 'sblock',
      altFin: f.state === 'finisher' && !!f.finisherData && !f.finisherData.alt && f.t <= ALT_FINISHER_WINDOW && !!ALT_FINISHER[f.def.id],
    });
  }
}
window.addEventListener('gamepadconnected', () => { noteInput('pad'); autoLayoutForPads(); refreshLayoutLabels(); updateControlOverlay(); });
window.addEventListener('gamepaddisconnected', () => {
  if (!connectedPads().length) noteInput(('ontouchstart' in window) || navigator.maxTouchPoints > 0 ? 'touch' : 'keys');
  updateControlOverlay();
});

// ============================================================ menus
const menu = document.getElementById('menu')!;
let focusIdx = 0;
function focusables(): HTMLElement[] {
  return Array.from(menu.querySelectorAll<HTMLElement>('[data-nav]'));
}
function setFocus(i: number) {
  const f = focusables();
  if (!f.length) return;
  focusIdx = (i + f.length) % f.length;
  f.forEach((e, k) => e.classList.toggle('focus', k === focusIdx));
  f[focusIdx].scrollIntoView({ block: 'nearest' });
}

/** Move the highlight to the nearest item in that direction (screen space: dy 1 = down), so the stick or arrows go
 *  where they point on side-by-side buttons as well as lists. Nothing that way: step through the list (wraps). */
function moveFocus(dx: number, dy: number) {
  const f = focusables();
  if (!f.length) return;
  const cur = f[focusIdx]?.getBoundingClientRect();
  if (!cur) { setFocus(0); return; }
  const cx = cur.left + cur.width / 2, cy = cur.top + cur.height / 2;
  let best = -1, bestScore = Infinity;
  f.forEach((e, i) => {
    if (i === focusIdx) return;
    const r = e.getBoundingClientRect();
    if (!r.width && !r.height) return;
    const ex = r.left + r.width / 2, ey = r.top + r.height / 2;
    // Distance along the direction (from the near edge, so wide buttons count as "beside") and across it.
    const along = dx ? (dx > 0 ? r.left - cur.right : cur.left - r.right) : (dy > 0 ? r.top - cur.bottom : cur.top - r.bottom);
    const centreAlong = dx ? (ex - cx) * dx : (ey - cy) * dy;
    if (centreAlong <= 4 || along < -Math.min(cur.width, cur.height) * 0.5) return;
    const across = dx ? Math.abs(ey - cy) : Math.abs(ex - cx);
    const score = Math.max(0, along) + across * 2.2;
    if (score < bestScore) { bestScore = score; best = i; }
  });
  setFocus(best >= 0 ? best : focusIdx + (dx || dy));
}
function showScreen(s: Screen) {
  screen = s;
  if (s === 'none') { menu.classList.add('hidden'); return; }
  menu.classList.remove('hidden');
  menu.innerHTML = render(s);
  menu.querySelectorAll<HTMLElement>('[data-act]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.stopPropagation(); initAudio();
      const k = focusables().indexOf(el); if (k >= 0) focusIdx = k; // the highlight follows what was pressed
      act(el.dataset.act!, el.dataset.arg);
    });
  });
  // Title menu: the pointer moves the highlight, like a pad or the keyboard would.
  menu.querySelectorAll<HTMLElement>('.hm-item').forEach((el) => el.addEventListener('pointerenter', () => setFocus(focusables().indexOf(el))));
  setFocus(0);
  if (s === 'map') setFocus(Math.max(0, focusables().findIndex((e) => e.dataset.act === 'fight')));
  // Arcade story (story.ts): the exchange before each fight on the versus card; the ending line on the clear screen.
  const r = arcade.run;
  if (s === 'vscard' && r) {
    storyTalk.start(menu, fightLines(r.player, r.cur.opp, r.rung, r.cur.boss), voicesOn, r.cur.boss ? arcadeBossName() : '');
    setFocus(Math.max(0, focusables().findIndex((e) => e.dataset.act === 'arc-fight')));
  } else storyTalk.stop();
  if (s === 'result' && r?.finished && voicesOn && endingOf(r.player)) void speakLine(r.player, `s_${r.player}_end`);
  else if (s !== 'result') stopSpoken();
}
const storyTalk = new StoryTalk();

let selectSide: 0 | 1 = 0; // which player is choosing on the fighter screen
// 2v2 Tag picks four: your fighter, your partner, the opponent, their partner. `selectPart` 1 = picking selectSide's partner.
let selectPart: 0 | 1 = 0;
const partnerLocked = [false, false];
const tagPicking = () => setup.mode === 'tag' && !online.active;
function tagReset() { selectPart = 0; partnerLocked[0] = partnerLocked[1] = false; }
/** Go to the first of the four still to pick; false when all are in. */
function tagNext() {
  for (const s of [0, 1] as const) for (const p of [0, 1] as const) if (!(p ? partnerLocked : locked)[s]) { selectSide = s; selectPart = p; return true; }
  return false;
}
const pickedId = () => (tagPicking() && selectPart ? tagPartners()[selectSide] : selectSide === 0 ? setup.p1 : setup.p2);
const allLocked = () => locked[0] && locked[1] && (!tagPicking() || (partnerLocked[0] && partnerLocked[1]));
const TAG_STEP = () => (foeIsCpu() ? ['your fighter', 'your partner', 'the opponent', "the opponent's partner"] : ["Player 1", "Player 1's partner", 'Player 2', "Player 2's partner"])[selectSide * 2 + selectPart];
/** The two fighters of a side on Tag select: tap one to change it. */
function tagSlots(side: 0 | 1) {
  return `<div class="tslots">${([0, 1] as const).map((p) => {
    const c = charById(p ? tagPartners()[side] : side ? setup.p2 : setup.p1), on = selectSide === side && selectPart === p && !allLocked(), ok = (p ? partnerLocked : locked)[side], f = faceOf(c);
    return `<button class="tslot ${on ? 'on' : ''} ${ok ? 'ok' : ''}" data-nav data-act="slot" data-arg="${side}${p}" style="--c:${c.color}">${on || ok ? (f ? `<img src="${f}" alt="">` : '') : '<b>?</b>'}<span><small>${p ? 'Partner' : 'Fighter'}</small>${on || ok ? c.name : 'Not picked'}</span>${ok ? '<i>✓</i>' : ''}</button>`;
  }).join('')}</div>`;
}
/** Whether each side has locked in its fighter. Tapping a card only previews it until it's confirmed. */
const locked: [boolean, boolean] = [false, false];
let howTab: 'controls' | 'combat' | 'fighters' = 'controls';
/** How to play → Fighters: the fighter whose details are open (one at a time; '' = all closed). */
let openFighter = '';
const RATINGS: Record<string, { power: number; speed: number; range: number; toughness: number; difficulty: string }> = {
  basalt: { power: 5, speed: 2, range: 2, toughness: 5, difficulty: 'Easy' },
  tether: { power: 2, speed: 5, range: 4, toughness: 2, difficulty: 'Hard' },
  aerin: { power: 3, speed: 4, range: 5, toughness: 3, difficulty: 'Medium' },
  rime: { power: 3, speed: 3, range: 4, toughness: 2, difficulty: 'Medium' },
  hackle: { power: 4, speed: 3, range: 1, toughness: 5, difficulty: 'Easy' },
  wren: { power: 2, speed: 5, range: 3, toughness: 1, difficulty: 'Hard' },
  decibel: { power: 3, speed: 3, range: 4, toughness: 3, difficulty: 'Medium' },
  quanta: { power: 4, speed: 3, range: 3, toughness: 4, difficulty: 'Medium' },
  coil: { power: 3, speed: 4, range: 5, toughness: 2, difficulty: 'Hard' },
  winch: { power: 3, speed: 3, range: 4, toughness: 4, difficulty: 'Medium' },
  lumen: { power: 2, speed: 5, range: 2, toughness: 1, difficulty: 'Hard' },
  shunt: { power: 3, speed: 4, range: 3, toughness: 3, difficulty: 'Hard' },
  vanta: { power: 3, speed: 5, range: 2, toughness: 2, difficulty: 'Medium' },
  magna: { power: 4, speed: 2, range: 5, toughness: 3, difficulty: 'Medium' },
  ember: { power: 4, speed: 3, range: 3, toughness: 4, difficulty: 'Easy' },
  rift: { power: 3, speed: 4, range: 4, toughness: 2, difficulty: 'Hard' },
};
const ICON = { ground: '⛰', swing: '🪢', flight: '🪽', teleport: '✦', glide: '🪁' } as Record<string, string>;
const LIFT = ['Light objects', 'Medium objects', 'Anything — even cars'];
function por(def: CharacterDef, cls = 'pimg') {
  const url = portraitOf(def);
  return url ? `<img class="${cls}" src="${url}" alt="${def.name}">` : `<div class="${cls} ini" style="--c:${def.color}">${def.name[0]}</div>`;
}
function bars(id: string) {
  const r = RATINGS[id];
  const row = (label: string, v: number) => `<div class="stat"><span>${label}</span><i>${[1, 2, 3, 4, 5].map((k) => `<b class="${k <= v ? 'on' : ''}"></b>`).join('')}</i></div>`;
  return row('Power', r.power) + row('Speed', r.speed) + row('Range', r.range) + row('Toughness', r.toughness);
}
function sidePanel(side: 0 | 1) {
  const id = side === 0 ? setup.p1 : setup.p2;
  const def = charById(id);
  const who = side === 0 ? 'PLAYER 1' : setup.mode === 'cpu' ? 'CPU' : 'PLAYER 2';
  const active = selectSide === side;
  return `
    <div class="side ${active ? 'active' : ''} s${side}" style="--c:${def.color}" data-act="side" data-arg="${side}">
      <div class="side-who"><span class="badge p${side}">${who}</span>${locked[side] ? '<span class="lockd">✓ Locked in</span>' : active ? '<span class="choosing">previewing…</span>' : ''}</div>
      <div class="side-art">${por(def, 'side-img')}</div>
      <div class="side-name">${def.name}</div>
      <div class="side-title">${def.title}</div>
      <div class="stats">${bars(id)}</div>
      ${TRAITS[id] ? `<div class="trait" title="${TRAITS[id].desc}"><b>✦ ${TRAITS[id].name}</b> ${TRAITS[id].desc}</div>` : ''}
      <div class="chips"><span class="chip">${ICON[def.recovery]} ${def.recovery} recovery</span><span class="chip">💪 ${LIFT[def.lift]}</span><span class="chip">★ ${RATINGS[id].difficulty}</span></div>
    </div>`;
}

// ------------------------------------------------------------ menu art helpers
/** A city skyline silhouette (deterministic per seed) as an SVG data URL, for comic-style panel backdrops. */
const skylineCache = new Map<number, string>();
function skyline(seed: number) {
  let url = skylineCache.get(seed);
  if (url) return url;
  let r = seed * 9301 + 49297;
  const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
  let x = 0, back = '', front = '', wins = '';
  while (x < 400) { const w = 14 + rnd() * 30, h = 70 + rnd() * 110; back += `<rect x="${x.toFixed(1)}" y="${(260 - h).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}"/>`; x += w + 1; }
  x = -6;
  while (x < 400) {
    const w = 22 + rnd() * 40, h = 40 + rnd() * 120;
    front += `<rect x="${x.toFixed(1)}" y="${(260 - h).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}"/>`;
    if (rnd() < 0.35) front += `<rect x="${(x + w * 0.45).toFixed(1)}" y="${(260 - h - 14).toFixed(1)}" width="2" height="14"/>`;
    for (let wy = 260 - h + 8; wy < 250; wy += 9) for (let wx = x + 4; wx < x + w - 4; wx += 7) if (rnd() < 0.16) wins += `<rect x="${wx.toFixed(1)}" y="${wy.toFixed(1)}" width="3" height="4"/>`;
    x += w + 2;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 260" preserveAspectRatio="xMidYMax slice"><g fill="rgba(0,0,0,0.28)">${back}</g><g fill="rgba(0,0,0,0.55)">${front}</g><g fill="rgba(255,255,255,0.18)">${wins}</g></svg>`;
  url = `url('data:image/svg+xml;utf8,${encodeURIComponent(svg)}')`; // single quotes: it goes inside a double-quoted style attribute
  skylineCache.set(seed, url);
  return url;
}
/** Button prompts that follow the device in use: pad (A/B), keyboard (Enter/Esc) or touch. */
function prompts(items: ['confirm' | 'back' | 'tab', string][]) {
  const pad = connectedPads().length > 0 && lastInputKind !== 'touch';
  const touch = lastInputKind === 'touch';
  const key = (k: string) => (pad ? { confirm: 'A', back: 'B', tab: 'LB/RB' } : { confirm: 'Enter', back: 'Esc', tab: '←→' })[k as 'confirm'];
  if (touch) return ''; // touch needs no button prompt (tap what you want)
  return `<div class="prompts">${items.map(([k, t]) => `<span><i class="pk ${pad ? 'pad-' + k : 'key'}">${key(k)}</i>${t}</span>`).join('')}</div>`;
}
function pressLabel() {
  if (lastInputKind === 'touch') return 'Tap to start';
  if (connectedPads().length) return 'Press START';
  return 'Press Enter';
}
/** The fighter shown on the title screen (changes each visit). */
let titleHero = ROSTER[Math.floor(Math.random() * ROSTER.length)];

function renderStart() {
  const prof = profileOf('shunt') || profileOf('rift');
  return `
    <div class="screen start-screen${assetsReady ? '' : ' loading'}" data-act="start">
      <div class="band"><i class="smoke s1"></i><i class="smoke s2"></i><i class="smoke s3"></i>${prof ? `<img class="prof" src="${prof}" alt="">` : ''}</div>
      <div class="logo-wrap"><h1 class="chrome"><b class="ch-sh" aria-hidden="true">BREAKLINE</b><b class="ch-tx">BREAK<span>LINE</span></b></h1><div class="chrome-sub">ROOFTOP · OVERPASS · NO WAY DOWN</div></div>
      <div class="press">${assetsReady ? pressLabel() : 'Loading…'}</div>
    </div>`;
}
const TITLE_ITEMS: [string, string, string, string][] = [
  ['arcade', '', 'Arcade', 'Climb a ladder of 7 fights · beat the boss'],
  ['survival', '', 'Survival', 'Waves of monsters · how far can you go?'],
  ['vs', '', 'Versus', 'One on one · the CPU, or Player 2 with a second controller'],
  ['ffa', '', 'Free-for-all', 'Four fighters, one floor · last one standing'],
  ['tag', '', '2v2 Tag', 'Two fighters a side · Guard + Jump tags your partner in'],
  ['online', '', 'Play Online', '1v1 with a friend · room code'],
  ['friends', '', 'Friends', "See who's online · invite to fight"],
  ['training', '', 'Training', 'Tutorial · practice room with a dummy'],
  ['rewards', '', 'Rewards & Stats', 'Challenges, colour unlocks, your record'],
  ['moves', '', 'How to Play', 'Controls, combat basics and move lists'],
];
/** Panel order on the title band (alternating facing directions; the first two sit left of the menu). */
const TITLE_ORDER = ['tether', 'aerin', 'shunt', 'vanta', 'basalt', 'magna', 'ember', 'rift', 'rime', 'hackle', 'wren', 'decibel', 'quanta', 'coil', 'winch', 'lumen'].map((id) => charById(id));
/** The band shows 8 of the roster at a time (16 panels are too thin): a different mix each time the title opens. */
function pickTitleSet() { const pool = [...TITLE_ORDER]; const out: CharacterDef[] = []; while (out.length < 8 && pool.length) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]); return TITLE_ORDER.filter((c) => out.includes(c)); }
let titleSet = pickTitleSet();
/** Title menu: a letterboxed band of tall slanted duotone busts, with the menu in a dark gap between them. */
function renderTitle() {
  const panel = (c: CharacterDef, i: number) => {
    const b = bustOf(c);
    // Background image + cover (not a %-height <img>): re-lays out reliably when a phone rotates.
    return `<div class="tp" style="--i:${i}"><div class="tpi"${b ? ` style="background-image:url('${b}')"` : ''}>${b ? '' : `<b class="tpx">${c.name[0]}</b>`}</div><span class="tpn">${c.name}</span></div>`;
  };
  const pads = connectedPads().length;
  return `
    <div class="screen home">
      ${tutorial.offerHtml()}
      <div class="home-top">${prompts([['confirm', 'Select']])}<span class="home-tag">ROOFTOP · OVERPASS · NO WAY DOWN</span></div>
      <div class="home-band">
        <div class="home-panels">${titleSet.slice(0, 2).map(panel).join('')}<div class="home-gap"></div>${titleSet.slice(2).map((c, i) => panel(c, i + 2)).join('')}</div>
        <nav class="home-menu">
          <h1 class="chrome small"><b class="ch-sh" aria-hidden="true">BREAKLINE</b><b class="ch-tx">BREAK<span>LINE</span></b></h1>
          <div class="hm-list">${TITLE_ITEMS.map(([a, arg, label, sub]) => `<button class="hm-item" data-nav data-act="${a}"${arg ? ` data-arg="${arg}"` : ''}><span>${label}</span><small>${sub}</small></button>`).join('')}</div>
        </nav>
      </div>
      <div class="home-bot">
        <div class="home-opts">
          <button class="pill" data-nav data-act="profile"><i class="pi">👤</i> ${playerName || 'Set your name'}</button>
          <button class="pill" data-nav data-act="settings"><i class="pi">⚙</i> Settings</button>
          ${desktop ? '<button class="pill" data-nav data-act="quit-app"><i class="pi">⏻</i> Quit</button>' : ''}
          ${!NATIVE && !matchMedia('(pointer: coarse)').matches ? '<a class="pill" data-nav href="https://breakline.live/pc" target="_blank" rel="noopener"><i class="pi">🖥</i> Get it for PC</a>' : ''}
          <span class="pill static${pads ? '' : ' kb'}">${pads ? pads + ' controller' + (pads > 1 ? 's' : '') + ' connected' : 'Keyboard: ' + ['up', 'left', 'down', 'right'].map((x) => keyName(kbKey(0, x as KbSlot))).join('') + ' + ' + (['attack', 'jump', 'grab', 'guard', 'mobility', 'power'] as const).map((a) => keyName(kbKey(0, a))).join(' ')}</span>
        </div>
      </div>
    </div>`;
}
// Rotating a phone (or resizing) redraws the title menu from scratch, so nothing keeps the old orientation's layout.
let titleResizeT = 0;
function onTitleResize() { clearTimeout(titleResizeT); titleResizeT = window.setTimeout(() => { if (screen === 'title') rerender(); }, 150); }
window.addEventListener('resize', onTitleResize);
window.addEventListener('orientationchange', onTitleResize);
/** One side of the fighter select: a comic-toned pose over a duotone skyline, with the fighter's info. */
/** Phones: each select panel's stats are tucked behind a tap so the fighter art can be big. */
const statsOpen: [boolean, boolean] = [false, false];
function selHalf(side: 0 | 1) {
  // Survival: there is no CPU fighter to pick, the other side is the monsters.
  if (side === 1 && survival.picking) return `
    <div class="half h1 sv-mobs" style="--c:#ff3b4e;--sky:${skyline(11)}">
      <div class="bg"></div>
      <div class="tag"><span class="badge p1">MONSTERS</span></div>
      <div class="info">
        <div class="nm">THE BREAKLINE</div>
        <div class="ttl">Waves of monsters</div>
        <ul class="sv-mob-list">${MOB_ORDER.map((id) => `<li style="--c:${MOBS[id].color}"><b>${MOBS[id].name}</b><small>${id === 'husk' ? 'from wave 1 · comes in numbers' : id === 'spitter' ? `from wave ${MOBS.spitter.from} · spits slag from range` : `from wave ${MOBS.brute.from} · armoured, slams the floor`}</small></li>`).join('')}</ul>
        <div class="trait">Your health refills every wave · grab the pickups · one K.O. ends the run</div>
      </div>
    </div>`;
  const part = tagPicking() && selectSide === side ? selectPart : 0;
  const id = part ? tagPartners()[side] : side === 0 ? setup.p1 : setup.p2;
  const def = charById(id);
  const sideLocked = part ? partnerLocked[side] : locked[side];
  const who = tagPicking() ? (side === 0 ? (foeIsCpu() ? 'YOUR TEAM' : 'PLAYER 1 TEAM') : foeIsCpu() ? 'CPU TEAM' : 'PLAYER 2 TEAM') : setup.mode === 'online' ? (side === online.side ? nameOr('YOU') : online.theirName || 'OPPONENT') : side === 0 ? 'PLAYER 1' : ffaPicking ? 'CPU · + 2 MORE' : survival.picking ? 'MONSTERS' : arcade.picking ? 'FIRST FIGHT' : setup.mode === 'cpu' || (setup.mode === 'tag' && setup.tagVs === 'cpu') ? 'CPU' : setup.mode === 'training' ? 'DUMMY' : 'PLAYER 2';
  const active = selectSide === side && !allLocked();
  const art = comicOf(def);
  const alt = part ? '' : setup.alts[side], altOn = online.active ? side === online.side : side === 0 || !foeIsCpu(); // the CPU isn't a player: no colours to pick for it
  const artCss = altCss(def, alt);
  return `
    <div class="half h${side} ${active ? 'active' : ''} ${sideLocked ? 'locked' : ''} ${tagPicking() ? 'tagsel' : ''} ${statsOpen[side] ? 'stats-open' : ''}" style="--c:${def.color};--sky:${skyline(side ? 11 : 3)}" data-act="side" data-arg="${side}">
      <div class="bg"></div>
      <div class="art"${artCss ? ` style="filter:${artCss}"` : ''}>${art ? `<img class="pose" src="${art}" alt="${def.name}">` : `<div class="pose ini">${def.name[0]}</div>`}</div>
      <div class="tag"><span class="badge p${side}">${who}</span>${tagPicking() ? '' : locked[side] ? '<span class="lockd">✓ LOCKED IN</span>' : active ? '<span class="choosing">CHOOSING…</span>' : ''}</div>
      ${tagPicking() ? tagSlots(side) : ''}
      <div class="info">
        <div class="nm">${def.name}</div>
        <div class="ttl">${def.title}</div>
        ${part || (side === 1 && foeIsCpu()) ? '' : altPicker(side, id, alt, altOn)}
        <button class="stats-tog" data-act="stats" data-arg="${side}" aria-expanded="${statsOpen[side]}">${statsOpen[side] ? '✕ Hide stats' : 'ⓘ Stats'}</button>
        <div class="stats">${bars(id)}</div>
        ${TRAITS[id] ? `<div class="trait"><b>✦ ${TRAITS[id].name}</b> ${TRAITS[id].desc}</div>` : ''}
        <div class="chips"><span class="chip">${ICON[def.recovery]} ${def.recovery} recovery</span><span class="chip">💪 ${LIFT[def.lift]}</span><span class="chip">★ ${RATINGS[id].difficulty}</span></div>
      </div>
    </div>`;
}
function renderSelect() {
  const who = tagPicking() ? TAG_STEP() : ffaPicking ? 'Free-for-all' : survival.picking ? 'Survival' : arcade.picking ? 'Arcade' : setup.mode === 'online' ? 'you' : selectSide === 0 ? 'Player 1' : setup.mode === 'training' ? 'the dummy' : foeIsCpu() ? 'the CPU' : 'Player 2';
  const net = online.active;
  const netNote = net ? `<div class="net-sel"><span class="dot ok"></span>Online · room ${online.code} · ${online.ping || '…'} ms · vs <b>${online.theirName || 'opponent'}</b>${online.isHost ? ' · you pick the arena next' : ' · the host picks the arena next'}${locked[online.side] && !locked[1 - online.side] ? ' · waiting for your opponent to lock in…' : ''}<button class="pill net-ctl" data-nav data-act="moves">? Controls</button></div>` : '';
  return `
    <div class="screen select-screen">
      <div class="sel-top">
        <button class="btn-back" data-nav data-act="${net ? 'netleave' : 'title'}">◀ ${net ? 'Leave room' : 'Back'}</button>
        <h2 class="sel-h">${allLocked() ? 'Ready to fight' : tagPicking() ? `Pick ${who} <small>${selectSide * 2 + selectPart + 1} of 4</small>` : `Choose a fighter <small>for ${who}</small>`}</h2>
        ${prompts([['confirm', allLocked() ? 'Arena' : 'Preview · again to lock in'], ['back', 'Back']])}
      </div>
      ${netNote}
      <div class="vs">${selHalf(0)}${selHalf(1)}<svg class="seam" viewBox="0 0 100 100" preserveAspectRatio="none">${['glow', 'edge', 'core'].map((k) => `<line class="${k} ls" x1="54" y1="0" x2="46" y2="100"/><line class="${k} pt" x1="0" y1="54" x2="100" y2="46"/>`).join('')}</svg><div class="vsmark">VS</div></div>
      <div class="sel-bot">
      <div class="strip">
        ${ROSTER.map((c) => {
          const f = faceOf(c);
          const tm = tagPicking(), [pa, pb] = tm ? tagPartners() : ['', ''], cur = (s: number, p: number) => selectSide === s && selectPart === p;
          const l0 = tm ? (setup.p1 === c.id && (locked[0] || cur(0, 0)) ? '1' : pa === c.id && (partnerLocked[0] || cur(0, 1)) ? '1+' : '') : setup.p1 === c.id ? '1' : '';
          const r0 = foeIsCpu() ? 'C' : '2';
          const l1 = tm ? (setup.p2 === c.id && (locked[1] || cur(1, 0)) ? r0 : pb === c.id && (partnerLocked[1] || cur(1, 1)) ? r0 + '+' : '') : setup.p2 === c.id && !survival.picking ? r0 : '';
          return `<button class="th ${l0 ? 'pick1' : ''} ${l1 ? 'pick2' : ''}" data-nav data-act="pick" data-arg="${c.id}" style="--c:${c.color}" title="${c.name}">
            <span class="thi">${f ? `<img src="${f}" alt="${c.name}">` : `<b>${c.name[0]}</b>`}</span>
            <span class="thn">${c.name}</span>
            ${l0 ? `<i class="t1">${l0}</i>` : ''}${l1 ? `<i class="t2">${l1}</i>` : ''}
          </button>`;
        }).join('')}
      </div>
      <div class="options sel-opts">
        ${tagPicking() && canP2() ? tagOpts() : ''}
        <span class="sel-next">${ffaPicking ? 'Free-for-all: four fighters · pads 2–4 join as players, CPUs fill the empty seats · next: the arena' : survival.picking ? 'Survival: waves of monsters until you fall · health refills each wave · grab the pickups' : arcade.picking ? 'Arcade: 6 fights and a boss · next: the ladder' : tagPicking() && !allLocked() ? 'Guard + Jump swaps you with your partner in the fight' : locked[0] && locked[1] ? 'Fighters locked · next: pick the arena' : `Next: pick the arena${setup.mode === 'cpu' ? ', lives and CPU level' : ' and lives'}`}</span>
        ${net && locked[0] && locked[1] ? '<button class="fight" disabled>Arena…</button>' : allLocked()
          ? '<button class="fight" data-nav data-act="fight">ARENA ▶</button>'
          : `<button class="fight confirm" data-nav data-act="confirm">${net && locked[online.side] ? 'Waiting…' : `✓ Lock in<span class="cname"> ${charById(pickedId()).name}</span>`}</button>`}
      </div>
      </div>
    </div>`;
}
// ------------------------------------------------------------ arena select
/** How likely a ring-out is (1–5), shown on the arena screen. */
const DANGER: Record<LayoutId, [number, string]> = {
  rooftop: [2, 'Fence holds — until it breaks'], overpass: [4, 'Open sides, weak barriers'], construction: [3, 'Mesh edges, swinging crane'],
  market: [0, 'No ring-outs: shop fronts all round'], archive: [0, 'No ring-outs: walled hall'],
  foundry: [0, 'No ring-outs: walled roof'], lab: [0, 'No ring-outs: sealed chamber'],
};
function arenaImg(id: LayoutId, cls: string) {
  const u = arenaPreviews.get(id);
  return `<img class="${cls}${u ? '' : ' wait'}" data-prev="${id}" src="${u || 'data:image/gif;base64,R0lGODlhAQABAAAAACw='}" onerror="__prevMissing(this)" alt="">`;
}
function renderMap() {
  step('choosing an arena');
  setLoadCine(setup.arena); // fetched now, ready when the fight loads
  queueArenaPreviews();
  const net = online.active, host = !net || online.isHost;
  const i = LAYOUTS.findIndex((l) => l.id === setup.arena), cur = LAYOUTS[i];
  const [danger, dangerNote] = DANGER[cur.id];
  const nav = host ? 'data-nav ' : '';
  const p1 = charById(setup.p1), p2 = charById(setup.p2);
  const mini = (c: CharacterDef) => faceOf(c) ? `<img src="${faceOf(c)}" alt="${c.name}">` : `<b>${c.name[0]}</b>`;
  const team = (c: CharacterDef, side: 0 | 1) => [c, ...(setup.mode === 'tag' ? [charById(tagPartners()[side])] : [])].map((x) => `<span class="mv" style="--c:${x.color}">${mini(x)}</span>`).join('');
  const netNote = net ? `<div class="net-sel"><span class="dot ok"></span>Online · room ${online.code} · ${online.ping || '…'} ms · ${host ? 'you pick the arena — your opponent sees it live' : 'the host is picking the arena…'}<button class="pill net-ctl" data-nav data-act="moves">? Controls</button></div>` : '';
  return `
    <div class="screen map-screen">
      <div class="sel-top">
        <button class="btn-back" data-nav data-act="mapback">◀ Fighters</button>
        <h2 class="sel-h">Choose an arena <small>${net && !host ? 'host decides' : '◀ ▶ to browse'}</small></h2>
        ${prompts([['confirm', 'Fight'], ['back', 'Back']])}
      </div>
      ${netNote}
      <div class="map-main">
        <div class="map-hero ${cur.id}">
          ${arenaImg(cur.id, 'mh-img')}
          <div class="mh-shade"></div>
          ${host ? '<button class="mh-arr l" data-act="arenaStep" data-arg="-1" aria-label="Previous arena">◀</button><button class="mh-arr r" data-act="arenaStep" data-arg="1" aria-label="Next arena">▶</button>' : ''}
          <div class="mh-vs">${team(p1, 0)}<i>VS</i>${team(p2, 1)}</div>
          <div class="mh-info">
            <div class="mh-num">ARENA ${i + 1} / ${LAYOUTS.length}</div>
            <div class="mh-name">${cur.name}</div>
            <p class="mh-blurb">${cur.blurb}</p>
            ${danger ? `<div class="mh-danger"><span>Ring-out danger</span><i>${[1, 2, 3, 4, 5].map((k) => `<b class="${k <= danger ? 'on' : ''}"></b>`).join('')}</i><em>${dangerNote}</em></div>` : `<div class="mh-danger safe"><span class="noro">No ring-outs</span><em>${dangerNote.replace('No ring-outs: ', '')} · K.O. and finishers only</em></div>`}
          </div>
        </div>
        <div class="map-strip">${LAYOUTS.map((l, k) => `
          <button class="mt ${l.id === cur.id ? 'on' : ''}" ${nav}data-act="arena" data-arg="${l.id}" ${host ? '' : 'disabled'}>
            <span class="mti ${l.id}">${arenaImg(l.id, 'mt-img')}</span>
            <span class="mtn"><small>${k + 1}</small>${l.short}</span>
          </button>`).join('')}
        </div>
      </div>
      <div class="options map-opts">
        ${(setup.mode === 'cpu' || setup.mode === 'versus') && canP2() && !arcade.run && !survival.run && !online.active ? `<div class="opt"><span class="opt-label">Opponent</span><div class="seg">${(['cpu', 'versus'] as const).map((v) => `<button class="segbtn ${setup.mode === v ? 'on' : ''}" data-nav data-act="vsopp" data-arg="${v}">${v === 'cpu' ? 'Vs CPU' : 'Vs a friend'}</button>`).join('')}</div></div>` : ''}
        ${setup.mode === 'tag' ? '' : setup.mode === 'training' ? '<span class="sel-next">Training room · dummy options in the pause menu</span>' : `<div class="opt"><span class="opt-label">Lives</span><div class="seg">${[1, 2, 3, 5].map((n) => `<button class="segbtn ${setup.lives === n ? 'on' : ''}" ${nav}data-act="lives" data-arg="${n}" ${host ? '' : 'disabled'}>${n} ♥</button>`).join('')}</div></div>`}
        ${modsAllowed() ? `<div class="opt opt-mods"><span class="opt-label">Modifiers</span><div class="seg seg-wrap">${MOD_LIST.map(([k, n, d]) => `<button class="segbtn ${setup.mods[k] ? 'on' : ''}" data-nav data-act="mod" data-arg="${k}" title="${d}" aria-pressed="${!!setup.mods[k]}">${n}</button>`).join('')}</div></div>` : ''}
        ${setup.mode === 'cpu' || setup.mode === 'ffa' || (setup.mode === 'tag' && setup.tagVs === 'cpu') ? `<div class="opt"><span class="opt-label">CPU level</span><div class="seg">${(['easy', 'normal', 'hard'] as Difficulty[]).map((d) => `<button class="segbtn ${setup.diff === d ? 'on' : ''}" data-nav data-act="diff" data-arg="${d}">${d[0].toUpperCase() + d.slice(1)}</button>`).join('')}</div></div>` : ''}
        ${host ? '<button class="fight" data-nav data-act="fight">FIGHT ▶</button>' : '<button class="fight" disabled>Waiting for host…</button>'}
      </div>
    </div>`;
}
/** 2v2 Tag: who you fight (fighter select, when there's a choice). */
function tagOpts() {
  return `<div class="opt"><span class="opt-label">Opponent</span><div class="seg">${(['cpu', 'versus'] as const).map((v) => `<button class="segbtn ${setup.tagVs === v ? 'on' : ''}" data-nav data-act="tagvs" data-arg="${v}">${v === 'cpu' ? 'Vs CPU team' : 'Vs a friend'}</button>`).join('')}</div></div>`;
}
function renderResult() {
  if (!match?.ended) return '';
  const e = match.ended;
  const how = e.how === 'ko' ? 'K.O.' : e.how === 'ringout' ? 'Ring out' : 'Finisher';
  if (match.tag) return withReplay(renderTagResult(match, [true, setup.tagVs === 'versus']));
  if (replay) return replayEnd();
  if (party.active) return partyResult();
  if (survival.run && !online.active) return renderSurvivalResult(how); // before the free-for-all check: Survival is a multi-fighter match too
  if (match.multi) return withReplay(renderFfaResult(match, ffaSeatsFor([0, 1, 2, 3].filter((i) => ffaHuman[i]))));
  if (arcade.run && !online.active) return withReplay(renderArcadeResult(how));
  const wIdx = e.winner.idx;
  const label = setup.mode === 'cpu' ? (wIdx === 0 ? 'You win!' : 'CPU wins') : setup.mode === 'online' ? (wIdx === online.side ? 'You win!' : `${online.theirName || 'Opponent'} wins`) : `Player ${wIdx + 1} wins!`;
  // Every life of the match: finished ones from match.lifeStats, the last one from the fighters' current stats.
  const lives = [...match.lifeStats, { round: match.round, loser: e.loser.idx, how: e.how, stats: [match.fighters[0].stats, match.fighters[1].stats] as const }];
  const total = (i: number) => lives.reduce((t, L) => { const s = L.stats[i]; return { hits: t.hits + s.hits, throws: t.throws + s.throws, catches: t.catches + s.catches, recoveries: t.recoveries + s.recoveries, dmg: t.dmg + s.dmg }; }, { hits: 0, throws: 0, catches: 0, recoveries: 0, dmg: 0 });
  const howOf = (h: string) => (h === 'ko' ? 'K.O.' : h === 'ringout' ? 'Ring out' : 'Finisher');
  const stat = (f: typeof e.winner) => { const t = total(f.idx); return `
    <div class="rstat" style="--c:${f.def.color}">${faceOf(f.def) ? `<img class="mini" src="${faceOf(f.def)}" alt="">` : por(f.def, 'mini')}<div><b>${f.def.name}</b>
      <span>${Math.round(t.dmg)} damage · ${t.hits} hits · ${t.throws} throws · ${t.catches} catches · ${t.recoveries} recoveries</span></div></div>`; };
  const lifeRows = lives.length < 2 ? '' : `
    <div class="rlives">${lives.map((L) => `
      <div class="rlife"><b>Round ${L.round}</b>${[0, 1].map((i) => `<span style="--c:${match!.fighters[i].def.color}">${match!.fighters[i].def.name} <em>${Math.round(L.stats[i].dmg)} dmg · ${L.stats[i].hits} hits</em></span>`).join('')}<i>✕ ${match!.fighters[L.loser].def.name} · ${howOf(L.how)}</i></div>`).join('')}
    </div>`;
  return `
    <div class="screen result-screen" style="--c:${e.winner.def.color};--sky:${skyline(19)}">
      <div class="result-art"><div class="bg"></div>${comicOf(e.winner.def) ? `<img class="result-img" src="${comicOf(e.winner.def)}" alt="">` : por(e.winner.def, 'result-img')}</div>
      <div class="result-body">
        <p class="kicker">${how}</p>
        <h1 class="result-big">${label}</h1>
        <p class="sub">${e.winner.def.name} takes the bout.</p>
        ${online.active && ranked.result?.match === `${online.code}-${match.seed}` ? rankResultLine() : ''}
        <div class="rstats">${stat(match.fighters[0])}${stat(match.fighters[1])}</div>${lifeRows}
        ${lastUnlocks.length ? `<div class="ar-new">${lastUnlocks.map((u) => `<span>🔓 NEW · ${u}</span>`).join('')}</div>` : ''}
        <div class="row-btns">${online.active ? `
          <button class="btn2 primary" data-nav data-act="rematch">${online.session?.rematchMine ? 'Waiting for opponent…' : online.session?.rematchTheirs ? '↻ Rematch (opponent is ready)' : '↻ Rematch'}</button>
          <button class="btn2" data-nav data-act="netlobby">Change fighters</button>
          <button class="btn2" data-nav data-act="title">Leave</button>
          ${online.theirCode ? `<span class="nm-acts"><button class="pill" data-nav data-act="nm-hide" data-arg="${online.theirCode}">Hide their name</button><button class="pill" data-nav data-act="nm-report" data-arg="${online.theirCode}">Report</button></span>` : ''}` : `
          <button class="btn2 primary" data-nav data-act="rematch">↻ Rematch</button>
          ${canReplay() ? '<button class="btn2" data-nav data-act="replay">▶ Watch replay</button>' : ''}
          <button class="btn2" data-nav data-act="swap">⇄ Swap sides</button>
          <button class="btn2" data-nav data-act="select">Change fighters</button>
          <button class="btn2" data-nav data-act="title">Main menu</button>`}
        </div>
      </div>
    </div>`;
}

let boardReturn: Screen = 'online';
/** Leaderboard row whose Hide / Report buttons are open. */
let lbOpen = '';
/** Leaderboard: this season's top 20 by online rank, your own rating underneath. */
function renderBoard() {
  const me = ranked.me, rows = board.rows ?? [];
  const days = board.ends ? Math.max(0, Math.ceil((board.ends - Date.now()) / 86400000)) : 0;
  const body = board.state === 'loading' && !board.rows ? '<p class="note">Loading…</p>'
    : board.state === 'off' ? '<p class="note">The rank service cannot be reached right now.</p>'
    : !rows.length ? '<p class="note">No online games yet this season. Play one to be first on the board.</p>'
    : `<ol class="lb-list">${rows.map((r, i) => { const [tn, , col] = tierOf(r.rating); return `<li class="${r.id === friends.id ? 'me' : ''}"><span class="lb-n">${i + 1}</span><b>${shownName(r.name, r.id) || 'Player ' + r.id.slice(0, 4)}</b><span class="lb-t" style="color:${col}">${tn}</span><span class="lb-r">${r.rating}</span><small>${r.wins}–${r.games - r.wins}</small>${r.id === friends.id ? '<span></span>' : `<button class="lb-more" data-nav data-act="nm-menu" data-arg="${r.id}" aria-label="Hide or report">⋯</button>`}${lbOpen === r.id ? `<span class="lb-acts"><button class="pill" data-nav data-act="nm-hide" data-arg="${r.id}">Hide name</button><button class="pill" data-nav data-act="nm-report" data-arg="${r.id}">Report</button></span>` : ''}</li>`; }).join('')}</ol>`;
  return `
    <div class="screen online-screen board-screen">
      <div class="topbar"><button class="pill" data-nav data-act="rk-board-back">← Back</button><h2>Leaderboard <small>season ${board.season || ranked.me?.season || ''}${days ? ` · ${days} day${days === 1 ? '' : 's'} left` : ''}</small></h2><button class="pill" data-nav data-act="rk-board">↻</button></div>
      <div class="net-body">${body}${me ? `<p class="lb-me">You: ${rankBadge(me)} · ${me.wins}–${me.games - me.wins}</p>` : ''}</div>
    </div>`;
}
/** Profile: online rank (tier, placement), this season, last season's finish and the lifetime record. */
function rankCard() {
  if (ranked.status === 'unknown' && !rankFetching) { rankFetching = true; void fetchMe(friends.id).finally(() => { rankFetching = false; }); }
  const r = ranked.me;
  if (ranked.status === 'off' || !r) return `<div class="net-card"><h3>Online rank</h3><p>${ranked.status === 'off' ? 'The rank service cannot be reached right now.' : 'Loading…'}</p></div>`;
  const L = r.life ?? { games: r.games, wins: r.wins, peak: r.peak };
  const wl = (g: number, w: number) => `${g} game${g === 1 ? '' : 's'} · ${w}–${g - w}${g ? ` (${Math.round((100 * w) / g)} % wins)` : ''}`;
  return `<div class="net-card rk-card"><h3>Online rank · season ${r.season}</h3>
    <p>${rankBadge(r)}</p>
    <p class="note"><b>This season:</b> ${wl(r.games, r.wins)} · best ${r.peak}${r.last ? ` · <b>last season:</b> ${r.last.tier} (best ${r.last.peak})` : ''}</p>
    <p class="note"><b>Lifetime:</b> ${wl(L.games, L.wins)} · best ever ${L.peak} (${tierOf(L.peak)[0]})</p>
    <button class="btn2" data-nav data-act="rk-board">🏆 Leaderboard</button>
    <p class="note">Every online 1v1 counts toward your rank. Tiers: ${TIERS.map(([n, at, c]) => `<span style="color:${c}">${n} ${at || ''}</span>`).join(' · ')}. Reach Gold in a season for the Contender colours.</p></div>`;
}
function render(s: Screen): string {
  if (s === 'start') return renderStart();
  if (s === 'title') return renderTitle();
  if (s === 'online') return renderOnline();
  if (s === 'party') return renderParty();
  if (s === 'board') return renderBoard();
  if (s === 'friends') return renderFriends();
  if (s === 'training') return renderTrainingMenu(tutorial.done, charById(setup.p1).name);
  if (s === 'tutdone') return tutorial.renderDone();
  if (s === 'trials') return renderTrialsScreen(ROSTER, trialFighter, (c) => (faceOf(c) ? `<img class="mini" src="${faceOf(c)}" alt="">` : por(c, 'mini')));
  if (s === 'rewards') return renderRewards();
  if (s === 'arcade' && arcade.run) return renderLadder();
  if (s === 'vscard' && arcade.run) return renderVersusCard();
  if (s === 'profile') return `
    <div class="screen online-screen profile-screen">
      <div class="topbar"><button class="pill" data-nav data-act="profile-back">← Back</button><h2>Player name</h2><span></span></div>
      <div class="net-body">
        <div class="net-card">
          <h3>Your name</h3>
          <p>Saved on this device. It shows on the fight HUD and results, and your online opponent sees it.</p>
          <input id="nameIn" class="net-code-in name-in" maxlength="${NAME_MAX}" placeholder="NAME" value="${playerName}" autocomplete="nickname" spellcheck="false" enterkeyhint="done" onkeydown="if(event.key==='Enter'){event.preventDefault();window.__game.act('name-save')}">
          <button class="btn2 primary" data-nav data-act="name-save">Save</button>
        </div>
        ${rankCard()}
      </div>
    </div>`;
  if (s === 'select') { if (online.active) syncOnlineSelect(); return renderSelect(); }
  if (s === 'map') { if (online.active) syncOnlineSelect(); return renderMap(); }
  if (s === 'result') return renderResult();
  if (s === 'settings') return renderSettings();
  if (s === 'credits') return renderCredits();
  if (s === 'pause') return `
    <div class="screen pause-screen${trainer.active ? ' tr-pause' : ''}">
      <div class="card">
        <h2 class="paused-h">${tutorial.active ? 'Tutorial' : trials.active ? 'Trials' : trainer.active ? 'Training' : 'Paused'}</h2>
        <button class="btn2 primary wide" data-nav data-act="resume">▶ Resume</button>
        ${tutorial.active ? tutorial.pauseHtml() : trials.active ? trials.pauseHtml() : trainer.active ? trainer.pauseHtml() : online.active ? `<p class="note">${online.phase === 'fight' ? 'Online: the match is paused for both players.' : 'Online: the intro keeps running.'}</p><button class="btn2 wide" data-nav data-act="netlobby">Change fighters</button>` : '<button class="btn2 wide" data-nav data-act="rematch">↻ Restart bout</button>'}
        <button class="btn2 wide" data-nav data-act="moves">? How to play</button>
        <button class="btn2 wide" data-nav data-act="settings">⚙ Settings</button>
        <button class="btn2 wide" data-nav data-act="title">${online.active ? 'Leave match' : 'Quit to menu'}</button>
      </div>
    </div>`;
  if (s === 'padsetup') {
    const steps = PAD_STEPS.map(([a, name], i) => {
      const src = setupBind[a];
      const got = src && src.length ? ('b' in src[0] ? `button ${src[0].b}` : `axis ${src[0].a}${src[0].dir > 0 ? '+' : '−'}`) : '';
      return `<li class="${i === setupStep ? 'cur' : i < setupStep ? 'done' : ''}"><b>${name}</b><span>${i < setupStep ? (got || 'skipped') : i === setupStep ? 'press a button…' : ''}</span></li>`;
    }).join('');
    const pad = navigator.getGamepads ? Array.from(navigator.getGamepads()).find((g) => g && g.connected) : null;
    return `
    <div class="screen how-screen">
      <div class="topbar"><button class="pill" data-nav data-act="padsetup-cancel">← Back</button><h2>Set up controller</h2><span></span></div>
      <div class="how-body">
        ${pad ? `<p class="note">Controller: <b>${pad.id.replace(/</g, '')}</b></p>` : '<p class="note"><b>Plug in or press a button on your controller.</b></p>'}
        <p class="note">Press the button you want for each action. Triggers work too.</p>
        <ol class="padsteps">${steps}</ol>
        <div class="padopts"><button class="pill" data-nav data-act="padsetup-skip">Skip this one</button><button class="pill" data-nav data-act="padsetup-reset">Reset to default</button></div>
      </div>
    </div>`;
  }
  if (s === 'moves') {
    const tab = (id: typeof howTab, label: string) => `<button class="tab ${howTab === id ? 'on' : ''}" data-nav data-act="tab" data-arg="${id}">${label}</button>`;
    const k = (x: string) => `<kbd>${x}</kbd>`;
    const kp = (x: string) => `<kbd>${layoutText(x)}</kbd>`; // pad button, named for the active layout
    const ctl: [string, string, string, string][] = [
      ['Move', 'Left stick', (['up', 'left', 'down', 'right'] as const).map((x) => k(keyName(kbKey(0, x)))).join(''), 'Drag anywhere on the left'],
      ['Attack', kp('X'), k(keyName(kbKey(0, 'attack'))), 'ATTACK'],
      ['Jump', kp('A'), k(keyName(kbKey(0, 'jump'))), 'JUMP'],
      ['Grab / pick up / throw', kp('Y'), k(keyName(kbKey(0, 'grab'))), 'GRAB (becomes THROW)'],
      ['Guard (tap as a prop arrives to catch it)', padLayout === 'gamecube' ? kp('B') : kp('B') + '/' + kp('LT'), k(keyName(kbKey(0, 'guard'))), 'GUARD (+ stick = dodge)'],
      ['Mobility: sprint, swing, fly, teleport', kp('LB'), k(keyName(kbKey(0, 'mobility'))), 'DASH (hold)'],
      ['Power modifier', padLayout === 'gamecube' ? kp('RT') : kp('RT') + '/' + kp('RB'), k(keyName(kbKey(0, 'power'))), 'SPECIAL = power attack · hold to charge it up'],
      ['Pause', k('Start'), k(keyName(kbKey(0, 'pause'))), '❚❚'],
    ];
    const body = howTab === 'controls' ? `
      <table class="ctl"><thead><tr><th>Action</th><th>Gamepad</th><th>Keyboard</th><th>Touch</th></tr></thead>
      <tbody>${ctl.map(([a, g, kb, t]) => `<tr><td>${a}</td><td>${g}</td><td>${kb}</td><td>${t}</td></tr>`).join('')}</tbody></table>
      <div class="padopts"><span class="opt-label">Button layout</span><div class="seg">${(['xbox', 'gamecube'] as const).map((l) => `<button class="segbtn ${padLayout === l ? 'on' : ''}" data-nav data-act="layout" data-arg="${l}">${l === 'xbox' ? 'Xbox' : 'GameCube'}</button>`).join('')}</div>
        <button class="pill" data-nav data-act="padsetup">🎮 Set up controller</button>
        <button class="pill" data-nav data-act="settings">⚙ Settings: keys, camera, graphics, sound, accessibility</button></div>
      <p class="note"><b>On a phone:</b> drag anywhere on the left half to move. <b>GUARD + SPECIAL</b> together = super block. Extra buttons pop up when you can use them: <b>RAGE</b> (meter full), <b>FINISH</b> (opponent in Danger), <b>RECOVER</b> (knocked into the air) and <b>CHARGE</b> (hold to refill energy).</p>
      <p class="note">GameCube controllers switch to the GameCube layout automatically. If a button doesn't respond (some adapters report unusual button numbers), use <b>Set up controller</b> and press each button once.</p>
      <p class="note">Player 2 on keyboard: ${keysLine(1)}.</p>`
      : howTab === 'combat' ? `
      <div class="tips">
        <div class="tip"><h4>Combos</h4><p>Press ${kp('X')} up to three times for a chain. Attack while running, jumping or using mobility for different moves.</p></div>
        <div class="tip"><h4>Power moves</h4><p>Hold ${kp('RT')} and press ${kp('X')}. Keep ${kp('X')} held to charge a stronger version, or use it while running for a dash attack. Power moves cost energy (the blue pips).</p></div>
        <div class="tip"><h4>Grabs &amp; throws</h4><p>${kp('Y')} grabs the opponent or picks up an object. Press ${kp('X')} to pummel, ${kp('Y')} to throw. ${kp('RT')}+${kp('Y')} is your fighter's power grapple. <b>Grabbed?</b> Tap ${kp('Y')} right away to break free (not out of a power grapple).</p></div>
        <div class="tip"><h4>Breakthrough</h4><p>Launch them hard into the edge of the arena while they still have health and they crash through into the next part of the city. The fight carries on there (once per round).</p></div>
        <div class="tip"><h4>Defence</h4><p>Hold ${kp('B')} to guard, and add a direction to roll away. ${kp('RT')}+${kp('B')} super-blocks and reflects projectiles. <b>Perfect guard:</b> tap ${kp('B')} just as a punch or kick lands to counter it with a takedown exchange that leaves them staggered.</p></div>
        <div class="tip"><h4>Energy &amp; Rage</h4><p>Hold ${kp('RT')} while standing still to recharge. Landing hits fills Rage: tap ${kp('RT')} when it's full for ${TUNING.rageDuration}s of unlimited power.</p></div>
        <div class="tip"><h4>Winning</h4><p>Empty their health (<b>K.O.</b>), knock them off the edge (<b>Ring out</b>), or press ${kp('RT')}+${kp('Y')} when they flash <b>DANGER</b> and you have one energy pip (<b>Finisher</b>).</p></div>
        <div class="tip"><h4>Recovery</h4><p>Knocked into the air? Press ${kp('LB')}+${kp('RT')} to recover. Each fighter recovers differently, and it costs energy.</p></div>
        <div class="tip"><h4>The arena</h4><p>Fences and barriers break. Every broken section is a new way to win by ring out, for either fighter.</p></div>
      </div>`
      : fighterCards();
    return `
    <div class="screen how-screen">
      <div class="topbar"><button class="pill" data-nav data-act="back">← Back</button><h2>How to play</h2><span></span></div>
      <div class="tabs">${tab('controls', 'Controls')}${tab('combat', 'Combat')}${tab('fighters', 'Fighters')}</div>
      <div class="how-body">${body}</div>
    </div>`;
  }
  return '';
}

let movesReturn: Screen = 'title';
/** Where Settings / controller set-up return to. */
let settingsReturn: Screen = 'title';
let padsetupReturn: Screen = 'moves';
let rewardsReturn: Screen = 'title';
let profileReturn: Screen = 'title';
function rerender(keepFocus = true) {
  const i = focusIdx;
  // Redrawing builds the page again: put every scrolled panel back where it was, then the highlight.
  const all = () => [menu, ...menu.querySelectorAll<HTMLElement>('*')];
  const tops = all().map((e) => e.scrollTop), key = screen;
  showScreen(screen);
  if (key === screen) all().forEach((e, k) => { if (tops[k]) e.scrollTop = tops[k]; });
  if (keepFocus) setFocus(i);
}
function act(a: string, arg?: string) {
  if (a === 'back' || a === 'title') sfx.back(); else if (a === 'confirm' || a === 'fight') sfx.lockIn(); else sfx.select();
  if (onlineAct(a, arg)) return;
  if (a.startsWith('tr-') && a !== 'tr-room') { if (trainer.act(a, arg)) act('resume'); else rerender(); return; }
  switch (a) {
    case 'training': showScreen('training'); break;
    case 'tr-room': setup.mode = 'training'; act('select'); break;
    case 'tut-offer-yes': if (tutorial.offerReady) { tutorial.closeOffer(); act('tut-start'); } break;
    case 'tut-offer-no': if (tutorial.offerReady) { tutorial.closeOffer(); rerender(); } break;
    case 'tut-start': tutorial.closeOffer(); setup.mode = 'tutorial'; setup.p2 = 'basalt'; setup.arena = 'foundry'; setup.lives = 1; goLandscape(); startMatch(false); break;
    case 'tut-skip': tutorial.skip(); act('resume'); break;
    case 'trials': endIntro(); trainer.end(); tutorial.end(); trials.end(); if (match) { match.dispose(); match = null; } hud.show(false); if (setup.mode === 'trials') setup.mode = 'cpu'; startMusic('menu'); touchRoot.classList.add('off'); paused = false; showScreen('trials'); break;
    case 'trial-fighter': trialFighter = arg ?? trialFighter; rerender(); break;
    case 'trial-go': trialIdx = Number(arg) || 0; setup.mode = 'trials'; setup.p1 = trialFighter; setup.alts = [lastAlt(trialFighter), '']; setup.p2 = trialFighter === 'tether' ? 'shunt' : 'tether'; setup.arena = 'foundry'; setup.lives = 1; goLandscape(); startMatch(false); break;
    case 'trial-next': trials.go(trials.idx + 1); act('resume'); break;
    case 'trial-prev': trials.go(trials.idx - 1); act('resume'); break;
    case 'trial-retry': trials.retry(); act('resume'); break;
    case 'tut-retry': tutorial.restartLesson(); act('resume'); break;
    case 'start': startPressed(); break;
    case 'online': online.error = ''; showScreen('online'); break;
    case 'qm-start': if (online.active) online.close(); online.error = ''; ranked.result = null; qm.start(ranked.me?.rating ?? 1000); showScreen('online'); break;
    case 'rk-board': if (screen !== 'board') boardReturn = screen; showScreen('board'); void fetchBoard(); break;
    case 'rk-board-back': showScreen(boardReturn); break;
    case 'nm-hide': if (arg) { hidePlayer(arg); lbOpen = ''; toast('Name hidden. Undo in Settings → Hidden players'); rerender(); } break;
    case 'nm-report': if (arg) { const row = board.rows?.find((r) => r.id === arg); reportPlayer(arg, row?.name ?? online.session?.them.name ?? '', screen === 'board' ? 'leaderboard' : 'online match'); } break;
    case 'nm-menu': lbOpen = lbOpen === arg ? '' : arg ?? ''; rerender(); break;
    case 'nm-unhide': unhideAll(); toast('Hidden names show again'); rerender(); break;
    case 'nm-mail': window.open('mailto:breaklinedev@gmail.com?subject=Breakline', '_blank'); break;
    case 'qm-cancel': qm.stop(false); online.close(); online.error = ''; showScreen('online'); break;
    case 'online-host': online.host(); break;
    case 'online-join': { const el = document.getElementById('roomCode') as HTMLInputElement | null; const v = (el?.value ?? '').trim().toUpperCase(); if (isPartyCode(v)) { online.close(); party.join(v); } else online.join(v); break; }
    // ---- Party rooms (party.ts): online free-for-all / 2v2 Tag for up to 4
    case 'replay': startReplay(); break;
    case 'replay-again': { const rep = replayRep; if (!rep) break; replay = new Player(rep); setup.arena = rep.setup.arena; startMatch(false, rep.setup.seed); if (match && rep.setup.tag && !match.tag) match.setTag(true); if (match) match.restart(rep.setup.seed); hud.setNames(match!, ['REPLAY', rep.setup.title]); break; }
    case 'replay-exit': endReplay(); break;
    case 'party-host': qm.stop(false); online.close(); online.error = ''; party.host(); break;
    case 'party-host-surv': qm.stop(false); online.close(); online.error = ''; party.host(); party.setRules({ mode: 'survival' }); break;
    case 'party-leave': party.close(); partyCfg = null; if (match) { match.dispose(); match = null; hud.show(false); touchRoot.classList.add('off'); } endIntro(); setup.mode = 'cpu'; startMusic('menu'); showScreen('online'); break;
    case 'party-pick': { const me = party.members[party.seat]; if (me && arg) party.setPick(arg, false, me.pick === arg ? me.alt : lastAlt(arg)); break; }
    case 'party-watch': { const me = party.members[party.seat]; if (me) party.setWatching(!me.spec); break; }
    case 'party-ready': { const me = party.members[party.seat]; if (me) party.setPick(me.pick, !me.locked, me.alt); break; }
    case 'party-mode': party.setRules({ mode: arg as PartyMode }); break;
    case 'party-arena': { const i = LAYOUTS.findIndex((l) => l.id === party.arena); party.setRules({ arena: LAYOUTS[(i + 1) % LAYOUTS.length].id }); break; }
    case 'party-lives': party.setRules({ lives: Number(arg) }); break;
    case 'party-cpu': party.setRules({ cpuFill: arg === '1' }); break;
    case 'party-diff': party.setRules({ diff: arg as Difficulty }); break;
    case 'party-start': party.start(); break;
    case 'party-again': party.rematch(); break;
    case 'party-lobby': party.toLobby(); break;
    case 'party-copy-watch': try { void navigator.clipboard.writeText(party.shareUrl.replace('party=', 'watch=')); toast('Watch link copied'); } catch { /* */ } break;
    case 'party-copy': try { void navigator.clipboard.writeText(party.shareUrl); toast('Link copied'); } catch { /* */ } break;
    case 'online-copy': try { void navigator.clipboard.writeText(online.shareUrl); toast('Link copied'); } catch { toast(online.shareUrl); } break;
    case 'online-leave': break;
    case 'title-raw': act('title'); break;
    // Versus (one menu entry for CPU and 2-player): the CPU unless a second controller is connected; a pad
    // connecting or leaving while picking switches it, and the arena screen's Opponent toggle overrides it.
    case 'vs': vsAuto = true; act('mode', vsAutoMode()); vsAuto = true; break;
    case 'vsopp': if (twoPads()) break; vsAuto = false; if (setup.mode === 'cpu' || setup.mode === 'versus') { setup.mode = arg === 'versus' ? 'versus' : 'cpu'; rerender(); } break;
    case 'mode': vsAuto = false; if (match) act('title'); arcadeEnd(); survivalEnd(); ffaPicking = false; setup.mode = arg === 'cpu' && twoPads() ? 'versus' : arg as Mode; selectSide = 0; locked[0] = locked[1] = false; setup.alts = [lastAlt(setup.p1), '']; showScreen('select'); break;
    case 'side': if (arcade.picking || survival.picking || ffaPicking) break; if (tagPicking()) { if (selectSide === Number(arg)) break; act('slot', `${arg}0`); return; } selectSide = Number(arg) as 0 | 1; locked[selectSide] = false; rerender(); break;
    // ---- Arcade (arcade.ts) / Rewards (rewards.ts)
    // ---- Survival (survival.ts): pick a fighter, then waves until you fall
    case 'survival': arcadeEnd(); survivalEnd(); survival.picking = true; setup.mode = 'cpu'; selectSide = 0; locked[0] = locked[1] = false; setup.alts = [lastAlt(setup.p1), '']; showScreen('select'); break;
    case 'surv-fight': {
      const r = survival.run;
      if (!r) break;
      setup.mode = 'cpu'; setup.p1 = r.player; setup.alts = [r.alt, '']; setup.arena = r.arena; setup.diff = 'normal';
      clearLastUnlocks();
      goLandscape(); startMatch(false);
      if (match) { survivalStart(match); hud.setNames(match, [nameOr('YOU'), 'MONSTERS']); }
      break;
    }
    case 'surv-again': { const r = survival.run; if (!r) break; survivalBegin(r.player, r.alt); act('surv-fight'); break; }
    case 'surv-quit': survivalEnd(); act('title'); break;
    // ---- Free-for-all (ffa.ts): pick your fighter, then the arena; three CPU fighters join
    case 'ffa': arcadeEnd(); survivalEnd(); if (match) { match.dispose(); match = null; hud.show(false); } ffaPicking = true; setup.mode = 'ffa'; selectSide = 0; locked[0] = locked[1] = false; setup.alts = [lastAlt(setup.p1), '']; setup.p2 = ffaLineup(setup.p1)[1]; startMusic('menu'); showScreen('select'); break;
    case 'ffa-again': goLandscape(); startMatch(false); break;
    // ---- 2v2 Tag (tag.ts): both sides pick their point fighter, partners and opponent on the arena screen
    case 'tag': arcadeEnd(); survivalEnd(); ffaPicking = false; if (match) { match.dispose(); match = null; hud.show(false); } setup.mode = 'tag'; vsAuto = true; setup.tagVs = vsAutoMode(); tagReset(); selectSide = 0; locked[0] = locked[1] = false; setup.alts = [lastAlt(setup.p1), '']; startMusic('menu'); showScreen('select'); break;
    case 'tag-again': goLandscape(); startMatch(false); break;
    case 'tagvs': if (twoPads()) break; vsAuto = false; setup.tagVs = arg === 'versus' ? 'versus' : 'cpu'; rerender(); break;
    case 'slot': { if (!tagPicking()) break; selectSide = arg![0] === '1' ? 1 : 0; selectPart = arg![1] === '1' ? 1 : 0; (selectPart ? partnerLocked : locked)[selectSide] = false; rerender(); break; }
    case 'arcade': survivalEnd(); arcadeEnd(); arcade.picking = true; setup.mode = 'cpu'; selectSide = 0; locked[0] = locked[1] = false; setup.alts = [lastAlt(setup.p1), '']; setup.p2 = ladderFor(setup.p1, arcade.tier)[0].opp; showScreen('select'); break;
    case 'arc-back': arcade.run = null; arcade.picking = true; locked[0] = false; selectSide = 0; showScreen('select'); break;
    case 'arc-tier': if (arcade.run && !arcade.run.started) { arcade.tier = arg === 'hard' ? 'hard' : 'standard'; arcade.run.setTier(arcade.tier); } rerender(); break;
    case 'arc-go': showScreen('vscard'); break;
    case 'arc-fight': {
      const r = arcade.run;
      if (!r) break;
      arcadeStart();
      setup.mode = 'cpu'; setup.p1 = r.player; setup.alts = [r.alt, '']; setup.p2 = r.cur.opp; setup.arena = r.cur.arena; setup.diff = r.cur.diff;
      r.inMatch = true; r.fresh = []; r.last = null;
      clearLastUnlocks();
      goLandscape(); startMatch();
      break;
    }
    case 'arc-next': showScreen('vscard'); break;
    case 'arc-continue': arcadeContinue(); showScreen('vscard'); break;
    case 'arc-again': { const r = arcade.run; if (!r) break; arcadeBegin(r.player, r.alt); if (match) { match.dispose(); match = null; } hud.show(false); startMusic('menu'); showScreen('arcade'); setFocus(focusables().findIndex((e) => e.dataset.act === 'arc-go')); break; }
    case 'arc-quit': arcadeEnd(); act('title'); break;
    case 'rewards': if (screen !== 'rewards') rewardsReturn = screen; showScreen('rewards'); break;
    case 'rw-tab': rewardsState.tab = arg as RewardsTab; rerender(); break;
    case 'rw-back': showScreen(rewardsReturn); break;
    case 'alt': {
      const [sd, al] = (arg ?? '').split(':');
      const side = Number(sd) === 1 ? 1 : 0, id = side === 0 ? setup.p1 : setup.p2;
      if (!isUnlocked(id, al)) break;
      setup.alts[side] = al;
      if (side === 0) rememberAlt(id, al);
      if (side === 0 && arcade.run && !arcade.run.started) arcade.run.alt = al;
      rerender();
      break;
    }
    case 'stats': { const sd = Number(arg) as 0 | 1; statsOpen[sd] = !statsOpen[sd]; rerender(); break; }
    case 'pick': {
      // Tap = preview (stats, trait, portrait). Tapping the previewed fighter again confirms it.
      const cur = pickedId();
      if (tagPicking() && cur !== arg) {
        // A team is two different fighters: whoever is already locked in on this side can't be picked again.
        const lead = selectSide === 0 ? setup.p1 : setup.p2;
        if (selectPart ? lead === arg : partnerLocked[selectSide] && tagPartners()[selectSide] === arg) { toast(`${charById(arg!).name} is already on this team`); break; }
        if (selectPart) { setup.partners[selectSide] = arg!; partnerLocked[selectSide] = false; rerender(); break; }
      }
      if (cur === arg) { act('confirm'); return; }
      if (selectSide === 0) setup.p1 = arg!; else setup.p2 = arg!;
      setup.alts[selectSide] = selectSide === 0 ? lastAlt(arg!) : '';
      if (arcade.picking) setup.p2 = ladderFor(setup.p1, arcade.tier)[0].opp;
      if (ffaPicking) setup.p2 = ffaLineup(setup.p1)[1];
      locked[selectSide] = false;
      rerender();
      break;
    }
    case 'confirm': {
      if (survival.picking) { locked[0] = true; survivalBegin(setup.p1, setup.alts[0]); act('surv-fight'); break; }
      if (ffaPicking) { locked[0] = locked[1] = true; ffaPicking = false; showScreen('map'); break; }
      if (arcade.picking) { // Arcade: only the player's fighter is picked, then the ladder
        locked[0] = true;
        arcadeBegin(setup.p1, setup.alts[0]);
        showScreen('arcade');
        setFocus(focusables().findIndex((e) => e.dataset.act === 'arc-go'));
        break;
      }
      if (tagPicking()) {
        (selectPart ? partnerLocked : locked)[selectSide] = true;
        if (!tagNext()) { showScreen('map'); break; }
        showScreen('select');
        setFocus(focusables().findIndex((e) => e.dataset.act === 'confirm'));
        break;
      }
      locked[selectSide] = true;
      if (!locked[1]) selectSide = 1;
      else if (!locked[0]) selectSide = 0;
      if (locked[0] && locked[1]) { showScreen('map'); break; } // both in: on to the arena
      showScreen('select');
      const f = focusables();
      // Both locked: jump to FIGHT; otherwise to the next confirm button.
      setFocus(f.findIndex((e) => e.dataset.act === 'fight' || e.dataset.act === 'confirm'));
      break;
    }
    case 'fight':
      if (screen === 'select') { showScreen('map'); break; }
      goLandscape(); startMatch(); break;
    case 'mapback': showScreen('select'); setFocus(focusables().findIndex((e) => e.dataset.act === 'fight')); break; // fighters stay locked
    case 'arena': setup.arena = layoutOr(arg); rerender(); break;
    case 'arenaStep': {
      const i = LAYOUTS.findIndex((l) => l.id === setup.arena);
      setup.arena = LAYOUTS[(i + Number(arg) + LAYOUTS.length) % LAYOUTS.length].id;
      rerender();
      break;
    }
    case 'diff': setup.diff = arg as Difficulty; rerender(); break;
    case 'mod': { const k = arg as keyof Mods; if (setup.mods[k]) delete setup.mods[k]; else setup.mods[k] = true; try { localStorage.setItem('bl.mods', JSON.stringify(setup.mods)); } catch { /* */ } rerender(); break; }
    case 'lives': setup.lives = Number(arg); try { localStorage.setItem('bl.lives', String(setup.lives)); } catch { /* */ } rerender(); break;
    case 'tab': howTab = arg as typeof howTab; rerender(); break;
    case 'title': if (replay) { replay = null; replayRep = null; replayBar.classList.remove('on'); keysHint.style.visibility = ''; } if (party.active) { party.close(); partyCfg = null; } arcadeEnd(); survivalEnd(); ffaPicking = false; if (setup.mode === 'ffa' || setup.mode === 'tag') setup.mode = 'cpu'; titleHero = ROSTER[Math.floor(Math.random() * ROSTER.length)]; titleSet = pickTitleSet(); endIntro(); trainer.end(); tutorial.end(); trials.end(); if (setup.mode === 'training' || setup.mode === 'tutorial' || setup.mode === 'trials') setup.mode = 'cpu'; if (match) { match.dispose(); match = null; } hud.show(false); startMusic('menu'); touchRoot.classList.add('off'); showScreen('title'); break;
    case 'select': startMusic('menu'); endIntro(); trainer.end(); tutorial.end(); trials.end(); if (setup.mode === 'tutorial' || setup.mode === 'trials') setup.mode = 'cpu'; tagReset(); selectSide = 0; locked[0] = locked[1] = false; if (match) { match.dispose(); match = null; } hud.show(false); showScreen('select'); break;
    case 'rematch': rematch(false); break;
    case 'swap': rematch(true); break;
    case 'resume': paused = false; showScreen('none'); if (match && !match.ended && !party.active && !practiceMode()) { resumeCd = RESUME_MS; resumePausePrev = true; } break;
    case 'quit-app': desktop?.quit(); break;
    case 'settings': if (screen !== 'settings' && screen !== 'padsetup' && screen !== 'profile') settingsReturn = screen; rebinding = null; showScreen('settings'); break;
    case 'netlog-copy': {
      const lines = netLogSaved();
      const text = `BREAKLINE network log · version ${__APP_VERSION__} · build ${__APP_BUILD__} · ${navigator.userAgent}\n` + lines.join('\n');
      const done = () => toast(`Network log copied (${lines.length} lines): paste it in a message`);
      const fallback = () => { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); done(); } catch { toast('Could not copy: select the log by hand'); } ta.remove(); };
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, fallback); else fallback();
      break;
    }
    case 'credits': showScreen('credits'); break;
    case 'credits-back': showScreen('settings'); break;
    case 'settings-back': rebinding = null; showScreen(settingsReturn); if (online.active && (settingsReturn === 'select' || settingsReturn === 'map')) onlineRefresh(); break;
    case 'opt': { // Settings screen on/off rows: arg "key:1|0" (no-op when already in that state)
      const [k, v] = (arg ?? '').split(':'); const on = v === '1';
      if (k === 'sound' && muted === on) setMuted(!on);
      if (k === 'music' && musicOn !== on) setMusicOn(on);
      if (k === 'sfx' && sfxOn !== on) setSfxOn(on);
      if (k === 'intros' && introsOn !== on) { introsOn = on; try { localStorage.setItem('bl.intros', on ? '1' : '0'); } catch { /* */ } }
      if (k === 'voices' && voicesOn !== on) { voicesOn = on; try { localStorage.setItem('bl.voices', on ? '1' : '0'); } catch { /* */ } }
      if (k === 'showfps' && showFps !== on) setShowFps(on);
      if (k === 'vibe' && vibrationEnabled() !== on) setVibration(on);
      rerender(); break;
    }
    case 'fsheet': {
      openFighter = openFighter === arg ? '' : (arg ?? '');
      rerender();
      if (openFighter) requestAnimationFrame(() => document.querySelector('.fdetail')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
      break;
    }
    case 'moves': movesReturn = screen === 'pause' || screen === 'select' || screen === 'map' ? screen : 'title'; howTab = 'controls'; showScreen('moves'); break;
    case 'back': showScreen(movesReturn); if (online.active && (movesReturn === 'select' || movesReturn === 'map')) onlineRefresh(); break;
    case 'mute': setMuted(!muted); rerender(); break;
    case 'layout': setPadLayout(arg as 'xbox' | 'gamecube'); refreshLayoutLabels(); rerender(); break;
    case 'layoutcycle': setPadLayout(padLayout === 'xbox' ? 'gamecube' : 'xbox'); refreshLayoutLabels(); rerender(); break;
    case 'padsetup': padsetupReturn = screen === 'settings' ? 'settings' : 'moves'; startPadSetup(); break;
    case 'padsetup-skip': setupStep++; setupArmed = false; if (setupStep >= PAD_STEPS.length) finishPadSetup(); else rerender(); break;
    case 'padsetup-reset': { const g = firstPad(); if (g) saveBinding(g.id, null); toast('Controller reset to the default layout'); showScreen(padsetupReturn); break; }
    case 'padsetup-cancel': showScreen(padsetupReturn); break;
    case 'zoom': setZoom(camZoom + 0.1 * Number(arg)); rerender(); break;
    case 'curs': setCursorSpeed(cursorSpeed + 0.1 * Number(arg)); rerender(); break;
    case 'profile': if (screen !== 'profile') profileReturn = screen; showScreen('profile'); setTimeout(() => { const el = document.getElementById('nameIn') as HTMLInputElement | null; if (el && !padCursorActive()) { el.focus(); el.select(); } }, 50); break;
    case 'friends': if (screen !== 'friends' && screen !== 'profile') friendsReturn = screen; showScreen('friends'); break;
    case 'fr-back': showScreen(friendsReturn); break;
    case 'fr-add': {
      const el = document.getElementById('frCode') as HTMLInputElement | null;
      const err = friends.add(el?.value ?? '');
      if (err) toast(err); else { toast('Friend added'); rerender(); }
      break;
    }
    case 'fr-remove': { const f = friends.list.find((x) => x.id === arg); friends.remove(arg!); toast(`${f?.name || 'Friend'} removed`); rerender(); break; }
    case 'fr-copy': try { void navigator.clipboard.writeText(arg!); toast('Link copied'); } catch { toast(arg!); } break;
    case 'fr-invite': {
      const f = friends.list.find((x) => x.id === arg);
      if (!f) break;
      if (online.active && online.connected) { toast("You're already in a room with someone"); break; }
      if (!online.active) online.host();
      friends.invite(f.id, online.code);
      toast(`Invite sent to ${f.name || fmtCode(f.id)}`);
      break;
    }
    case 'profile-back': showScreen(profileReturn); break;
    case 'name-save': {
      const el = document.getElementById('nameIn') as HTMLInputElement | null;
      const typed = (el?.value ?? '').trim();
      const n = setPlayerName(typed);
      if (typed && !n) { toast('That name isn’t allowed. Please pick another.'); break; }
      online.session?.setName(n);
      friends.setName(n);
      (document.activeElement as HTMLElement | null)?.blur?.();
      toast(n ? `Name saved: ${n}` : 'Name cleared');
      showScreen(profileReturn);
      break;
    }
    case 'curscycle': setCursorSpeed(cursorSpeed >= 1.55 ? 0.4 : cursorSpeed + 0.1); rerender(); break;
    case 'a11y-shake': a11y.setShake(arg === '1'); rerender(); break;
    case 'a11y-cvd': a11y.setCvd(arg === '1'); setPlayerColors(); rerender(); break;
    case 'rebind': { const [L, slot] = (arg ?? '').split(':'); rebinding = rebinding && rebinding.L === Number(L) && rebinding.slot === slot ? null : { L: Number(L) === 1 ? 1 : 0, slot: slot as KbSlot }; rerender(); break; }
    case 'rebind-reset': resetKbKeys(); rebinding = null; toast('Keys reset'); rerender(); break;
    case 'gfx': setGfxMode(arg === 'quality' || arg === 'perf' ? arg : 'auto'); rerender(); break;
    case 'gfxcycle': setGfxMode(gfxMode === 'auto' ? 'quality' : gfxMode === 'quality' ? 'perf' : 'auto'); toast(`Graphics: ${gfxLabel()}`); rerender(); break;
    case 'zoomcycle': setZoom(camZoom >= ZOOM_MAX - 0.01 ? ZOOM_MIN : camZoom + 0.1); rerender(); break;
    case 'intros': introsOn = !introsOn; try { localStorage.setItem('bl.intros', introsOn ? '1' : '0'); } catch { /* */ } rerender(); break;
    case 'vibe': setVibration(!vibrationEnabled()); rerender(); break;
    case 'voices': voicesOn = !voicesOn; try { localStorage.setItem('bl.voices', voicesOn ? '1' : '0'); } catch { /* */ } rerender(); break;
  }
}

// Menu navigation from keyboard / pads.
const menuTrack = [new EdgeTracker(), new EdgeTracker()];
let navCooldown = 0; // ms
// ------------------------------------------------------------ controller setup (press each button)
const PAD_STEPS: [keyof PadBinding, string][] = [['attack', 'Attack'], ['jump', 'Jump'], ['grab', 'Grab / throw'], ['guard', 'Guard'], ['mobility', 'Mobility'], ['power', 'Power (and Rage)'], ['pause', 'Pause']];
let setupStep = 0, setupArmed = false, setupRest: number[] = [];
let setupBind: PadBinding = {};
function firstPad(): Gamepad | null {
  const pads = navigator.getGamepads ? Array.from(navigator.getGamepads()) : [];
  let gp: Gamepad | null = null;
  for (const g of pads) if (g && g.connected && (!gp || g.timestamp > gp.timestamp)) gp = g;
  return gp;
}
function startPadSetup() { setupStep = 0; setupArmed = false; setupBind = {}; setupRest = []; showScreen('padsetup'); }
function finishPadSetup() {
  const g = firstPad();
  if (g) {
    // Unset actions keep the default for this pad.
    const base = bindingFor(g);
    const merged: PadBinding = {};
    for (const [a] of PAD_STEPS) merged[a] = setupBind[a]?.length ? setupBind[a] : base[a];
    saveBinding(g.id, merged);
    toast('Controller saved');
  }
  showScreen(padsetupReturn);
}
function pollPadSetup() {
  const g = firstPad();
  if (!g) return;
  if (!setupRest.length) setupRest = g.axes.map((v) => (Math.abs(v) > 0.5 ? Math.sign(v) : 0));
  const pressed = g.buttons.findIndex((b) => b && (b.pressed || b.value > 0.5));
  let axis = -1, dir: 1 | -1 = 1;
  g.axes.forEach((v, i) => { if (i < 2 || axis >= 0) return; const d = v - (setupRest[i] ?? 0); if (Math.abs(d) > 0.6) { axis = i; dir = d > 0 ? 1 : -1; } });
  const idle = pressed < 0 && axis < 0;
  if (!setupArmed) { if (idle) setupArmed = true; return; } // wait for everything to be released between steps
  if (idle) return;
  const src: PadSrc = pressed >= 0 ? { b: pressed } : { a: axis, dir };
  setupBind[PAD_STEPS[setupStep][0]] = [src];
  setupStep++;
  setupArmed = false;
  sfx.menu();
  if (setupStep >= PAD_STEPS.length) finishPadSetup(); else rerender();
}
/** Button names in the HUD and touch controls follow the active layout. */
function refreshLayoutLabels() {
  hud.refreshLabels();
  refreshTouchLabels(touchRoot);
}

// ------------------------------------------------------------ Press Start
/** Leaves the Press Start screen: unlocks audio, starts the menu music, opens the title menu. */
function startPressed() {
  if (screen !== 'start' || !assetsReady) return;
  navCooldown = 300; // the press that left Press Start must not also pick the first title item
  initAudio();
  startMusic('menu');
  sfx.lockIn?.();
  showScreen('title');
  friends.record = recordLine();
  if (!presenceOff) friends.start(playerName);
  if (pendingFriend) { const err = friends.add(pendingFriend); toast(err || 'Friend added'); pendingFriend = ''; }
  if (pendingRoom) { const r = pendingRoom; pendingRoom = ''; if (isPartyCode(r)) party.join(r, pendingWatch); else online.join(r); }
}
let startPadPrev = true; // ignore a button already held when the screen appears
function pollStartPads() {
  const pads = navigator.getGamepads ? Array.from(navigator.getGamepads()) : [];
  const any = pads.some((g) => g && g.connected && g.buttons.some((b) => b && (b.pressed || b.value > 0.5)));
  if (any && !startPadPrev) startPressed();
  startPadPrev = any;
}
document.addEventListener('keydown', (e) => { if (screen === 'start' && !e.repeat && !['F3', 'F5', 'F12'].includes(e.code)) { e.preventDefault(); startPressed(); } });

function menuBack() {
  if (screen === 'board') { act('rk-board-back'); return; }
  if (screen === 'party') { act('party-leave'); return; }
  if (screen === 'select' && online.active) {
    const s = online.session;
    if (s?.me.locked) s.setPick(s.me.pick, false); else onlineLeaveAsk();
    return;
  }
  if (screen === 'select') {
    // Back steps out of the last lock-in first, then leaves the screen.
    if (tagPicking()) {
      const i = [locked[0], partnerLocked[0], locked[1], partnerLocked[1]].lastIndexOf(true);
      if (i < 0) act('title'); else { act('slot', `${i >> 1}${i & 1}`); }
      return;
    }
    if (locked[1]) { locked[1] = false; selectSide = 1; rerender(); }
    else if (locked[0]) { locked[0] = false; selectSide = 0; rerender(); }
    else if (selectSide === 1) { selectSide = 0; rerender(); }
    else act('title');
  }
  else if (screen === 'map') act('mapback');
  else if (screen === 'moves') act('back');
  else if (screen === 'settings') act('settings-back');
  else if (screen === 'credits') act('credits-back');
  else if (screen === 'profile') act('profile-back');
  else if (screen === 'friends') act('fr-back');
  else if (screen === 'rewards') act('rw-back');
  else if (screen === 'arcade') act('arc-back');
  else if (screen === 'vscard') act('arc-quit');
  else if (screen === 'pause') act('resume');
}
/** Arena screen: a pad's shoulder buttons (LB / RB) step through the arenas. */
let bumperPrev = [true, true];
function pollMapBumpers() {
  const g = firstPad();
  const now = [4, 5].map((i) => !!g?.buttons[i] && (g.buttons[i].pressed || g.buttons[i].value > 0.5));
  if (screen === 'map') { if (now[0] && !bumperPrev[0]) act('arenaStep', '-1'); if (now[1] && !bumperPrev[1]) act('arenaStep', '1'); }
  bumperPrev = now;
}
function menuInput(dtMs: number) {
  if (screen === 'start' || screen === 'title' || screen === 'select' || screen === 'map') padSeatsCompact();
  // Controllers drive an on-screen arrow cursor; the keyboard keeps step-by-step focus navigation.
  if (screen === 'start') { hidePadCursor(); pollStartPads(); endInputRead(); return; }
  startPadPrev = true;
  if (screen === 'padsetup') { hidePadCursor(); pollPadSetup(); }
  // The pad cursor is only for screens with things laid out in 2D (fighter select, arena select, settings, online);
  // list menus (title, pause, results) use highlighted items stepped with the stick / D-pad.
  // The pad cursor on screens with many buttons (pause: the training/trials/tutorial options; trials list).
  const cursorScreen = screen === 'board' || screen === 'party' || screen === 'select' || screen === 'map' || screen === 'moves' || screen === 'settings' || screen === 'credits' || screen === 'online' || screen === 'profile' || screen === 'friends' || screen === 'rewards' || screen === 'arcade' || (screen === 'pause' && trainer.active) || screen === 'trials' || screen === 'training';
  let padUsed = false;
  if (cursorScreen) padUsed = updatePadCursor(menu, screen, dtMs, () => { if (navCooldown <= 0) { navCooldown = 180; sfx.menu(); menuBack(); } });
  else if (screen !== 'padsetup') {
    const nav = padListNav(dtMs);
    padUsed = nav.used;
    if (nav.dx || nav.dy) { moveFocus(nav.dx, nav.dy); sfx.menu(); }
    // padListNav isn't polled on Press Start, so its previous-confirm state is stale there: the A that left Press
    // Start (still held on the first title frame) reads as a fresh press. startPressed's navCooldown covers it.
    if (nav.confirm && navCooldown <= 0) { const el = focusables()[focusIdx]; if (el) { initAudio(); el.click(); } }
    if (nav.back && navCooldown <= 0) { navCooldown = 180; menuBack(); }
  }
  if (padUsed) initAudio();
  pollMapBumpers();
  const binds: DeviceBinding[] = [{ keyboard: [0, 1], gamepad: null, touch: false }];
  for (let i = 0; i < binds.length; i++) {
    const raw = readDevices(binds[i]);
    if (keyDown('Enter') || keyDown('Space')) raw.down.attack = true;
    if (keyDown('Escape')) raw.down.jump = true;
    menuTrack[i].update(raw);
    const fr = menuTrack[i].frame;
    if (navCooldown > 0) continue;
    if (screen === 'map' && Math.abs(fr.mx) > 0.5) { act('arenaStep', fr.mx > 0 ? '1' : '-1'); navCooldown = 200; continue; }
    const kx = fr.mx > 0.5 ? 1 : fr.mx < -0.5 ? -1 : 0, ky = fr.my > 0.5 ? -1 : fr.my < -0.5 ? 1 : 0;
    if (kx || ky) { moveFocus(kx, ky); navCooldown = 150; sfx.menu(); }
    if (fr.b.attack.pressed) { const el = focusables()[focusIdx]; if (el) { initAudio(); el.click(); } navCooldown = 180; }
    if (fr.b.jump.pressed) { navCooldown = 180; menuBack(); }
  }
  if (navCooldown > 0) navCooldown -= dtMs;
  endInputRead();
}

window.addEventListener('gamepadconnected', () => { toast(connectedPads().length > 1 ? `${connectedPads().length} controllers connected` : 'Controller connected'); vsAutoSwitch(); if (screen === 'title' || screen === 'start' || screen === 'select' || screen === 'map') rerender(); });
window.addEventListener('gamepaddisconnected', () => {
  toast('Controller disconnected');
  if (vsAutoSwitch() && (screen === 'select' || screen === 'map')) rerender();
  // A human player's pad dropped mid-bout: pause so nobody loses to a dead controller.
  if (match && !paused && !match.ended && (padSlot(0) < 0 || (padSlot(1) < 0 && setup.mode === 'versus'))) { paused = true; showScreen('pause'); }
});
let toastT = 0;
function toast(msg: string) {
  const t = document.getElementById('toast')!;
  t.textContent = msg;
  t.style.opacity = '1';
  clearTimeout(toastT);
  toastT = window.setTimeout(() => (t.style.opacity = '0'), 2200);
}

// iOS only lets a finished touch (touchend / click) start sound, and stops it on calls, Siri and app switches.
for (const ev of ['pointerdown', 'pointerup', 'touchend', 'click']) document.addEventListener(ev, () => initAudio(), { capture: true, passive: true });
// The system took the graphics context away (memory, long time in the background): three.js rebuilds it when it comes
// back; if it doesn't, start over rather than leave a black screen.
renderer.domElement.addEventListener('webglcontextlost', () => {
  try { if (PHONE) localStorage.setItem('bl.light2', String(Date.now())); } catch { /* */ }
  const t = setTimeout(() => location.reload(), 5000);
  renderer.domElement.addEventListener('webglcontextrestored', () => clearTimeout(t), { once: true });
});
document.addEventListener('keydown', (e) => {
  initAudio();
  if (e.code === 'F3') { perfEl.style.display = perfEl.style.display === 'none' ? '' : 'none'; e.preventDefault(); }
});

// ============================================================ simulation tick
const DT = 1 / 60;
function simTick() {
  if (!match) return;
  // Replay: this tick's recorded inputs (after restoring the keyframe, if one is due).
  if (replay) {
    const rs = replay.next(match);
    if (!rs) { replay.paused = true; return; }
    for (let i = 0; i < match.fighters.length; i++) forced[i] = rs[i] ?? emptyRaw();
  }
  const fed: RawState[] = [];
  const b = bindings();
  for (let i = 0; i < match.fighters.length; i++) {
    const f = match.fighters[i];
    const seat = match.tag ? match.teams[i] : i; // 2v2 Tag: each side's controls drive its fighter on the floor
    let raw: RawState;
    if (match.tag && match.benched(f)) raw = emptyRaw();
    else if (forced[i]) raw = forced[i]!;
    else if (cpus[i]) raw = cpus[i]!.read();
    else if (!b[seat]) raw = emptyRaw();
    else if (i === 1 && trainer.active) raw = trainer.dummyRaw();
    else raw = readDevices(b[seat]);
    if (match.inputLocked && f.state !== 'finisher') { const r = emptyRaw(); r.pause = raw.pause; raw = r; }
    trackers[i].update(raw);
    fed[i] = raw;
    f.input = trackers[i].frame;
    // The press that opens pause must not also reach the pause menu as "Back" in the same frame (it closed again
    // at once: every other Esc / Start seemed to do nothing). Consume it and give the menu a short cooldown.
    if (trackers[i].frame.pause && !cpus[i] && !match.ended) { paused = true; showScreen('pause'); endInputRead(); navCooldown = 250; return; }
  }
  endInputRead();
  // Online the stick arrives already in a fixed world frame (identical on both machines).
  // (A replay restores the basis its inputs were made in.)
  if (!replay) match.camBasis = setup.mode === 'online' || partyCfg ? { ...CANON } : { fwd: vcam.fwd, right: vcam.right };
  // Record the last fight (not while watching one, and not the training/tutorial/trials rooms).
  if (!replay) {
    if (match.tick === 0 && !practiceMode()) recorder.begin(match, { fighters: match.fighters.map((f) => f.def.id), alts: [...setup.alts, '', ''].slice(0, match.fighters.length).map((a, i) => (i < 2 && !partyCfg ? a : partyCfg?.alts[i] ?? '')), special: match.fighters.map((f) => (f.def.name === 'BASALT PRIME' ? 'boss' : '')), mods: { ...match.mods }, title: replayTitle() });
    recorder.tick(match, fed);
  }
  if (replay) { simRng.state = replay.rngNow; match.update(DT); fx.update(DT); for (let i = 0; i < forced.length; i++) forced[i] = null; if (match.resultReady && screen === 'none') showScreen('result'); return; }
  trainer.beforeSim();
  beforeTick(match);
  survivalBeforeTick(match);
  if (!replay) recorder.rng(simRng.state);
  match.update(DT);
  // Stats, challenges and Arcade (progress.ts / arcade.ts): read-only on the match except Arcade's CPU tweaks.
  const endRes = afterTick(match, { human: setup.mode === 'cpu' && !cpus[0] ? 0 : setup.mode === 'online' ? online.side : null, online: setup.mode === 'online' });
  if (endRes) friends.record = recordLine();
  survivalAfterTick(match, endRes);
  fx.update(DT);
  trainer.afterTick(); // training room: dummy refills, damage readout, lesson checks (no-op otherwise)
  if (!match) return;
  // Music intensity follows the fight: Rage, Danger and low health raise the extra layer.
  setIntensity(match.ended ? 0 : Math.max(...match.fighters.map((f) => (f.raging ? 1 : f.danger ? 0.8 : f.health < 40 ? 0.45 : 0))));
  if (match.resultReady && screen === 'none' && !victory) {
    if (matchCine && !victoryDone && match.ended) victory = new VictoryCine(match, vcam, introEl, voicesOn, match.ended.winner);
    else { showScreen('result'); startMusic('menu'); }
  }
}

// ============================================================ accessibility + keyboard remapping (How to play → Controls)
/** Key-hint line for keyboard layout 0 (P1) or 1 (P2), from the current bindings. */
function keysLine(L: number) {
  const n = (x: KbSlot) => `<b>${keyName(kbKey(L, x))}</b>`;
  return `Move ${n('up')}${n('left')}${n('down')}${n('right')} · Attack ${n('attack')} · Jump ${n('jump')} · Grab ${n('grab')} · Guard ${n('guard')} · Mobility ${n('mobility')} · Power ${n('power')} · Pause ${n('pause')}`;
}
const SLOT_LABEL: Record<KbSlot, string> = { up: 'Up', down: 'Down', left: 'Left', right: 'Right', attack: 'Attack', jump: 'Jump', grab: 'Grab', guard: 'Guard', mobility: 'Mobility', power: 'Power', pause: 'Pause' };
/** Rebinding in progress: next key press goes to this slot. */
let rebinding: { L: number; slot: KbSlot } | null = null;
function keysPanel() {
  const cell = (L: number, slot: KbSlot) => {
    const on = rebinding && rebinding.L === L && rebinding.slot === slot;
    return `<button class="pill kbind ${on ? 'on' : ''}" data-nav data-act="rebind" data-arg="${L}:${slot}">${on ? 'Press a key…' : keyName(kbKey(L, slot))}</button>`;
  };
  return `<div class="kbpanel"><div class="kbhead"><span class="opt-label">Keyboard keys</span><span class="note">${rebinding ? 'Press the new key (Esc cancels). A key already in use swaps over.' : 'Tap a key to change it.'}</span>${kbCustomised() ? '<button class="pill" data-nav data-act="rebind-reset">Reset keys</button>' : ''}</div>
      <table class="kbtab"><thead><tr><th></th><th>Player 1</th><th>Player 2</th></tr></thead><tbody>${KB_SLOTS.map((sl) => `<tr><td>${SLOT_LABEL[sl]}</td><td>${cell(0, sl)}</td><td>${cell(1, sl)}</td></tr>`).join('')}</tbody></table></div>`;
}
// Capture the next key while rebinding, before the game or the menus see it.
window.addEventListener('keydown', (e) => {
  if (!rebinding) return;
  e.preventDefault(); e.stopPropagation();
  if (e.repeat) return;
  const r = rebinding;
  rebinding = null;
  if (e.code === 'Escape' && r.slot !== 'pause') { rerender(); return; }
  setKbKey(r.L, r.slot, e.code);
  sfx.select();
  rerender();
}, true);
/**
 * How to play → Fighters: a compact card per fighter (face, name, title, recovery + lift tags). Tapping one opens its
 * details (blurb, stat bars, move list with descriptions and energy costs, trait, finisher, weakness) in a full-width
 * panel under that card's row; only one is open at a time, so the page stays short as the roster grows.
 */
function fighterCards() {
  const REC: Record<string, string> = { ground: 'Ground recovery', swing: 'Swing line', flight: 'Flight', teleport: 'Teleport' };
  const LIFT = ['Light lifter', 'Medium lifter', 'Lifts cars'];
  const range = (f: (c: (typeof ROSTER)[number]) => number) => { const v = ROSTER.map(f); return [Math.min(...v), Math.max(...v)] as const; };
  const [s0, s1] = range((c) => c.speed), [w0, w1] = range((c) => c.weight), [d0, d1] = range((c) => c.durability);
  const bar = (label: string, v: number, lo: number, hi: number) => `<div class="fstat"><span>${label}</span><i><b style="width:${Math.round(20 + 80 * ((v - lo) / Math.max(1e-6, hi - lo)))}%"></b></i></div>`;
  const detail = (c: (typeof ROSTER)[number]) => `
        <div class="fdetail" style="--c:${c.color}">
          <div class="fd-head">${por(c, 'mini')}<div><b>${c.name}</b><span>${c.title}</span><p>${c.blurb}</p></div>
            <div class="fstats">${bar('Speed', c.speed, s0, s1)}${bar('Weight', c.weight, w0, w1)}${bar('Toughness', c.durability, d0, d1)}</div>
            <button class="pill fd-close" data-nav data-act="fsheet" data-arg="${c.id}" aria-label="Close">✕</button></div>
          <table class="mlist">${c.sheet.moves.map(([kk, v]) => { const d = MOVE_DESC[c.id]?.[kk], cost = moveCost(c, kk); return `<tr><td>${layoutText(kk)}</td><td><b class="mname">${layoutText(v)}</b>${cost ? ` <span class="mcost">${cost}</span>` : ''}${d ? `<small class="mdesc">${layoutText(d)}</small>` : ''}</td></tr>`; }).join('')}${TRAITS[c.id] ? `<tr><td>Trait</td><td><b>${TRAITS[c.id].name}:</b> ${TRAITS[c.id].desc}</td></tr>` : ''}<tr><td>Finisher</td><td>${c.sheet.finisher}</td></tr>${ALT_FINISHER[c.id] ? `<tr><td>Finisher 2</td><td><b>${ALT_FINISHER[c.id].name}</b> — ${ALT_FINISHER[c.id].desc} <small class="mdesc">Press D-pad down (keyboard: down, touch: ▼) right after your finisher starts.</small></td></tr>` : ''}<tr><td>Weakness</td><td>${c.sheet.weakness}</td></tr></table>
        </div>`;
  return `<p class="note fc-hint">Tap a fighter for their moves, trait and weakness.</p><div class="fgrid">${ROSTER.map((c) => {
    const open = openFighter === c.id;
    const face = faceOf(c) ? `<img class="mini" src="${faceOf(c)}" alt="">` : por(c, 'mini');
    return `
        <button class="fpick${open ? ' open' : ''}" style="--c:${c.color}" data-nav data-act="fsheet" data-arg="${c.id}" aria-expanded="${open}">${face}<span class="fp-txt"><b>${c.name}</b><small>${c.title}</small><em>${REC[c.recovery] ?? c.recovery} · ${LIFT[c.lift] ?? ''}</em></span><i class="fp-arrow">${open ? '▾' : '▸'}</i></button>${open ? detail(c) : ''}`;
  }).join('')}</div>`;
}

/** Settings: every option in one place (title bar ⚙ and the pause menu). Grouped; saved per device as before. */
function renderSettings() {
  const onOff = (key: string, on: boolean) => `<div class="seg">${[true, false].map((v) => `<button class="segbtn ${on === v ? 'on' : ''}" data-nav data-act="opt" data-arg="${key}:${v ? 1 : 0}">${v ? 'On' : 'Off'}</button>`).join('')}</div>`;
  const row = (label: string, ctl: string, note = '') => `<div class="set-row"><span class="set-label">${label}${note ? `<small>${note}</small>` : ''}</span><span class="set-ctl">${ctl}</span></div>`;
  const seg = (act: string, cur: string, opts: [string, string][]) => `<div class="seg">${opts.map(([v, l]) => `<button class="segbtn ${cur === v ? 'on' : ''}" data-nav data-act="${act}" data-arg="${v}">${l}</button>`).join('')}</div>`;
  const stepper = (act: string, label: string, val: number, min: number, max: number, lo: string, hi: string) => `<div class="set-step"><button class="pill zbtn" data-nav data-act="${act}" data-arg="-1" aria-label="${lo}"${val <= min + 1e-6 ? ' disabled' : ''}>−</button><span class="zbar" aria-hidden="true"><i style="width:${(((val - min) / (max - min)) * 100).toFixed(0)}%"></i></span><button class="pill zbtn" data-nav data-act="${act}" data-arg="1" aria-label="${hi}"${val >= max - 1e-6 ? ' disabled' : ''}>+</button><b class="zval">${label}</b></div>`;
  const pads = firstPad();
  return `
    <div class="screen settings-screen">
      <div class="topbar"><button class="pill" data-nav data-act="settings-back">← Back</button><h2>Settings</h2><span></span></div>
      <div class="set-grid">
        <section class="set-sec"><h3>Player</h3>
          ${row('Name', `<button class="pill" data-nav data-act="profile">👤 ${playerName || 'Set your name'}</button>`, 'Shown on the HUD, results and to online opponents')}
        </section>
        <section class="set-sec"><h3>Sound</h3>
          ${row('Sound', onOff('sound', !muted), 'All sound')}
          ${row('Music', onOff('music', musicOn))}
          ${row('Sound effects', onOff('sfx', sfxOn), 'Hits, moves, explosions and menus')}
          ${row('Fight intros', onOff('intros', introsOn), 'Cinematic intro and victory scenes')}
          ${row('Intro voices', onOff('voices', voicesOn))}
        </section>
        <section class="set-sec"><h3>Display</h3>
          ${row('Camera distance', stepper('zoom', `${Math.round(camZoom * 100)}%`, camZoom, ZOOM_MIN, ZOOM_MAX, 'Closer', 'Wider'), 'Closer makes fighters bigger')}
          ${row('Graphics', seg('gfx', gfxMode, [['auto', 'Auto'], ['quality', 'Quality'], ['perf', 'Performance']]), gfxMode === 'auto' ? `Adjusts itself during fights${gfxLevel ? ' · now ' + (gfxLevel >= 4 ? 'light' : 'medium') : ''}` : gfxMode === 'perf' ? 'Lighter effects, no shadows: smoother on older phones' : 'Full effects at all times')}
          ${row('Show FPS', onOff('showfps', showFps))}
          ${CRASHED ? row('Last time', `<span class="note">The game closed unexpectedly (${CRASHED})</span>`, 'Light graphics are on for a week') : ''}
        </section>
        <section class="set-sec"><h3>Controller</h3>
          ${row('Button layout', seg('layout', padLayout, [['xbox', 'Xbox'], ['gamecube', 'GameCube']]))}
          ${row('Vibration', onOff('vibe', vibrationEnabled()))}
          ${row('Menu cursor speed', stepper('curs', `${Math.round(cursorSpeed * 100)}%`, cursorSpeed, 0.3, 1.6, 'Slower', 'Faster'))}
          ${row('Controller buttons', `<button class="pill" data-nav data-act="padsetup">🎮 Set up controller</button>`, pads ? 'If a button doesn\'t respond, record each one' : 'Connect a controller first')}
        </section>
        <section class="set-sec"><h3>Accessibility</h3>
          ${row('Screen shake', seg('a11y-shake', a11y.shake ? '1' : '0', [['1', 'On'], ['0', 'Off']]))}
          ${row('Colour-blind HUD', seg('a11y-cvd', a11y.cvd ? '1' : '0', [['1', 'On'], ['0', 'Off']]), 'Blue / orange players, striped health bar')}
        </section>
        <section class="set-sec"><h3>Online</h3>
          ${row('Network log', `<button class="pill" data-nav data-act="netlog-copy">📋 Copy network log</button>`, `After an online match that lagged or froze, copy this and send it over (${netLogSaved().length} lines kept)`)}
        </section>
        <section class="set-sec set-keys"><h3>Keyboard</h3>${keysPanel()}</section>
        <section class="set-sec"><h3>About</h3>
          ${row('Credits', `<button class="pill" data-nav data-act="credits">Credits &amp; licences</button>`, 'Third-party models, fonts, voices and tools used in the game')}
          ${row('Hidden players', hiddenCount() ? `<button class="pill" data-nav data-act="nm-unhide">Show all again (${hiddenCount()})</button>` : '<span class="note">None</span>', 'Names you hid (from a result screen or the leaderboard) show as "Opponent" or "Player"')}
          ${row('Contact', `<button class="pill" data-nav data-act="nm-mail">Email the developer</button>`, 'Questions, problems or reports: breaklinedev@gmail.com')}
        </section>
        <p class="set-ver">BREAKLINE · version ${__APP_VERSION__} · build ${__APP_BUILD__}</p>
      </div>
    </div>`;
}
function setPlayerColors() {
  markers.forEach((mk, i) => (mk.material as THREE.MeshBasicMaterial).color.setHex(a11y.playerColor(i)));
  match?.fighters.forEach((f, i) => (f.shadowBlob.material as THREE.MeshBasicMaterial).color.setHex(a11y.playerColor(i)));
}

// ============================================================ performance monitor
const frameTimes: number[] = [];
function perfStats() {
  const s = [...frameTimes].sort((a, b) => a - b);
  const q = (p: number) => s[Math.min(s.length - 1, Math.floor(s.length * p))] ?? 0;
  return { p50: q(0.5), p95: q(0.95), p99: q(0.99), worst: s[s.length - 1] ?? 0, n: s.length };
}
// Graphics quality levels (one knob, both directions): 0 full · 1 no bloom · 2 no motion blur · 3 half particles ·
// 4 no shadows · 5+ render scale −0.25 per step down to native CSS pixels. 'auto' adapts during fights and remembers
// the level per device (bl.gfxLevel); 'quality' pins 0, 'perf' pins 4. Phones (pixels cost most there) go: 1 render
// scale −0.25 · 2 no motion blur · 3 half particles, scale −0.5 · 4 no bloom · 5 no shadows. Simulation and collision are never touched.
type GfxMode = 'auto' | 'quality' | 'perf';
let gfxMode: GfxMode = 'auto';
let gfxLevel = 0;
const noBloomParam = new URLSearchParams(location.search).has('nobloom');
const baseRatio = pixelRatio;
const GFX_MAX = PHONE ? 5 : 4 + Math.max(0, Math.round((baseRatio - minPixelRatio) / 0.25));
const SHADOW_LEVEL = PHONE ? 5 : 4;
const LEVEL_KEY = PHONE ? 'bl.gfxPhone' : 'bl.gfxLevel';
/** Live fight frames only, cleared on every level change: interval between frames (ms) and the frame's own work (ms). */
const fightFrames: number[] = [], fightWork: number[] = [];
let gfxChangedAt = 0;
try { const m = localStorage.getItem('bl.gfx'); if (m === 'quality' || m === 'perf') gfxMode = m; } catch { /* storage optional */ }
function savedAutoLevel() { try { const n = Number(localStorage.getItem(LEVEL_KEY)); return Number.isFinite(n) ? Math.max(0, Math.min(GFX_MAX, Math.round(n))) : 0; } catch { return 0; } }
/** `keepShadowsOff`: stepping up mid-fight restores everything else now; shadows wait for the next match start. */
function applyGfx(n: number, keepShadowsOff = false) {
  const lv = Math.max(0, Math.min(GFX_MAX, Math.round(n)));
  const shadowsWere = renderer.shadowMap.enabled;
  gfxLevel = lv;
  bloomOn = lv < (PHONE ? 4 : 1) && !noBloomParam;
  fx.blurAllowed = lv < 2;
  fx.quality = lv < 3 ? 1 : 0.5;
  renderer.shadowMap.enabled = lv < SHADOW_LEVEL && !(keepShadowsOff && !shadowsWere);
  // Shadows back on: every lit material needs its shader rebuilt (only done between fights, see adaptQuality).
  if (!shadowsWere && renderer.shadowMap.enabled) scene.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined; if (m) for (const x of Array.isArray(m) ? m : [m]) x.needsUpdate = true; });
  const r = Math.max(minPixelRatio, baseRatio - 0.25 * (PHONE ? (lv >= 3 ? 2 : lv >= 1 ? 1 : 0) : Math.max(0, lv - SHADOW_LEVEL)));
  if (Math.abs(r - pixelRatio) > 1e-3) { pixelRatio = r; renderer.setPixelRatio(pixelRatio); post.resize(); }
  fightFrames.length = 0; fightWork.length = 0;
  gfxChangedAt = performance.now();
  if (gfxMode === 'auto') try { localStorage.setItem(LEVEL_KEY, String(lv)); } catch { /* */ }
}
function setGfxMode(m: GfxMode) {
  gfxMode = m;
  try { localStorage.setItem('bl.gfx', m); } catch { /* */ }
  applyGfx(m === 'quality' ? 0 : m === 'perf' ? SHADOW_LEVEL : savedAutoLevel());
}
/** At match start (a hitch here is hidden by the loading/intro): auto mode resumes from the remembered level. */
function gfxForMatch() { if (gfxMode === 'auto') applyGfx(savedAutoLevel()); }
function gfxLabel() { return gfxMode === 'auto' ? `Auto${gfxLevel ? ' · ' + (gfxLevel >= SHADOW_LEVEL ? 'light' : 'medium') : ''}` : gfxMode === 'quality' ? 'Quality' : 'Performance'; }
applyGfx(gfxMode === 'quality' ? 0 : gfxMode === 'perf' ? SHADOW_LEVEL : savedAutoLevel());
function adaptQuality(now: number, rawMs: number, workMs: number) {
  if (gfxMode !== 'auto') return;
  const fighting = !!match && screen === 'none' && !match.ended && match.introT <= 0 && document.visibilityState === 'visible' && !intro && !victory;
  if (!fighting || rawMs > 250) return; // menus, cinematics, hidden tabs and one-off stalls don't count
  fightFrames.push(rawMs); fightWork.push(workMs);
  if (fightFrames.length > 360) { fightFrames.shift(); fightWork.shift(); }
  if (now - gfxChangedAt < 2000 || fightFrames.length < 120) return;
  const pct = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length * 0.95)]; };
  const p95 = pct(fightFrames), work95 = pct(fightWork);
  if (p95 > 19 && gfxLevel < GFX_MAX) applyGfx(gfxLevel + 1);
  // Headroom for ~6 s: one step back up. Shadows are never re-enabled mid-fight (every lit shader would rebuild: a
  // visible hitch); they come back at the next match start (gfxForMatch).
  // Frames wait for the display's refresh (16.7 ms at 60 Hz however fast the device is), so "fast" = keeping up
  // with the refresh AND each frame's own work (script + render submission) well under budget.
  else if (p95 < 18 && work95 < 7 && fightFrames.length >= 360 && gfxLevel > 0) applyGfx(gfxLevel - 1, true);
}

// ============================================================ main loop
let acc = 0;
let last = performance.now();
let time = 0;
// Power (phones ran hot): phones and tablets draw at most 60 fps (the sim is 60 Hz, so a 90/120 Hz screen only
// multiplied the GPU work), and menus are capped too (below). A skipped display refresh does nothing at all;
// the next drawn frame's dt covers the gap, so game speed is unchanged.
const PHONE_FPS_CAP = isTouch && matchMedia('(pointer: coarse)').matches ? 60 : 0;
const MENU_FPS_CAP = 60, MENU_IDLE_CAP = 30, MENU_IDLE_MS = 3000;
// Menus run at 60 while in use and drop to 30 after a few seconds without input (phones ran hot). Pause stays at 30.
let menuUsed = 0;
const useMenu = () => { menuUsed = performance.now(); };
for (const e of ['pointerdown', 'pointermove', 'touchmove', 'keydown', 'wheel', 'scroll']) window.addEventListener(e, useMenu, { passive: true, capture: true });
const menuCap = (now: number) => screen === 'pause' || now - menuUsed > MENU_IDLE_MS ? MENU_IDLE_CAP : MENU_FPS_CAP;
const pacer = new Pacer();
let lastCallback = performance.now(), callbackMs = 16.7, drawnFrames = 0;
function frame(now: number) {
  requestAnimationFrame(frame);
  // Display pacing for adaptive quality: the gap between refreshes, skipped or not (is the device keeping up?).
  callbackMs = now - lastCallback; lastCallback = now;
  const cap = screen !== 'none' && !online.active && !manualStep ? menuCap(now) : PHONE_FPS_CAP;
  if (!pacer.shouldDraw(now, cap)) return;
  drawnFrames++;
  const rawMs = now - last;
  const rawDt = Math.min(0.1, rawMs / 1000);
  if (online.active && now - last > 200) netlog(`long frame ${Math.round(now - last)} ms (screen ${screen}, phase ${online.phase})`);
  last = now;
  frameTimes.push(rawDt * 1000);
  if (frameTimes.length > 600) frameTimes.shift();
  time += rawDt;

  const loading = !!match && !sceneWarm;
  if (loading !== warmEl.classList.contains('on')) {
    warmEl.classList.toggle('on', loading);
    if (!loading && PHONE) { warmEl.dataset.id = ''; warmEl.querySelectorAll('img').forEach((im) => im.removeAttribute('src')); } // give the decoded stills back
  }
  friends.setStatus(match ? 'match' : online.active ? 'room' : 'menu');
  if (previewQueue.length && screen !== 'none' && !match) captureArenaPreview();
  if (match && !vcam.collider) {
    vcam.collider = arena.camColliderStep(warming || !sceneWarm ? 10 : 4);
    if (vcam.collider) console.info(`[cam] ${arena.layout} collision grid: ${vcam.collider.tris} tris → ${vcam.collider.solid} solid cells, ${Math.round(vcam.collider.ms)} ms spread over frames`);
  }
  if (screen !== 'none') menuInput(rawDt * 1000);
  else hidePadCursor();
  // Online the intro keeps running behind the pause menu (the opponent is waiting on it).
  if (intro && match && ((!paused && screen === 'none') || (online.active && screen === 'pause')) && !intro.update(rawDt)) { intro = null; if (online.active) online.introDone(); }
  if (online.active && intro === null && online.phase === 'intro') online.introDone();
  if (victory && match && screen === 'none' && !victory.update(rawDt)) { victory = null; victoryDone = true; }
  (window as any).__introT = intro ? intro.t : 99;
  (window as any).__victoryT = victory ? victory.t : -1;
  // "FIGHT!" stinger the moment the banner appears (READY → FIGHT at introT 45; works for new rounds too).
  if (match) { if (match.introT === 45 && lastIntroT !== 45) sfx.fightStart?.(); lastIntroT = match.introT; }
  // Resume countdown (see RESUME_MS).
  if (online.active) {
    const p = online.paused;
    if (onlinePausedPrev && !p && match && !match.ended && online.phase === 'fight') resumeCd = RESUME_MS;
    onlinePausedPrev = p;
  }
  if (resumeCd > 0 && (!match || match.ended)) resumeCd = 0;
  if (resumeCd > 0 && screen === 'none') {
    resumeCd = Math.max(0, resumeCd - rawMs);
    // Pause again during the countdown (the sim isn't reading inputs while it runs).
    if (!online.active) {
      const b = bindings();
      const pz = [0, 1].some((i) => b[i] && (i === 0 || setup.mode === 'versus') && readDevices(b[i]!).pause);
      if (pz && !resumePausePrev) { paused = true; resumeCd = 0; showScreen('pause'); endInputRead(); navCooldown = 250; }
      resumePausePrev = pz;
    }
  } else resumePausePrev = false;
  online.hold = resumeCd > 0;
  const rc = resumeCd > 0 && screen === 'none' ? String(Math.ceil(resumeCd / 1000)) : '';
  if (resumeEl.textContent !== rc) { resumeEl.textContent = rc; resumeEl.classList.toggle('on', !!rc); if (rc) { resumeEl.classList.remove('tick'); void resumeEl.offsetWidth; resumeEl.classList.add('tick'); sfx.select(); } }
  if (online.active) {
    // Online: the lockstep decides when ticks run (both players' inputs known); menus never pause the simulation.
    // This side's pause menu (or How to play opened from it) pauses the match for both players.
    online.setPaused(online.phase === 'fight' && !!match && !match.ended && (screen === 'pause' || (screen === 'moves' && movesReturn === 'pause') || ((screen === 'settings' || screen === 'credits') && settingsReturn === 'pause')));
    // Paused by the opponent: our own pause button still opens our menu.
    if (online.paused && screen === 'none' && match) { const r = readDevices(bindings()[0]); if (r.pause && !onlinePausePrev) { paused = true; showScreen('pause'); endInputRead(); navCooldown = 250; } onlinePausePrev = r.pause; }
    if (fx.hitstop > 0 && !online.paused) fx.hitstop = Math.max(0, fx.hitstop - rawDt);
    online.pump(rawDt * 1000);
  } else if (party.active) {
    // Party room: the group lockstep runs the match; menus (pause included) never stop it.
    if (fx.hitstop > 0) fx.hitstop = Math.max(0, fx.hitstop - rawDt);
    party.pump(rawDt * 1000);
  } else if (match && !paused && screen === 'none' && !manualStep && !warming && resumeCd <= 0) {
    if (fx.hitstop > 0) fx.hitstop -= rawDt; // brief impact emphasis: sim holds, rendering continues
    else {
      acc += replay?.paused ? 0 : rawDt * simSpeed * (replay ? replay.speed : 1) * (match.mods.fast ? 1.25 : 1) * feel.timeScale * finisherPace(); // finisher/K.O. slow-mo: fewer ticks per second, same ticks
      let n = 0;
      while (acc >= DT && n < 6) { simTick(); acc -= DT; n++; }
      if (n === 6) acc = 0;
    }
  } else if (match && screen !== 'none' && match.ended) {
    // Keep victory animations alive behind the results menu.
    acc += rawDt;
    while (acc >= DT) { match.update(DT); fx.update(DT); acc -= DT; }
  } else if (!match) {
    fx.update(rawDt);
  }

  if (!match) arena.setCutaway(null);
  replayPad(rawDt * 1000);
  updateSurvivalHud();
  if (replay && match && (match.tick % 6 === 0 || replay.paused)) updateReplayBar();
  trainer.frame(!!match && screen === 'none' && !intro && !victory); tutorial.frame(); trials.frame();
  updateControlOverlay();
  updateNetStat();
  feel.online = online.active || party.active;
  const feelDt = rawDt * feel.timeScale * finisherPace();
  feel.update(rawDt);
  if (match) {
    for (const f of match.fighters) f.animate(feelDt, time);
    vcam.touchSafe = isTouchActive(); // keep the fighters clear of the on-screen buttons
    finCine.update(match.fighters, vcam);
    ffaHud.update(match, partyCfg ? partySeatLabels() : ffaSeatsFor([0, 1, 2, 3].filter((i) => ffaHuman[i])));
    // Breakthrough cinematic (follow the crash, cut to the new zone, the attacker's line).
    if ((online.active || party.active) && !!match.breakthrough !== btLogged) {
      btLogged = !!match.breakthrough;
      const progs = renderer.info.programs?.length ?? 0;
      if (btLogged) { btProgs = progs; netlog(`breakthrough ${match.breakthrough!.from} → ${match.breakthrough!.to} at tick ${match.tick}`); }
      else netlog(`breakthrough over at tick ${match.tick}: ${progs - btProgs} new shader programs (${progs} total)`);
    }
    if (match.breakthrough && !breakCine) breakCine = new BreakCine(match, vcam, introEl, voicesOn, match.breakthrough.by, LAYOUTS.find((l) => l.id === match!.breakthrough!.to)?.name ?? '');
    if (breakCine && !breakCine.update(rawDt)) breakCine = null;
    if (match.introT > 0 && sceneWarm && !LIGHT) { const m = match; void warmZone(() => match === m); } // a later round, in the zone the last one broke into
    vcam.update(match.fighters, rawDt, a11y.shake ? fx.shake : 0); // Screen shake setting (accessibility)
    arena.setCutaway(vcam.cut);
    hud.update(match, time);
    hud.el.classList.toggle('menu-up', screen !== 'none');
    hud.el.classList.toggle('cine', !!intro || !!victory);
    document.body.classList.toggle('cine', !!intro || !!victory);
    // X-target markers for human players.
    match.fighters.forEach((f, i) => {
      const mk = markers[i];
      if (!mk) return; // free-for-all: seats 3-4 are CPUs (no marker)
      const human = !cpus[i];
      const t = human && !match!.ended ? match!.grabHint(f) : null;
      mk.visible = !!t;
      if (t) {
        const p = 'f' in t ? t.f.pos : t.p.pos;
        mk.position.set(p.x, p.y + 0.06, p.z);
        mk.rotation.z = time * 3;
        const sc = t.kind.startsWith('line') ? 1.4 : 1;
        mk.scale.setScalar(sc);
      }
    });
    arena.setFade(vcam.cam.position, match.fighters.map((f) => f.center));
  } else {
    // Attract mode: slow orbit over the roof.
    const a = time * 0.08;
    vcam.cam.position.set(Math.sin(a) * 30, 14, Math.cos(a) * 30);
    vcam.cam.lookAt(0, 1, 0);
  }
  keyLight.position.copy(vcam.cam.position).add(new THREE.Vector3(0, 6, 0));
  keyLight.target.position.copy(vcam.target);
  // Sun shadow frustum centred on the action, snapped to texels to stop shimmer.
  {
    const c = match && Number.isFinite(vcam.target.x + vcam.target.z) ? vcam.target : new THREE.Vector3(0, 0, 0); // NaN here poisons the shadow matrices
    const texel = (SHADOW_HALF * 2) / sun.shadow.mapSize.x;
    const tx = Math.round(c.x / texel) * texel, tz = Math.round(c.z / texel) * texel;
    sun.target.position.set(tx, 0, tz);
    sun.position.set(tx + sunDir.x * 60, sunDir.y * 60, tz + sunDir.z * 60);
  }
  const raging = !!match && !match.ended && match.fighters.some((f) => f.raging && f.alive) && !intro && !victory;
  // Rage grade eases in/out and beats slightly (shader uniform; a CSS blend over the canvas can't tint it properly).
  const rTarget = raging ? 0.9 + Math.sin(time * 9) * 0.1 : 0;
  grade.uniforms.rage.value += (rTarget - grade.uniforms.rage.value) * Math.min(1, rawDt * 6);
  // Post stack: grade always (cheap); bloom and motion blur only when affordable.
  post.bloomOn = bloomOn;
  post.blur = fx.blurAllowed ? Math.min(0.82, fx.blur) : 0;
  grade.uniforms.time.value = time;
  grade.uniforms.flash.value = Math.max(Math.min(0.85, fx.screenFlash), feel.flash);
  // A new zone (breakthrough): compile whatever it still needs in the background and hold the last drawn frame
  // meanwhile (see zoneHold); the simulation runs on, so an online opponent never waits on our shader compile.
  if (match && arena.layout !== zoneSeen) {
    zoneSeen = arena.layout;
    if (match.tick > 0 && !zoneHold && zoneReady !== readyKey(zoneSeen)) { // not prepared while loading
      const t0 = performance.now(), n0 = renderer.info.programs?.length ?? 0;
      zoneHold = true;
      const done = () => { zoneHold = false; const ms = Math.round(performance.now() - t0); if (online.active || party.active) netlog(`zone ${zoneSeen} shaders ready in ${ms} ms (${(renderer.info.programs?.length ?? 0) - n0} new)`); };
      compileScene(true).then(done, done);
      setTimeout(() => { if (zoneHold) done(); }, 2500); // never hold the picture for long
    }
  }
  if (sceneWarm && (assetsReady || !PHONE) && !previewBusy && !noRender && !zoneHold) { if (postOn) post.render(); else renderer.render(scene, vcam.cam); }
  adaptQuality(now, PHONE_FPS_CAP ? callbackMs : rawMs, performance.now() - now);
  if (showFps) { fpsN++; if (now - fpsAt > 500) { fpsEl.textContent = `${Math.round((fpsN * 1000) / (now - fpsAt))} FPS · level ${gfxLevel}`; fpsAt = now; fpsN = 0; } }
  if (perfEl.style.display !== 'none') {
    const s = perfStats();
    perfEl.textContent = `frame ms p50 ${s.p50.toFixed(1)} p95 ${s.p95.toFixed(1)} p99 ${s.p99.toFixed(1)} worst ${s.worst.toFixed(1)}\nbloom ${bloomOn} post ${postOn} blur ${post.blur > 0.05} fx ${fx.quality} dpr ${pixelRatio.toFixed(2)} shadows ${renderer.shadowMap.enabled} calls ${renderer.info.render.calls}`;
  }
}
applyPalette('rooftop');
menu.innerHTML = '<div class="screen start-screen loading"><div class="band"><i class="smoke s1"></i><i class="smoke s2"></i></div><div class="logo-wrap"><h1 class="chrome"><b class="ch-sh" aria-hidden="true">BREAKLINE</b><b class="ch-tx">BREAK<span>LINE</span></b></h1></div><div class="press">Loading fighters…</div></div>';
requestAnimationFrame(frame);

// ============================================================ automation / test hooks
(window as any).THREE = THREE;
const hooks = {
  get match() { return match; },
  /** Last frame's draw calls / triangles (perf checks). */
  renderInfo() { const ar = renderer.info.autoReset; renderer.info.autoReset = false; renderer.info.reset(); renderer.render(scene, vcam.cam); const r = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }; renderer.info.autoReset = ar; return r; },
  setup,
  arena,
  fx,
  feel,
  TUNING,
  forced,
  online,
  friends,
  cpus: () => cpus,
  qm: () => qm,
  a11y,
  kb: { kbKey, keyName },
  gfx: () => ({ mode: gfxMode, level: gfxLevel, max: GFX_MAX, bloom: bloomOn, blur: fx.blurAllowed, fxq: fx.quality, shadows: renderer.shadowMap.enabled, ratio: pixelRatio, frames: fightFrames.length, work95: fightWork.length ? +[...fightWork].sort((a, b) => a - b)[Math.floor(fightWork.length * 0.95)].toFixed(1) : 0 }),
  training: trainer,
  tutorial,
  trials,
  arcade,
  get progress() { return progress; },
  resetProgress,
  ladderFor,
  start(p1: string, p2: string, mode: Mode = 'cpu', diff: Difficulty = 'normal', arenaId: LayoutId = 'rooftop') { arcadeEnd(); setup.p1 = p1; setup.p2 = p2; setup.mode = mode; setup.diff = diff; setup.arena = layoutOr(arenaId); warmMatches = !!(window as any).__warm; startMatch(false); warmMatches = true; vcam.collider = arena.camCollider(); }, // tests: camera collision complete from the first tick (the game builds it over frames)
  setLives(n: number) { setup.lives = n; },
  startWithIntro(p1: string, p2: string) { arcadeEnd(); setup.p1 = p1; setup.p2 = p2; setup.mode = 'cpu'; warmMatches = false; startMatch(true); warmMatches = true; },
  rematch,
  act,
  get screen() { return screen; },
  get warming() { return warming; },
  shootArena,
  setManual(on: boolean) { manualStep = on; },
  /** Frames actually drawn and the active fps caps (power saving). */
  pacing: () => ({ drawn: drawnFrames, phoneCap: PHONE_FPS_CAP, menuCap: MENU_FPS_CAP, menuNow: menuCap(performance.now()) }),
  step(n = 1) { for (let i = 0; i < n; i++) { simTick(); } if (match) for (const f of match.fighters) f.animate(DT, time); },
  setSpeed(s: number) { simSpeed = s; },
  disableCPU() { cpus = [null, null]; },
  enableCPU(diff: Difficulty = 'normal') { if (match) cpus = [null, new CPU(match.fighters[1], match, diff)]; },
  getCPUs() { return cpus; },
  /** Tests: a CPU in every seat (free-for-all bouts). */
  ffaSeats: (pads: number[]) => ffaSeatsFor(pads),
  partyRoom: () => party,
  /** The fighter roster (tools/balance.cjs reads the ids). */
  roster: ROSTER,
  replaying: () => replay,
  replaySeek: (t: number) => replaySeek(t),
  netLog: () => netLogLines.slice(-30).join(' / '),
  allCpus(diff: Difficulty = 'hard') { if (match) cpus = match.fighters.map((f) => new CPU(f, match!, diff)); },
  enableCPUs(diff: Difficulty = 'normal') { if (match) cpus = [new CPU(match.fighters[0], match, diff), new CPU(match.fighters[1], match, diff)]; },
  perfStats,
  emptyRaw,
  readGamepad,
  isTouchActive,
  renderer,
  vcam,
  bounds: () => ({ hw: BOUNDS.hw, hd: BOUNDS.hd }),
  circle: () => SHAPE.circle,
};

// Music from the first moment (the iPhone and Windows apps allow it; a browser only from the first tap or key).
musicAhead(15); startMusic('menu'); initAudio();
showScreen('start'); // the loading state right away (no blank page, no title menu without pictures)
// Load the rigged body model, then open the menu. Falls back to procedural bodies if it fails.
loadEach<[string, () => Promise<unknown>]>([
  ['fighters', () => loadBodyModels('./models', ROSTER.map((c) => c.look))],
  ['props', () => loadPropModels('./models/props', PROP_MODELS)],
  ['city', () => loadCityKit('./models/city/megakit.glb').then(() => { if (hasCityKit()) arena.setLayout(arena.layout); })],
], async ([what, load]) => { step(`starting: ${what}`); await load(); })
  .catch((e) => console.warn('Rigged body model unavailable, using procedural bodies:', e))
  .finally(async () => {
    step('starting: portraits');
    try { await renderPortraits(renderer); } catch (e) { console.warn('portraits failed', e); }
    hud.portraits = (id: string) => portraitOf(charById(id));
    (window as any).__game = hooks;
    musicAhead();
    assetsReady = true;
    step('menu');
    showScreen('start');
  });
