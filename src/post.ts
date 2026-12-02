// The picture pipeline: scene → (motion blur) → bloom → one final pass (tone mapping, sRGB, sharpen, grade).
// Replaces three's EffectComposer stack, which kept two multisampled full-resolution HDR buffers and resolved one after
// every pass: on a phone that was most of the GPU memory and a lot of bandwidth. Here only the scene is multisampled,
// bloom is never blended back into it (the final pass adds it), and tone mapping + grade are one pass, not two.

import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { AfterimageShader } from 'three/examples/jsm/shaders/AfterimageShader.js';

/** three's bloom, stopping before its last step: the result stays in `result` (half resolution). */
class Bloom extends UnrealBloomPass {
  get result() { return this.renderTargetsHorizontal[0].texture; }
  run(renderer: THREE.WebGLRenderer, input: THREE.Texture) {
    const p = this as any, quad = p.fsQuad as FullScreenQuad;
    const draw = (mat: THREE.Material, target: THREE.WebGLRenderTarget) => { quad.material = mat; renderer.setRenderTarget(target); quad.render(renderer); };
    p.highPassUniforms.tDiffuse.value = input;
    p.highPassUniforms.luminosityThreshold.value = this.threshold;
    draw(p.materialHighPassFilter, this.renderTargetBright);
    let src: THREE.WebGLRenderTarget = this.renderTargetBright;
    for (let i = 0; i < this.nMips; i++) {
      const m = p.separableBlurMaterials[i] as THREE.ShaderMaterial, h = this.renderTargetsHorizontal[i], v = this.renderTargetsVertical[i];
      m.uniforms.colorTexture.value = src.texture; m.uniforms.direction.value = (UnrealBloomPass as any).BlurDirectionX; draw(m, h);
      m.uniforms.colorTexture.value = h.texture; m.uniforms.direction.value = (UnrealBloomPass as any).BlurDirectionY; draw(m, v);
      src = v;
    }
    const c = p.compositeMaterial as THREE.ShaderMaterial;
    c.uniforms.bloomStrength.value = this.strength; c.uniforms.bloomRadius.value = this.radius; c.uniforms.bloomTintColors.value = p.bloomTintColors;
    draw(c, this.renderTargetsHorizontal[0]);
  }
}

const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
black.needsUpdate = true;

export class Post {
  readonly target: THREE.WebGLRenderTarget;
  readonly bloom = new Bloom(new THREE.Vector2(256, 256), 0.75, 0.5, 0.62);
  bloomOn = true;
  /** Motion blur strength (0 = off). */
  blur = 0;
  private blurring = false;
  private hist: THREE.WebGLRenderTarget[] = [];
  private quad = new FullScreenQuad();
  private blurMat = new THREE.ShaderMaterial({ ...AfterimageShader, uniforms: THREE.UniformsUtils.clone(AfterimageShader.uniforms), depthTest: false, depthWrite: false, blending: THREE.NoBlending });
  readonly uniforms: Record<string, THREE.IUniform> = {
    tDiffuse: { value: null }, tBloom: { value: black }, toneMappingExposure: { value: 1 }, time: { value: 0 }, sat: { value: 0.7 }, gamma: { value: 0.9 },
    lift: { value: new THREE.Vector3(0.06, 0.08, 0.09) }, shadowTint: { value: new THREE.Vector3(0.85, 1, 1.1) }, highTint: { value: new THREE.Vector3(1, 1, 1) },
    flash: { value: 0 }, rage: { value: 0 }, sharpen: { value: 0.55 }, vig: { value: 0.6 }, contrast: { value: 0 }, texel: { value: new THREE.Vector2(1, 1) },
  };
  private finalMat = new THREE.RawShaderMaterial({
    uniforms: this.uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    vertexShader: `precision highp float; uniform mat4 modelViewMatrix, projectionMatrix; attribute vec3 position; attribute vec2 uv; varying vec2 vUv;
      void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `precision highp float;
    uniform sampler2D tDiffuse, tBloom;
    #include <tonemapping_pars_fragment>
    #include <colorspace_pars_fragment>
    uniform float time, sat, gamma, flash, sharpen, rage, vig, contrast; uniform vec2 texel; uniform vec3 lift, shadowTint, highTint; varying vec2 vUv;
    vec3 shown(vec2 uv, vec3 glow){ return sRGBTransferOETF(vec4(ACESFilmicToneMapping(texture2D(tDiffuse, uv).rgb + glow), 1.0)).rgb; }
    void main(){
      vec3 glow = texture2D(tBloom, vUv).rgb;
      vec3 c = shown(vUv, glow);
      // Light contrast-adaptive sharpen: counters the softness of bloom/AA without halos on strong edges.
      vec3 nb = shown(vUv + vec2(texel.x, 0.0), glow) + shown(vUv - vec2(texel.x, 0.0), glow)
              + shown(vUv + vec2(0.0, texel.y), glow) + shown(vUv - vec2(0.0, texel.y), glow);
      vec3 detail = c - nb * 0.25;
      float edge = clamp(1.0 - length(detail) * 3.0, 0.0, 1.0);
      c = max(c + detail * sharpen * edge, 0.0);
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      c = mix(vec3(l), c, sat);
      c *= mix(shadowTint, vec3(1.0), smoothstep(0.0, 0.55, l));
      c = mix(c, c * highTint, smoothstep(0.55, 1.0, l));
      c = lift + c * (1.0 - lift);
      c = pow(max(c, 0.0), vec3(gamma));
      // S-curve contrast around mid-grey (deep blacks, punchy pools), then a vignette.
      c = mix(c, c * c * (3.0 - 2.0 * c), contrast);
      vec2 d = vUv - 0.5;
      c *= clamp(1.0 - dot(d, d) * vig, 0.0, 1.0);
      float n = fract(sin(dot(vUv * vec2(1731.0, 977.0) + time * 61.0, vec2(12.9898, 78.233))) * 43758.5453);
      c += (n - 0.5) * 0.012;
      // Rage grade: the whole picture goes blood-red and darker at the edges (eases in/out via the uniform).
      float rl = dot(c, vec3(0.299, 0.587, 0.114));
      c = mix(c, vec3(rl * 1.35 + 0.03, rl * 0.32, rl * 0.26), rage * 0.6);
      c *= 1.0 - dot(d, d) * 1.6 * rage;
      c = mix(c, vec3(1.0), flash);
      gl_FragColor = vec4(c, 1.0);
    }`,
  });

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene, public camera: THREE.Camera, samples: number, private bloomScale = 1) {
    this.target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples });
    this.resize();
  }
  /** Match the renderer's drawing buffer (window size × pixel ratio). */
  resize() {
    const s = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.target.setSize(s.x, s.y);
    this.bloom.setSize(s.x * this.bloomScale, s.y * this.bloomScale);
    for (const h of this.hist) h.setSize(s.x, s.y);
    this.uniforms.texel.value.set(1 / s.x, 1 / s.y);
  }
  render() {
    const r = this.renderer;
    r.setRenderTarget(this.target);
    r.render(this.scene, this.camera);
    const auto = r.autoClear;
    r.autoClear = false; // every pass below covers its whole target
    let src = this.target.texture;
    if (this.blur > 0.05) {
      if (!this.hist.length) for (let i = 0; i < 2; i++) this.hist.push(new THREE.WebGLRenderTarget(this.target.width, this.target.height, { type: THREE.HalfFloatType, depthBuffer: false }));
      const [old, now] = this.hist;
      this.blurMat.uniforms.damp.value = this.blurring ? this.blur : 0; // the first blurred frame has no history
      this.blurring = true;
      this.blurMat.uniforms.tOld.value = old.texture;
      this.blurMat.uniforms.tNew.value = src;
      this.quad.material = this.blurMat;
      r.setRenderTarget(now);
      this.quad.render(r);
      this.hist.reverse();
      src = now.texture;
    } else this.blurring = false;
    if (this.bloomOn) this.bloom.run(r, src);
    this.uniforms.tDiffuse.value = src;
    this.uniforms.tBloom.value = this.bloomOn ? this.bloom.result : black;
    this.uniforms.toneMappingExposure.value = r.toneMappingExposure;
    this.quad.material = this.finalMat;
    r.setRenderTarget(null);
    this.quad.render(r);
    r.autoClear = auto;
  }
}
