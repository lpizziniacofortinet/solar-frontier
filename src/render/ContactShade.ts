import * as THREE from 'three';
import type { Quality } from './Pace';

/** Solid things near the viewer are on this layer as well, and only they are searched. */
const SOLID = 1;

/** Let what stands in a group shade its corners. Glass and flames are left out, and so are gratings, whose holes the search does not know. Lamps marked as solid count, or nothing could mirror them. */
export function shades(group: THREE.Object3D): void {
  group.traverse((o) => { if (o instanceof THREE.Mesh && (o.material instanceof THREE.MeshStandardMaterial ? !o.material.transparent && !o.material.alphaMap : (o.material as THREE.Material).userData.solid)) o.layers.enable(SOLID); });
}

/** What the materials read. Space and the ship are drawn one after the other, and each time these are set anew. */
const SHADE = { uShade: { value: null as THREE.Texture | null }, uShadeSeen: { value: 0 } };

/**
 * Lets a standard material take the contact shade. Light that comes from all round is held back in a corner; the
 * Sun's is not, but for a trace, as the corner also gets less light back from its own walls.
 */
export function takesShade(shader: { uniforms: Record<string, THREE.IUniform>; fragmentShader: string }): void {
  Object.assign(shader.uniforms, SHADE);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', /* glsl */ `#include <common>
      uniform highp sampler2D uShade; uniform float uShadeSeen;
      /** The shade is worked out at half the size, so take it from those of the four nearest that lie on the same surface. */
      float contactShade(float depth) {
        if (uShadeSeen <= 0.0) return 1.0;
        vec2 p = gl_FragCoord.xy * 0.5 - 0.5, base = floor(p), f = p - base; ivec2 most = textureSize(uShade, 0) - 1;
        float sum = 0.0, all = 1e-4;
        for (int i = 0; i < 4; i++) {
          ivec2 o = ivec2(i & 1, i >> 1);
          vec2 s = texelFetch(uShade, clamp(ivec2(base) + o, ivec2(0), most), 0).rg, k = mix(1.0 - f, f, vec2(o));
          float w = (k.x * k.y + 0.02) * exp(-abs(s.g - depth) / depth * 40.0);
          sum += s.r * w; all += w;
        }
        return mix(1.0, (sum + 1e-4) / all, uShadeSeen);
      }
      /** Whether something solid stands well before this point, all round it. A depth on a logarithmic scale keeps the card from leaving such points out by itself. */
      bool hidden(float depth) {
        if (uShadeSeen <= 0.0) return false;
        ivec2 at = ivec2(gl_FragCoord.xy) / 2, most = textureSize(uShade, 0) - 1; float limit = depth * 0.985;
        if (texelFetch(uShade, min(at, most), 0).g < 0.0) return true;
        for (int i = 0; i < 9; i++) {
          float d = texelFetch(uShade, clamp(at + ivec2(i % 3, i / 3) - 1, ivec2(0), most), 0).g;
          if (d <= 0.0 || d > limit) return false;
        }
        return true;
      }`)
    .replace('void main() {', 'void main() {\n  if (hidden(vViewPosition.z)) discard;')
    .replace('#include <aomap_fragment>', /* glsl */ `#include <aomap_fragment>
      {
        float shade = contactShade(vViewPosition.z);
        reflectedLight.indirectDiffuse *= shade;
        reflectedLight.indirectSpecular *= shade;
        reflectedLight.directDiffuse *= mix(1.0, shade, 0.35);
        reflectedLight.directSpecular *= mix(1.0, shade, 0.5);
      }`);
}

const QUAD = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** Draws which way each surface faces, and how far off it is. */
const SHAPE = new THREE.ShaderMaterial({
  vertexShader: /* glsl */ `
    #include <common>
    #include <logdepthbuf_pars_vertex>
    varying vec3 vAt;
    void main() {
      vec4 at = vec4(position, 1.0);
      #ifdef USE_INSTANCING
        at = instanceMatrix * at;
      #endif
      at = modelViewMatrix * at;
      vAt = at.xyz;
      gl_Position = projectionMatrix * at;
      #include <logdepthbuf_vertex>
    }`,
  fragmentShader: /* glsl */ `
    #include <common>
    #include <logdepthbuf_pars_fragment>
    varying vec3 vAt;
    void main() {
      #include <logdepthbuf_fragment>
      vec3 n = normalize(cross(dFdx(vAt), dFdy(vAt)));
      gl_FragColor = vec4(dot(n, vAt) > 0.0 ? -n : n, -vAt.z);
    }`,
  side: THREE.DoubleSide, blending: THREE.NoBlending,
});

/**
 * Looks from each point along a few lines on the screen for how high its surroundings rise on both sides, and from
 * that how much of the sky above the surface stays open (ground-truth ambient occlusion, Jimenez and others 2016).
 */
const SEARCH = /* glsl */ `
  varying vec2 vUv; uniform highp sampler2D uFrom; uniform vec2 uLens, uReach; uniform int uSlices, uSteps;
  vec3 place(vec2 uv, float depth) { return vec3((uv * 2.0 - 1.0) * uLens * depth, -depth); }
  void main() {
    vec4 here = texture2D(uFrom, vUv);
    if (here.a <= 0.0) { gl_FragColor = vec4(1.0, here.a, 0.0, 1.0); return; }
    vec2 size = vec2(textureSize(uFrom, 0));
    vec3 n = here.xyz, p = place(vUv, here.a), v = normalize(-p);
    // Start a hair above the surface.
    p += n * here.a * 0.0015;
    float reach = clamp(here.a * 0.09, uReach.x, uReach.y), across = reach / (here.a * uLens.y * 2.0) * size.y;
    // Sixteen different turns and starts, which the blur afterwards takes together again.
    ivec2 cell = ivec2(gl_FragCoord.xy) & 3; int k = (cell.x ^ cell.y) * 4 + cell.y;
    float turn = (float(k) + 0.5) / 16.0, start = fract(float(k) * 0.618034 + 0.31);
    float open = 0.0;
    if (across > 1.5) for (int s = 0; s < uSlices; s++) {
      float a = (float(s) + turn) * 3.14159265 / float(uSlices);
      vec2 way = vec2(cos(a), sin(a));
      vec3 dir = vec3(way, 0.0), axis = normalize(cross(dir, v)), flat_ = n - axis * dot(n, axis);
      float len = length(flat_), lean = dot(cross(v, flat_), axis);
      float bend = sign(lean) * acos(clamp(dot(flat_, v) / max(len, 1e-5), -1.0, 1.0));
      float arc = 0.0;
      for (int side = -1; side <= 1; side += 2) {
        float least = cos(bend + float(side) * 1.5707963), high = least;
        for (int i = 0; i < uSteps; i++) {
          float t = (float(i) + start) / float(uSteps);
          vec2 uv = vUv + way * float(side) * (1.0 + across * t * t) / size;
          if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) break;
          float d = texture2D(uFrom, uv).a;
          if (d <= 0.0) continue;
          vec3 to = place(uv, d) - p; float far = length(to);
          high = max(high, mix(least, dot(to / far, v), 1.0 - smoothstep(0.5, 1.0, far / reach)));
        }
        float h = bend + clamp(float(side) * acos(clamp(high, -1.0, 1.0)) - bend, -1.5707963, 1.5707963);
        arc += 0.25 * (cos(bend) + 2.0 * h * sin(bend) - cos(2.0 * h - bend));
      }
      open += len * arc;
    } else open = float(max(uSlices, 1));
    gl_FragColor = vec4(clamp(open / float(max(uSlices, 1)), 0.0, 1.0), here.a, 0.0, 1.0);
  }`;

/** Marks with a depth below zero what the cabin covers for certain: there it is solid at the point and all round it. */
const COVER = /* glsl */ `
  varying vec2 vUv; uniform highp sampler2D uFrom;
  void main() {
    ivec2 at = ivec2(gl_FragCoord.xy), most = textureSize(uFrom, 0) - 1;
    for (int i = 0; i < 9; i++) if (texelFetch(uFrom, clamp(at + ivec2(i % 3, i / 3) - 1, ivec2(0), most), 0).a <= 0.0) discard;
    gl_FragColor = vec4(0.0, 0.0, 0.0, -1.0);
  }`;

/** Takes the sixteen turns together, without mixing in what lies behind or before. */
const BLUR = /* glsl */ `
  varying vec2 vUv; uniform highp sampler2D uFrom;
  void main() {
    ivec2 at = ivec2(gl_FragCoord.xy), most = textureSize(uFrom, 0) - 1; float depth = texelFetch(uFrom, at, 0).g, sum = 0.0, all = 1e-4;
    for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
      vec2 s = texelFetch(uFrom, clamp(at + ivec2(x, y), ivec2(0), most), 0).rg;
      // Five by five, with the outermost rows at half weight, covers the pattern of four by four evenly.
      float w = (abs(x) == 2 ? 0.5 : 1.0) * (abs(y) == 2 ? 0.5 : 1.0) * exp(-abs(s.g - depth) / max(depth, 1e-6) * 30.0);
      sum += s.r * w; all += w;
    }
    gl_FragColor = vec4((sum + 1e-4) / all, depth, 0.0, 1.0);
  }`;

const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) => new THREE.ShaderMaterial({
  uniforms: { uFrom: { value: null }, ...uniforms }, vertexShader: QUAD, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending,
});

/** Contact shade for one view of what is near: soft darkness where things meet. */
export class ContactShade {
  private targets: THREE.WebGLRenderTarget[] = [];
  private seen = 0;
  private readonly search = pass(SEARCH, { uLens: { value: new THREE.Vector2() }, uReach: { value: new THREE.Vector2() }, uSlices: { value: 2 }, uSteps: { value: 4 } });
  private readonly blur = pass(BLUR, {});
  private readonly cover = pass(COVER, {});
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.search);
  private readonly page = new THREE.Scene().add(this.quad);
  private readonly flat = new THREE.Camera();
  private readonly possible: boolean;

  constructor(private readonly gl: THREE.WebGLRenderer) {
    this.possible = gl.extensions.has('EXT_color_buffer_float');
    this.quad.frustumCulled = false;
  }

  private fit(): THREE.WebGLRenderTarget[] {
    const size = this.gl.getDrawingBufferSize(new THREE.Vector2()), w = Math.ceil(size.x / 2), h = Math.ceil(size.y / 2);
    if (this.targets[0]?.width === w && this.targets[0].height === h) return this.targets;
    this.free();
    const options = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false } as const;
    return this.targets = [
      new THREE.WebGLRenderTarget(w, h, { ...options, type: THREE.FloatType }),
      ...[0, 1].map(() => new THREE.WebGLRenderTarget(w, h, { ...options, type: THREE.HalfFloatType, format: THREE.RGFormat, depthBuffer: false })),
    ];
  }

  free(): void {
    for (const t of this.targets) t.dispose();
    this.targets = [];
  }

  /**
   * Work it out for the solid things in a scene. `least` and `most` bound how far a corner's shade reaches, in the units
   * of the scene, and `strength` fades the whole of it. What lies behind the solid things of `over`, which was worked
   * out just before, is not drawn at all.
   */
  prepare(scene: THREE.Scene, camera: THREE.PerspectiveCamera, quality: Quality, least: number, most: number, strength = 1, over: ContactShade | null = null): void {
    this.seen = this.possible && quality.slices ? strength : 0;
    if (this.seen <= 0) return;
    const { gl, search, blur } = this, [shape, raw, done] = this.fit(), layers = camera.layers.mask, alpha = gl.getClearAlpha();
    gl.setRenderTarget(shape);
    gl.setClearAlpha(0);
    gl.clear();
    gl.setClearAlpha(alpha);
    camera.layers.set(SOLID);
    scene.overrideMaterial = SHAPE;
    gl.render(scene, camera);
    scene.overrideMaterial = null;
    camera.layers.mask = layers;
    if (over && over.seen > 0) {
      this.cover.uniforms.uFrom.value = over.targets[0].texture;
      this.quad.material = this.cover;
      gl.render(this.page, this.flat);
    }
    const m = camera.projectionMatrix.elements, u = search.uniforms;
    u.uFrom.value = shape.texture;
    u.uLens.value.set(1 / m[0], 1 / m[5]);
    u.uReach.value.set(least, most);
    u.uSlices.value = quality.slices;
    u.uSteps.value = quality.steps;
    blur.uniforms.uFrom.value = raw.texture;
    for (const [material, to] of [[search, raw], [blur, done]] as const) {
      this.quad.material = material;
      gl.setRenderTarget(to);
      gl.render(this.page, this.flat);
    }
    gl.setRenderTarget(null);
  }

  /** Whether there is anything near enough in this view. */
  get any(): boolean { return this.seen > 0; }

  /** How far off things are, in the green channel, if there is anything. */
  get depths(): THREE.Texture | null { return this.seen > 0 ? this.targets[2].texture : null; }

  /** Have the materials drawn next read this view's shade. */
  use(): void {
    SHADE.uShade.value = this.targets[2]?.texture ?? null;
    SHADE.uShadeSeen.value = this.targets.length ? this.seen : 0;
  }
}
