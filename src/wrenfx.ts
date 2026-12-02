// Wren's look-only extras: the glowing hand shields she raises while guarding, and the Storm Lash lightning.
// Presentation only (no sim state): built lazily, driven from Fighter's visual update.

import * as THREE from 'three';

let shieldTex: THREE.CanvasTexture | null = null;
/** An original sigil disc: soft glow, two bright rings, a ring of short ticks, a turning eight-point star. */
function shieldTexture() {
  if (shieldTex) return shieldTex;
  const S = 256, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const cx = S / 2;
  const glow = g.createRadialGradient(cx, cx, 0, cx, cx, cx);
  glow.addColorStop(0, 'rgba(255,200,120,0.55)');
  glow.addColorStop(0.55, 'rgba(255,130,30,0.22)');
  glow.addColorStop(1, 'rgba(255,90,0,0)');
  g.fillStyle = glow; g.fillRect(0, 0, S, S);
  g.strokeStyle = '#ffb347'; g.shadowColor = '#ff8a1a'; g.shadowBlur = 12;
  const ring = (r: number, w: number) => { g.lineWidth = w; g.beginPath(); g.arc(cx, cx, r, 0, Math.PI * 2); g.stroke(); };
  ring(118, 6); ring(104, 3); ring(62, 4); ring(30, 3);
  // Short ticks between the outer rings.
  g.lineWidth = 3;
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2, r0 = 106, r1 = i % 4 === 0 ? 118 : 112;
    g.beginPath(); g.moveTo(cx + Math.cos(a) * r0, cx + Math.sin(a) * r0); g.lineTo(cx + Math.cos(a) * r1, cx + Math.sin(a) * r1); g.stroke();
  }
  // Eight-point star: two overlapping squares.
  g.lineWidth = 4;
  for (const off of [0, Math.PI / 4]) {
    g.beginPath();
    for (let i = 0; i <= 4; i++) { const a = off + (i / 4) * Math.PI * 2; const x = cx + Math.cos(a) * 92, y = cx + Math.sin(a) * 92; if (i) g.lineTo(x, y); else g.moveTo(x, y); }
    g.stroke();
  }
  // Small dots on the star's corners.
  g.fillStyle = '#ffe0a0';
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; g.beginPath(); g.arc(cx + Math.cos(a) * 92, cx + Math.sin(a) * 92, 5, 0, Math.PI * 2); g.fill(); }
  shieldTex = new THREE.CanvasTexture(c);
  shieldTex.colorSpace = THREE.SRGBColorSpace;
  return shieldTex;
}

export class HandShields {
  readonly group = new THREE.Group();
  private discs: THREE.Mesh[] = [];
  private sparks: THREE.Points;
  private sparkVel: Float32Array;
  private k = 0;
  constructor(scene: THREE.Scene) {
    const mat = new THREE.MeshBasicMaterial({ map: shieldTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true, color: 0xffa040 });
    for (let i = 0; i < 2; i++) {
      const d = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
      this.discs.push(d); this.group.add(d);
    }
    const N = 40;
    const geo = new THREE.BufferGeometry();
    const start = new Float32Array(N * 3); for (let n = 0; n < N; n++) start[n * 3 + 1] = -999; // hidden until thrown
    geo.setAttribute('position', new THREE.BufferAttribute(start, 3));
    this.sparkVel = new Float32Array(N * 4); // vx, vy, vz, life
    this.sparks = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffb050, size: 0.05, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.sparks.frustumCulled = false;
    this.group.add(this.sparks);
    this.group.visible = false;
    scene.add(this.group);
  }
  /** Each frame: `on` while guarding; the discs grow in and turn over each hand, facing `fwd`. */
  update(on: boolean, hands: THREE.Vector3[], fwd: THREE.Vector3, dt: number, time: number) {
    this.k += ((on ? 1 : 0) - this.k) * Math.min(1, dt * 14);
    this.group.visible = this.k > 0.02;
    if (!this.group.visible) return;
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), fwd.clone().setY(0).normalize());
    const pos = this.sparks.geometry.getAttribute('position') as THREE.BufferAttribute;
    // Each disc sits over its own hand, pushed out sideways so the two don't overlap in a tight guard.
    const side = new THREE.Vector3(fwd.z, 0, -fwd.x).normalize();
    const mid = (hands[0] ?? hands[1]).clone().add(hands[1] ?? hands[0]).multiplyScalar(0.5);
    this.discs.forEach((d, i) => {
      const h = hands[i] ?? hands[0];
      const s0 = Math.sign(h.clone().sub(mid).dot(side)) || (i ? 1 : -1);
      d.position.copy(mid).addScaledVector(side, s0 * 0.36).setY(h.y + 0.05).addScaledVector(fwd, 0.3);
      d.quaternion.copy(q);
      d.rotateZ((i ? -1 : 1) * time * 2.2);
      const s = (0.62 + Math.sin(time * 9 + i) * 0.03) * this.k;
      d.scale.set(s, s, s);
    });
    // Sparks thrown off the rims.
    const v = this.sparkVel, N = v.length / 4;
    for (let n = 0; n < N; n++) {
      if (v[n * 4 + 3] <= 0 && on && Math.random() < 0.35) {
        const d = this.discs[n % 2], a = Math.random() * Math.PI * 2, r = 0.3 * this.k;
        const off = new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, 0).applyQuaternion(q);
        pos.setXYZ(n, d.position.x + off.x, d.position.y + off.y, d.position.z + off.z);
        const out = off.normalize().multiplyScalar(1.5 + Math.random() * 1.5);
        v[n * 4] = out.x; v[n * 4 + 1] = out.y - 0.5; v[n * 4 + 2] = out.z; v[n * 4 + 3] = 0.25 + Math.random() * 0.25;
      }
      if (v[n * 4 + 3] > 0) {
        v[n * 4 + 3] -= dt; v[n * 4 + 1] -= 6 * dt;
        pos.setXYZ(n, pos.getX(n) + v[n * 4] * dt, pos.getY(n) + v[n * 4 + 1] * dt, pos.getZ(n) + v[n * 4 + 2] * dt);
        if (v[n * 4 + 3] <= 0) pos.setXYZ(n, 0, -999, 0);
      }
    }
    pos.needsUpdate = true;
  }
  dispose(scene: THREE.Scene) {
    scene.remove(this.group);
    for (const d of this.discs) d.geometry.dispose();
    (this.discs[0].material as THREE.Material).dispose();
    this.sparks.geometry.dispose(); (this.sparks.material as THREE.Material).dispose();
  }
}
