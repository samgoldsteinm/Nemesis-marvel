import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Arena } from './arena';
import { BOUNDS } from './arena';

// Arena "look" layer (visual only, never touches the sim): the floor is lit like a stage by hard pools of light —
// window-grid gobos, lamp pools and railing/fence stripes — over a low-key base, with a band of coloured haze on the
// horizon and big readable floor markings. Every pool kind is one merged additive mesh, so a whole arena's dressing
// costs 2-4 draw calls. Called from Arena.setLayout after the layout's own builder.

type Kind = 'window' | 'lamp' | 'stripe';
/** [kind, x, z, width, depth, rotationY, colour, strength 0..1] */
type Pool = [Kind, number, number, number, number, number, number, number?];

const texCache = new Map<Kind, THREE.Texture>();
function poolTex(kind: Kind) {
  let t = texCache.get(kind);
  if (t) return t;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000'; g.fillRect(0, 0, 256, 256);
  if (kind === 'lamp') {
    // Hard-edged pool with a soft rim and a hot centre.
    const gr = g.createRadialGradient(128, 128, 10, 128, 128, 124);
    gr.addColorStop(0, '#fff'); gr.addColorStop(0.45, '#bbb'); gr.addColorStop(0.8, '#555'); gr.addColorStop(1, '#000');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  } else if (kind === 'window') {
    // A tall window's projection: 3 x 4 panes with mullions, edges softened, brighter toward the window.
    g.filter = 'blur(3px)';
    for (let r = 0; r < 4; r++) for (let q = 0; q < 3; q++) {
      const v = 150 + r * 30;
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(18 + q * 76, 14 + r * 60, 64, 50);
    }
    g.filter = 'none';
  } else {
    // Light falling between railing bars / fence posts: long parallel bars.
    g.filter = 'blur(2px)';
    for (let x = 6; x < 256; x += 32) { g.fillStyle = '#ddd'; g.fillRect(x, 0, 20, 256); }
    g.filter = 'none';
    const fade = g.createLinearGradient(0, 0, 0, 256);
    fade.addColorStop(0, 'rgba(0,0,0,0.9)'); fade.addColorStop(0.25, 'rgba(0,0,0,0)'); fade.addColorStop(0.75, 'rgba(0,0,0,0)'); fade.addColorStop(1, 'rgba(0,0,0,0.9)');
    g.fillStyle = fade; g.fillRect(0, 0, 256, 256);
  }
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  texCache.set(kind, t);
  return t;
}

/** Merged, additive light-pool decals on the floor (one mesh per kind). Colour goes in vertex colours. */
function addPools(a: Arena, pools: Pool[], y = 0.02) {
  const byKind = new Map<Kind, THREE.BufferGeometry[]>();
  for (const [kind, x, z, w, d, ry, color, k = 1] of pools) {
    const geo = new THREE.PlaneGeometry(w, d);
    geo.rotateX(-Math.PI / 2);
    geo.rotateY(ry);
    geo.translate(x, y, z);
    const col = new THREE.Color(color).multiplyScalar(k);
    const n = geo.attributes.position.count;
    const cols = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) cols.set([col.r, col.g, col.b], i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const l = byKind.get(kind) ?? [];
    l.push(geo);
    byKind.set(kind, l);
  }
  for (const [kind, geos] of byKind) {
    const m = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshBasicMaterial({
      map: poolTex(kind), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -3, fog: false,
    }));
    m.renderOrder = 1;
    a.static.add(m);
  }
}

/** A ring of coloured haze around the arena: silhouettes fade into it (one draw call). */
function addHaze(a: Arena, color: number, radius: number, y0: number, h: number, opacity: number) {
  const geo = new THREE.CylinderGeometry(radius, radius, h, 48, 1, true);
  geo.translate(0, y0 + h / 2, 0);
  const mat = new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(color) }, opacity: { value: opacity } },
    vertexShader: 'varying float vY; void main(){ vY = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 color; uniform float opacity; varying float vY; void main(){ float a = smoothstep(0.0, 0.25, vY) * (1.0 - smoothstep(0.35, 1.0, vY)); gl_FragColor = vec4(color, a * opacity); }',
    transparent: true, depthWrite: false, side: THREE.BackSide, fog: false,
  });
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = -1;
  a.static.add(m);
}

/** Big floor markings drawn on one transparent plane (cracks, seams, painted lines). */
function addMarkings(a: Arena, w: number, d: number, draw: (g: CanvasRenderingContext2D, s: number) => void, opacity = 1) {
  const c = document.createElement('canvas');
  const s = 1024 / Math.max(w, d);
  c.width = Math.round(w * s); c.height = Math.round(d * s);
  const g = c.getContext('2d')!;
  g.translate(c.width / 2, c.height / 2);
  draw(g, s);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ map: t, transparent: true, opacity, depthWrite: false, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2 }));
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.014;
  m.receiveShadow = true;
  a.static.add(m);
}
/** A long jagged crack from (x0,z0) to (x1,z1), in metres (canvas is centred, scale s px/m). */
function crack(g: CanvasRenderingContext2D, s: number, x0: number, z0: number, x1: number, z1: number, width = 0.08) {
  g.strokeStyle = 'rgba(6,6,8,0.85)'; g.lineWidth = width * s; g.lineJoin = 'round';
  g.beginPath(); g.moveTo(x0 * s, z0 * s);
  const n = 14;
  for (let i = 1; i <= n; i++) {
    const t = i / n, j = i === n ? 0 : (Math.random() - 0.5) * 0.9;
    g.lineTo((x0 + (x1 - x0) * t + j * (z1 - z0) / 12) * s, (z0 + (z1 - z0) * t - j * (x1 - x0) / 12) * s);
  }
  g.stroke();
}

const WARM = 0xffb060, SODIUM = 0xff9a40, TUNGSTEN = 0xffc880, COLD = 0x9ab8ff, AMBER = 0xffa850;

export function applyLook(a: Arena) {
  const HW = BOUNDS.hw, HD = BOUNDS.hd;
  switch (a.layout) {
    case 'rooftop': {
      // Violet dusk; warm accent from the neighbours' lit windows and the hut lamp. Fence posts stripe the edges.
      addPools(a, [
        ['window', -9, -9.5, 4.5, 3.4, 0.25, WARM, 0.55], ['window', -3.5, -9.8, 4.5, 3.4, 0.25, WARM, 0.45], ['window', 3, -9.4, 4.5, 3.4, 0.2, WARM, 0.5],
        ['lamp', 11, -2.6, 5, 5, 0, WARM, 0.7], ['lamp', -14, 8, 6, 6, 0, 0xb89aff, 0.35], 
        ['stripe', -HW + 2.2, 0, 3.2, HD * 1.8, 0, 0xffd0a0, 0.28], ['stripe', 0, HD - 1.8, HW * 1.8, 2.6, Math.PI / 2, 0xffd0a0, 0.25],
      ]);
      addHaze(a, 0x6a3a8a, 150, -60, 75, 0.55);
      addMarkings(a, HW * 2, HD * 2, (g, s) => {
        // Tar-sealed seams and long cracks across the roof membrane.
        g.strokeStyle = 'rgba(12,10,16,0.55)'; g.lineWidth = 0.12 * s;
        for (let x = -HW + 6; x < HW; x += 6) { g.beginPath(); g.moveTo(x * s, -HD * s); g.lineTo(x * s + 0.4 * s, HD * s); g.stroke(); }
        crack(g, s, -15, -6, -2, 3); crack(g, s, 4, 9, 14, -2); crack(g, s, -8, 10, 2, 5, 0.06);
        // Painted service walkway (dashed yellow).
        g.strokeStyle = 'rgba(220,180,60,0.45)'; g.lineWidth = 0.18 * s; g.setLineDash([0.9 * s, 0.6 * s]);
        g.strokeRect((-HW + 1.4) * s, (-HD + 1.4) * s, (HW * 2 - 2.8) * s, (HD * 2 - 2.8) * s);
      });
      break;
    }
    case 'overpass': {
      // Cyan night under a purple sky; sodium lamp pools march down both rails, the truss stripes the deck.
      const pools: Pool[] = [];
      for (let x = -20; x <= 20; x += 10) for (const z of [-HD + 1.3, HD - 1.3]) pools.push(['lamp', x, z, 7, 5.5, 0, SODIUM, 0.75]);
      for (let x = -24; x <= 24; x += 16) pools.push(['stripe', x, 0, 3, HD * 1.6, 0, 0x9ae8ff, 0.09]);
      pools.push(['lamp', 4, 0, 6, 9, 0, 0x7ae0ff, 0.3]);
      addPools(a, pools);
      addHaze(a, 0x3a2a7a, 120, -30, 60, 0.6);
      addMarkings(a, HW * 2, HD * 2, (g, s) => {
        crack(g, s, -22, -3, -6, 2, 0.07); crack(g, s, 2, 4, 20, -1, 0.07);
      });
      break;
    }
    case 'construction': {
      // Blue hour: navy dominant; tungsten work-light pools from the three stands, mesh edges striping the slab.
      addPools(a, [
        ['lamp', -HW + 4, -HD + 4, 9, 9, 0, TUNGSTEN, 0.75], ['lamp', HW - 4, HD - 4, 9, 9, 0, TUNGSTEN, 0.75], ['lamp', -HW + 4, HD - 4, 9, 9, 0, TUNGSTEN, 0.7],
        ['lamp', 0, 0, 10, 8, 0, 0x9ab8ff, 0.25],
        ['stripe', 0, -HD + 1.6, HW * 1.9, 2.4, Math.PI / 2, 0xffb070, 0.25], ['stripe', HW - 1.6, 0, 2.4, HD * 1.9, 0, 0xffb070, 0.2],
      ]);
      addHaze(a, 0x2a3a6a, 140, -80, 90, 0.55);
      addMarkings(a, HW * 2, HD * 2, (g, s) => {
        // Chalk setting-out lines and grid marks for the next storey.
        g.strokeStyle = 'rgba(230,230,240,0.35)'; g.lineWidth = 0.06 * s;
        for (let x = -HW + 2.8; x < HW; x += 5.6) { g.beginPath(); g.moveTo(x * s, -HD * s); g.lineTo(x * s, HD * s); g.stroke(); }
        for (let z = -HD + 2.7; z < HD; z += 5.4) { g.beginPath(); g.moveTo(-HW * s, z * s); g.lineTo(HW * s, z * s); g.stroke(); }
        g.fillStyle = 'rgba(255,80,60,0.5)';
        for (let x = -HW + 2.8; x < HW; x += 5.6) for (let z = -HD + 2.7; z < HD; z += 5.4) { g.beginPath(); g.arc(x * s, z * s, 0.18 * s, 0, 7); g.fill(); }
        crack(g, s, -12, -8, -1, 2); crack(g, s, 6, 9, 15, 3, 0.06);
      });
      break;
    }
    case 'market': {
      // Sickly green dominant; amber shop-window light spilling onto the street, lamp pools in the corners.
      const pools: Pool[] = [];
      for (let x = -HW + 4.5; x < HW - 2; x += 8.5) { pools.push(['window', x, -HD + 2.6, 5, 3.2, 0, AMBER, 0.5]); pools.push(['window', x + 2, HD - 2.6, 5, 3.2, Math.PI, AMBER, 0.45]); }
      for (const z of [-5, 5]) { pools.push(['window', -HW + 2.6, z, 5, 3.2, Math.PI / 2, AMBER, 0.4]); pools.push(['window', HW - 2.6, z, 5, 3.2, -Math.PI / 2, AMBER, 0.4]); }
      for (const [x, z] of [[-HW + 2.8, -HD + 1.6], [HW - 2.8, -HD + 1.6], [-HW + 2.8, HD - 1.6], [HW - 2.8, HD - 1.6]]) pools.push(['lamp', x, z, 7, 7, 0, 0xc8ffb0, 0.5]);
      addPools(a, pools);
      addHaze(a, 0x1f5a44, 90, -10, 50, 0.5);
      break;
    }
    case 'archive': {
      // Cold violet hall; tall windows throw blue window grids across the floor, warm pools under the chandeliers.
      const pools: Pool[] = [];
      for (const x of [-11, -4, 3, 10]) pools.push(['window', x, -1, 4.2, 6.5, -0.35, COLD, 0.7]);
      for (const z of [-6, 4]) pools.push(['window', HW - 4, z, 4.2, 6, Math.PI / 2 - 0.3, COLD, 0.55]);
      for (const [x, z] of [[-6, -3], [6, -3], [-6, 3.5], [6, 3.5]]) pools.push(['lamp', x, z, 4.5, 4.5, 0, WARM, 0.45]);
      pools.push(['lamp', 0, -HD + 2.5, 7, 5, 0, 0xff8a3a, 0.8]);
      addPools(a, pools);
      // Window shafts matching the floor grids.
      break;
    }
    case 'foundry': {
      // Sepia smog dominant; hot orange from the factory windows and the furnace vents, floods from the truss towers.
      const pools: Pool[] = [];
      for (let x = -HW + 3; x < HW; x += 5.5) pools.push(['window', x, -HD + 3.2, 4.4, 4, 0.1, 0xff9040, 0.5]);
      for (const [x, z] of [[-HW + 4, -HD + 4], [HW - 4, -HD + 4], [-HW + 4, HD - 4], [HW - 4, HD - 4]]) pools.push(['lamp', x, z, 8, 8, 0, 0xffe0b0, 0.45]);
      for (const [x, z] of [[-5, -7], [3, 8], [14, 0]]) pools.push(['lamp', x, z, 3.5, 3.5, 0, 0xff6a20, 0.8]);
      pools.push(['stripe', 0, HD - 1.8, HW * 1.9, 2.6, Math.PI / 2, 0xffc890, 0.22]);
      addPools(a, pools);
      addHaze(a, 0x8a6a40, 110, -40, 70, 0.55);
      addMarkings(a, HW * 2, HD * 2, (g, s) => { crack(g, s, -14, 4, -3, -9); crack(g, s, 6, -10, 16, 6); crack(g, s, -2, 10, 8, 4, 0.06); });
      break;
    }
    case 'lab': {
      // Dark purple dominant; teal from the floor, red pool at the reactor, cool spot pools from the ceiling cans.
      const pools: Pool[] = [];
      for (let x = -HW + 4; x < HW; x += 6) for (const z of [-HD + 3, 0, HD - 3]) if (!(Math.abs(x) < 3 && z === 0)) pools.push(['lamp', x, z, 3.2, 3.2, 0, 0xd8e0ff, 0.22]);
      pools.push(['lamp', 0, -HD + 5.5, 7, 5, 0, 0xff2a3a, 0.75]);
      pools.push(['lamp', -HW + 4, -2, 6, 6, 0, 0x7affe8, 0.4]);
      pools.push(['window', HW - 2.5, 0, 3.5, 9, 0, 0x3affd8, 0.4]);
      addPools(a, pools);
      break;
    }
  }
}
