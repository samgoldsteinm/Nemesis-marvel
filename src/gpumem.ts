// Keeping graphics memory small. iOS kills a web view that grows too big (the game then restarts by itself), so phones
// use smaller model textures and everything the current fight doesn't draw is dropped from the GPU. dispose() only
// frees the GPU copy: anything used again is uploaded again on its next draw.

import * as THREE from 'three';

/** A phone or tablet (touch + coarse pointer). */
export const PHONE = (('ontouchstart' in window) || navigator.maxTouchPoints > 0) && matchMedia('(pointer: coarse)').matches;

/** What the game was doing when the last session was killed ('' if it ended normally). */
export let CRASHED = '';
/** Note what is being done, so a killed session can say where it stopped (kept only on this device). */
export function step(s: string) { if (PHONE) try { localStorage.setItem('bl.step', s); } catch { /* */ } }
// The keys end in 2: the marks before v135 also counted the fullscreen crash, which had nothing to do with memory.
/**
 * Light mode: the last session on this phone ended without a goodbye (iOS killed the page for memory), so use the
 * smallest settings for a week. A normal close or app switch hides the page first, which clears the mark.
 */
export const LIGHT = (() => {
  if (!PHONE) return false;
  try {
    if (localStorage.getItem('bl.alive2')) CRASHED = localStorage.getItem('bl.step') || 'starting';
    localStorage.setItem('bl.step', 'starting');
    if (localStorage.getItem('bl.alive2')) localStorage.setItem('bl.light2', String(Date.now()));
    const mark = () => { try { if (document.visibilityState === 'visible') localStorage.setItem('bl.alive2', '1'); else localStorage.removeItem('bl.alive2'); } catch { /* */ } };
    mark();
    document.addEventListener('visibilitychange', mark);
    window.addEventListener('pagehide', () => { try { localStorage.removeItem('bl.alive2'); } catch { /* */ } });
    return Date.now() - Number(localStorage.getItem('bl.light2') || 0) < 7 * 86400e3;
  } catch { return false; }
})();

/** Run jobs one at a time on phones (decoding every model's textures together is the biggest memory peak). */
export async function loadEach<T>(list: T[], job: (x: T) => Promise<void>) {
  if (PHONE) for (const x of list) await job(x);
  else await Promise.all(list.map(job));
}

export function eachTexture(root: THREE.Object3D, fn: (t: THREE.Texture) => void) {
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (!m) return;
    for (const x of Array.isArray(m) ? m : [m]) for (const v of Object.values(x)) if (v && (v as THREE.Texture).isTexture && !(v as any).isRenderTargetTexture) fn(v as THREE.Texture);
  });
}

/** Phones: shrink a loaded model's textures (the 2048 px character maps are far more than a phone screen shows). */
export function shrinkTextures(root: THREE.Object3D, max = LIGHT ? 512 : 1024) {
  if (!PHONE) return;
  const seen = new Set<THREE.Texture>();
  eachTexture(root, (t) => {
    if (seen.has(t)) return;
    seen.add(t);
    const img = t.image as ImageBitmap | undefined;
    if (!img || !img.width || Math.max(img.width, img.height) <= max) return;
    const k = max / Math.max(img.width, img.height);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
    const g = c.getContext('2d');
    if (!g) return;
    g.drawImage(img, 0, 0, c.width, c.height);
    t.dispose();
    t.image = c;
    img.close?.(); // the full-size decoded copy
    t.needsUpdate = true;
  });
}

/** Drop a subtree's geometry, textures and bone textures from the GPU (shaders are kept: small, and slow to rebuild). */
export function freeGpu(root: THREE.Object3D) {
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (m.geometry) m.geometry.dispose();
    if (m.isSkinnedMesh) m.skeleton.dispose();
  });
  eachTexture(root, (t) => t.dispose());
}
