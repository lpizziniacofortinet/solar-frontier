import * as THREE from 'three';

const LEVELS = 5;

const QUAD = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/**
 * Everything outside the cabin is drawn into a picture that can hold light brighter than white.
 * What is brighter than white spills over its surroundings, as it does in an eye or a lens, and
 * highlights roll off softly instead of being cut. The picture is kept in screen values, so that
 * transparent things blend exactly as they would on the screen itself.
 */
export class Glow {
  private target: THREE.WebGLRenderTarget | null = null;
  private down: THREE.WebGLRenderTarget[] = [];
  private up: THREE.WebGLRenderTarget[] = [];
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private readonly bright = this.pass(`
    // Only what is close to white or beyond it glows. Four samples, weighed so that no single pixel flickers.
    vec3 sum = vec3(0.0); float all = 0.0;
    for (int i = 0; i < 4; i++) {
      vec3 c = max(texture2D(uFrom, vUv + (vec2(i & 1, i >> 1) - 0.5) * uStep * 2.0).rgb, 0.0);
      c = min(pow(c, vec3(2.2)), vec3(24.0));
      float l = max(c.r, max(c.g, c.b)), k = smoothstep(0.85, 1.8, l) / (1.0 + l * 0.35);
      sum += c * k; all += 1.0;
    }
    gl_FragColor = vec4(sum / all, 1.0);`);
  private readonly shrink = this.pass(`
    vec3 c = texture2D(uFrom, vUv).rgb * 4.0;
    for (int i = 0; i < 4; i++) c += texture2D(uFrom, vUv + (vec2(i & 1, i >> 1) * 2.0 - 1.0) * uStep).rgb;
    gl_FragColor = vec4(c / 8.0, 1.0);`);
  private readonly widen = this.pass(`
    vec3 c = vec3(0.0);
    for (int i = 0; i < 4; i++) {
      vec2 d = vec2(i & 1, i >> 1) * 2.0 - 1.0;
      c += texture2D(uFrom, vUv + d * uStep * 0.75).rgb * 2.0 + texture2D(uFrom, vUv + vec2(d.x + d.y, d.x - d.y) * 0.75 * uStep).rgb;
    }
    gl_FragColor = vec4(texture2D(uOver, vUv).rgb + c / 12.0 * 0.9, 1.0);`);
  private readonly finish = this.pass(`
    vec3 c = pow(max(texture2D(uFrom, vUv).rgb, 0.0), vec3(2.2)) + texture2D(uOver, vUv).rgb * 0.085;
    // Straight up to a bright grey, and from there a curve that only just reaches white.
    float l = max(c.r, max(c.g, c.b)), knee = 0.62;
    if (l > knee) {
      float k = knee + (1.0 - knee) * (1.0 - exp(-(l - knee) / (1.0 - knee)));
      // Very bright colours pale towards white.
      c = mix(c * (k / l), vec3(k), smoothstep(1.2, 9.0, l) * 0.7);
    }
    vec2 v = vUv - 0.5;
    c *= 1.0 - 0.16 * smoothstep(0.25, 0.75, length(v));
    c = pow(c, vec3(1.0 / 2.2));
    float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    gl_FragColor = vec4(c + (grain - 0.5) / 255.0, 1.0);`);

  /** Whether this graphics card can draw into such a picture. */
  readonly possible: boolean;

  constructor(private readonly gl: THREE.WebGLRenderer) {
    this.possible = gl.extensions.has('EXT_color_buffer_float') || gl.extensions.has('EXT_color_buffer_half_float');
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  private pass(body: string): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      uniforms: { uFrom: { value: null }, uOver: { value: null }, uStep: { value: new THREE.Vector2() } },
      vertexShader: QUAD,
      fragmentShader: `varying vec2 vUv; uniform sampler2D uFrom, uOver; uniform vec2 uStep; void main() { ${body} }`,
      depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending,
    });
  }

  private free(): void {
    for (const t of [this.target, ...this.down, ...this.up]) t?.dispose();
    this.target = null;
    this.down = [];
    this.up = [];
  }

  private fit(): THREE.WebGLRenderTarget {
    const size = this.gl.getDrawingBufferSize(new THREE.Vector2());
    if (this.target && this.target.width === size.x && this.target.height === size.y) return this.target;
    this.free();
    const options = { type: THREE.HalfFloatType, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter } as const;
    this.target = new THREE.WebGLRenderTarget(size.x, size.y, { ...options, samples: 4, colorSpace: THREE.SRGBColorSpace });
    // Three.js writes screen values into a target only when it takes it for a headset's picture.
    (this.target as THREE.WebGLRenderTarget & { isXRRenderTarget: boolean }).isXRRenderTarget = true;
    for (let i = 1; i <= LEVELS; i++) {
      const w = Math.max(2, Math.round(size.x / 2 ** i)), h = Math.max(2, Math.round(size.y / 2 ** i));
      this.down.push(new THREE.WebGLRenderTarget(w, h, { ...options, depthBuffer: false }));
      if (i < LEVELS) this.up.push(new THREE.WebGLRenderTarget(w, h, { ...options, depthBuffer: false }));
    }
    return this.target;
  }

  private run(material: THREE.ShaderMaterial, from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget | null, over: THREE.WebGLRenderTarget | null = null): void {
    material.uniforms.uFrom.value = from.texture;
    material.uniforms.uOver.value = over?.texture ?? null;
    material.uniforms.uStep.value.set(1 / from.width, 1 / from.height);
    this.quad.material = material;
    this.gl.setRenderTarget(to);
    this.gl.render(this.scene, this.camera);
  }

  /** Send what is drawn next to the picture. */
  begin(): void {
    this.gl.setRenderTarget(this.fit());
    this.gl.clear();
  }

  /** Add the glow and put the picture on the screen. */
  end(): void {
    const { down, up } = this;
    this.run(this.bright, this.target!, down[0]);
    for (let i = 1; i < LEVELS; i++) this.run(this.shrink, down[i - 1], down[i]);
    for (let i = LEVELS - 2; i >= 0; i--) this.run(this.widen, i === LEVELS - 2 ? down[LEVELS - 1] : up[i + 1], up[i], down[i]);
    this.run(this.finish, this.target!, null, up[0]);
  }
}
