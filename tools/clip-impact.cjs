// Measure when each attack clip lands its blow (for CLIP_IMPACT in src/fighter.ts). Dev server on :5173, then:
//   node tools/clip-impact.cjs M_SpinKick M_AxeKick ...   (check the result by eye: /tools/finpreview.html?clip=NAME&from=&to=)
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 480, height: 270 } });
  await p.goto('http://localhost:5173/?nobloom'); await p.waitForFunction(() => !!window.__game, null, { timeout: 240000 });
  const r = await p.evaluate(async (names) => {
    const G = window.__game, T = window.THREE;
    G.start('shunt', 'rift', 'versus', 'normal', 'rooftop'); G.setManual(true);
    const sk = await import('/src/skinned.ts');
    const body = G.match.fighters[0].skinned;
    const mixer = new T.AnimationMixer(body.inner);
    const bone = (n) => body.bones.get(n);
    const fw = new T.Vector3(0, 0, 1).applyQuaternion(body.model.getWorldQuaternion(new T.Quaternion())).setY(0).normalize();
    const out = {};
    for (const name of names) {
      const clip = sk.clipNamed(name); if (!clip) { out[name] = null; continue; }
      const foot = /Kick|Sweep|Teep|Slide|Stomp/.test(name), knee = /Knee/.test(name), elbow = /Elbow/.test(name), stomp = /Stomp|Axe/.test(name);
      const eff = knee ? ['calf_r', 'calf_l'] : elbow ? ['lowerarm_r', 'lowerarm_l'] : foot ? ['ball_r', 'ball_l'] : ['hand_r', 'hand_l'];
      const back = /Back/.test(name) ? -1 : 1;
      const a = mixer.clipAction(clip); a.reset(); a.play();
      const N = Math.ceil(clip.duration * 60), v = new T.Vector3(), pel = new T.Vector3();
      const tr = eff.map(() => []), ys = eff.map(() => []);
      for (let i = 0; i <= N; i++) {
        mixer.setTime(Math.min(clip.duration, i / 60)); body.inner.updateMatrixWorld(true);
        bone('pelvis').getWorldPosition(pel);
        eff.forEach((e, k) => { bone(e).getWorldPosition(v); tr[k].push(back * ((v.x - pel.x) * fw.x + (v.z - pel.z) * fw.z)); ys[k].push(v.y); });
      }
      a.stop();
      let best = -1e9, bk = 0;
      tr.forEach((s, k) => { const ex = Math.max(...s) - s[0]; if (ex > best) { best = ex; bk = k; } });
      let s = tr[bk], im = 0; for (let i = 0; i < s.length; i++) if (s[i] > s[im]) im = i;
      if (stomp) { // the heel comes down: lowest point after the highest
        const y = ys.reduce((p, c) => (Math.max(...c) > Math.max(...p) ? c : p)); let hi = 0; for (let i = 0; i < y.length; i++) if (y[i] > y[hi]) hi = i;
        let lo = hi; for (let i = hi; i < y.length; i++) { if (y[i] < y[lo]) lo = i; if (y[i] > y[lo] + 0.05) break; } im = lo;
      }
      out[name] = { dur: +clip.duration.toFixed(2), eff: eff[bk], peak: +(im / 60).toFixed(2), reach: +best.toFixed(2) };
    }
    return out;
  }, process.argv.slice(2));
  console.log(JSON.stringify(r, null, 0).replace(/},/g, '},\n'));
  await b.close();
})();
