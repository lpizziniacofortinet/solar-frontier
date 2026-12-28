import * as THREE from 'three';

const LEVELS = 5;

/** The star as the view sees it, for the shafts of its light. */
export interface Beam {
  /** Where it stands in the picture, from 0 to 1. It may be a little outside. */
  x: number; y: number;
  /** How much there is in the way to shine on: 0 in empty space, 1 deep in the air. */
  strength: number;
  /** How wide the bright sky round it is: 0 for the bare star, 1 deep in the air. */
  wide: number;
  /** How far off the star is, in the units of the picture's depth, and the colour of its light. Whatever is much nearer blocks it. */
  depth: number; tint: THREE.Color;
  /** Steps of the search, for each of its two rounds. */
  steps: number;
}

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
  /** Two pictures at a quarter of the size, made when there are shafts to draw for the first time. */
  private rays: THREE.WebGLRenderTarget[] = [];
  /** The last finished picture at half the size, smaller and smaller, for whatever mirrors it. */
  private last: THREE.WebGLRenderTarget | null = null;
  private kept = false;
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
  private readonly copy = this.pass('gl_FragColor = vec4(min(texture2D(uFrom, vUv).rgb, 8.0), 1.0);');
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
  /**
   * What shines round the star, cut out by whatever stands before it: the bright sky as the picture has it, or without
   * air the lit dust about the star. Alpha tells what is open, whether it shines or not.
   */
  private readonly open = this.pass(`
    float open = 0.0; vec3 c = vec3(0.0);
    for (int i = 0; i < 4; i++) {
      vec2 at = vUv + (vec2(i & 1, i >> 1) - 0.5) * uStep * 2.0;
      float k = step(uBeam.w, texture2D(uOver, at).r) * 0.25;
      open += k; c += k * min(pow(max(texture2D(uFrom, at).rgb, 0.0), vec3(2.2)), vec3(3.0));
    }
    float l = max(c.r, max(c.g, c.b)), d = length((vUv - uBeam.xy) * vec2(uStep.y / uStep.x, 1.0));
    vec3 dust = uTint * open * (exp(-d * d * 26.0) + 0.7 * exp(-d * d * 600.0));
    gl_FragColor = vec4(mix(dust, c * smoothstep(0.2, 0.9, l) * exp(-d * d * 18.0), uBeam.z), open);`);
  /** Gathers that light along the way to the star, so that the gaps between things become shafts. The second round fills in between the steps of the first. */
  private readonly gather = this.pass(`
    vec2 way = (uBeam.xy - vUv) * uBeam.z / float(uSteps); vec3 sum = vec3(0.0); float all = 0.0;
    for (int i = 0; i < uSteps; i++) {
      vec2 at = vUv + way * float(i);
      float w = 1.0 - 0.5 * uBeam.z * float(i) / float(uSteps);
      if (at.x >= 0.0 && at.x <= 1.0 && at.y >= 0.0 && at.y <= 1.0) sum += texture2D(uFrom, at).rgb * w;
      all += w;
    }
    // They fade with distance, or they would only be a grey veil over everything.
    float d = length((vUv - uBeam.xy) * vec2(uStep.y / uStep.x, 1.0));
    gl_FragColor = vec4(sum / all * (uBeam.w > 0.0 ? exp(-d * uBeam.w) : 1.0), 1.0);`);
  private readonly finish = this.pass(`
    vec3 c = pow(max(texture2D(uFrom, vUv).rgb, 0.0), vec3(2.2)) + texture2D(uOver, vUv).rgb * 0.085;
    if (uBeam.w > 0.0) c += texture2D(uShafts, vUv).rgb * uBeam.w;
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
      uniforms: { uFrom: { value: null }, uOver: { value: null }, uStep: { value: new THREE.Vector2() }, uShafts: { value: null }, uBeam: { value: new THREE.Vector4() }, uSteps: { value: 1 }, uTint: { value: new THREE.Color() } },
      vertexShader: QUAD,
      fragmentShader: `varying vec2 vUv; uniform sampler2D uFrom, uOver; uniform vec2 uStep; uniform sampler2D uShafts; uniform vec4 uBeam; uniform vec3 uTint; uniform int uSteps; void main() { ${body} }`,
      depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending,
    });
  }

  private free(): void {
    this.target?.depthTexture?.dispose();
    for (const t of [this.target, ...this.down, ...this.up, ...this.rays, this.last]) t?.dispose();
    this.target = this.last = null;
    this.kept = false;
    this.down = [];
    this.up = [];
    this.rays = [];
  }

  private fit(): THREE.WebGLRenderTarget {
    const size = this.gl.getDrawingBufferSize(new THREE.Vector2());
    if (this.target && this.target.width === size.x && this.target.height === size.y) return this.target;
    this.free();
    const options = { type: THREE.HalfFloatType, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter } as const;
    this.target = new THREE.WebGLRenderTarget(size.x, size.y, { ...options, samples: 4, colorSpace: THREE.SRGBColorSpace });
    this.target.depthTexture = new THREE.DepthTexture(size.x, size.y, THREE.UnsignedIntType);
    // Three.js writes screen values into a target only when it takes it for a headset's picture.
    (this.target as THREE.WebGLRenderTarget & { isXRRenderTarget: boolean }).isXRRenderTarget = true;
    for (let i = 1; i <= LEVELS; i++) {
      const w = Math.max(2, Math.round(size.x / 2 ** i)), h = Math.max(2, Math.round(size.y / 2 ** i));
      this.down.push(new THREE.WebGLRenderTarget(w, h, { ...options, depthBuffer: false }));
      if (i < LEVELS) this.up.push(new THREE.WebGLRenderTarget(w, h, { ...options, depthBuffer: false }));
    }
    return this.target;
  }

  private run(material: THREE.ShaderMaterial, from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget | null, over: THREE.Texture | null = null): void {
    material.uniforms.uFrom.value = from.texture;
    material.uniforms.uOver.value = over;
    material.uniforms.uStep.value.set(1 / from.width, 1 / from.height);
    this.quad.material = material;
    this.gl.setRenderTarget(to);
    this.gl.render(this.scene, this.camera);
  }

  /** Send what is drawn next to the picture. Its depth is worked out for reading only if `look` will ask for it. */
  begin(looks = true): void {
    this.fit().resolveDepthBuffer = looks;
    this.gl.setRenderTarget(this.target);
    this.gl.clear();
  }

  /** With space drawn and nothing else, note what the star shines past. Whatever is drawn next goes on in the picture. */
  look({ x, y, wide, depth, tint }: Beam): void {
    const { target, open } = this, w = Math.ceil(target!.width / 4), h = Math.ceil(target!.height / 4);
    if (!this.rays.length) this.rays = [0, 1, 2].map(() => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, generateMipmaps: false, depthBuffer: false }));
    open.uniforms.uBeam.value.set(x, y, wide, depth);
    open.uniforms.uTint.value.copy(tint);
    this.run(open, target!, this.rays[0], target!.depthTexture);
    target!.resolveDepthBuffer = false;
    this.gl.setRenderTarget(target);
  }

  /** The last frame, for reflections. */
  get before(): THREE.Texture | null { return this.kept ? this.last!.texture : null; }

  /** What `look` found, open where alpha is 1. */
  get past(): THREE.Texture | null { return this.rays[0]?.texture ?? null; }

  /** Shafts of light, where the star shines past things through air, steam or dust. */
  private shafts({ x, y, strength, steps }: Beam): void {
    const { gather, finish } = this, [open, a, b] = this.rays;
    gather.uniforms.uSteps.value = steps;
    gather.uniforms.uBeam.value.set(x, y, 1, 0);
    this.run(gather, open, a);
    gather.uniforms.uBeam.value.set(x, y, 1 / steps, 3.4);
    this.run(gather, a, b);
    finish.uniforms.uShafts.value = b.texture;
    finish.uniforms.uBeam.value.set(x, y, 0, strength);
  }

  /** Add the glow, and the shafts of light if there are any, and put the picture on the screen. `keep` it for the next frame's reflections. */
  end(beam: Beam | null = null, keep = false): void {
    const { down, up, target } = this;
    if (keep) {
      this.last ??= new THREE.WebGLRenderTarget(down[0].width, down[0].height, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
      this.run(this.copy, target!, this.last);
    }
    this.kept = keep;
    if (beam && beam.strength > 0.01) this.shafts(beam);
    else this.finish.uniforms.uBeam.value.w = 0;
    this.run(this.bright, this.target!, down[0]);
    for (let i = 1; i < LEVELS; i++) this.run(this.shrink, down[i - 1], down[i]);
    for (let i = LEVELS - 2; i >= 0; i--) this.run(this.widen, i === LEVELS - 2 ? down[LEVELS - 1] : up[i + 1], up[i], down[i].texture);
    this.run(this.finish, this.target!, null, up[0].texture);
  }
}
