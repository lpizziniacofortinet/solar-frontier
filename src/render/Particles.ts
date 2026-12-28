import * as THREE from 'three';
import { LENS } from './Effects';
import { grain } from './grain';

/** The most there can be at once, at High. */
export const MOST = 2600;

interface Kind {
  /** Seconds it lasts, and how far that varies. */
  life: number; spread: number;
  /** How many times its first size it is at the end. */
  swell: number;
  /** Share of its speed that it loses in a second. */
  drag: number;
  /** Seconds of its own way that it is drawn out over. */
  streak: number;
  /** Light that it gives off, red, green and blue, and how much it hides of what is behind, `t` from 0 to 1 through its life. */
  look(t: number, out: number[]): void;
  /** Its colour in sunlight. */
  skin: [number, number, number];
}

/** What something hot gives off: white, then orange, then a dull red. */
const hot = (h: number, by: number, out: number[]): void => { out[0] = 5 * by * h ** 1.5; out[1] = 2.7 * by * h ** 2.6; out[2] = 1.5 * by * h ** 4.5; };

export const KINDS = {
  /** Gas from the main engines, still glowing: long thin threads of it. */
  exhaust: { life: 0.6, spread: 0.6, swell: 2.6, drag: 0, streak: 0.13, skin: [0, 0, 0], look: (t, o) => { const a = 0.075 * Math.min(1, t * 6) * (1 - t) ** 2; o[0] = 0.22 * a; o[1] = 0.5 * a; o[2] = 1.15 * a; o[3] = 0; } },
  /** Cold gas, from attitude jets and leaks. */
  gas: { life: 0.42, spread: 0.5, swell: 8, drag: 0, streak: 0, skin: [0.8, 0.86, 0.92], look: (t, o) => { o[0] = o[1] = o[2] = 0.004 * (1 - t); o[3] = 0.34 * (1 - t) ** 1.8; } },
  spark: { life: 1, spread: 0.8, swell: 0.5, drag: 0.25, streak: 0.028, skin: [0, 0, 0], look: (t, o) => { hot(1 - 0.72 * t, 1.5 * (1 - t) ** 0.7, o); o[3] = 0; } },
  /** Bits of hull that cool slowly. */
  ember: { life: 3.2, spread: 0.6, swell: 0.8, drag: 0, streak: 0.012, skin: [0, 0, 0], look: (t, o) => { hot(0.8 - 0.45 * t, 1 - t, o); o[3] = 0; } },
  fire: { life: 1.05, spread: 0.6, swell: 3.2, drag: 1.5, streak: 0, skin: [0.16, 0.14, 0.13], look: (t, o) => { hot(Math.max(0, 1 - 1.3 * t), 0.36 * (1 - t) ** 1.6, o); o[2] *= 0.35; o[3] = 0.72 * (1 - t) ** 1.2; } },
  smoke: { life: 3.4, spread: 0.5, swell: 4, drag: 0.7, streak: 0, skin: [0.2, 0.185, 0.17], look: (t, o) => { hot(Math.max(0, 0.5 - 2.5 * t), 0.12, o); o[3] = 0.34 * Math.min(1, t * 8) * (1 - t) ** 1.6; } },
  /** What a missile leaves behind. */
  trail: { life: 1.7, spread: 0.4, swell: 6, drag: 0.4, streak: 0, skin: [0.55, 0.54, 0.52], look: (t, o) => { hot(Math.max(0, 1 - 7 * t), 0.7, o); o[3] = 0.42 * (1 - t) ** 1.7; } },
  /** Rock that the mining laser turns to dust. */
  dust: { life: 2.6, spread: 0.5, swell: 6, drag: 0.5, streak: 0, skin: [0.42, 0.38, 0.33], look: (t, o) => { hot(Math.max(0, 0.6 - 5 * t), 0.5, o); o[3] = 0.3 * Math.min(1, t * 9) * (1 - t) ** 1.8; } },
} satisfies Record<string, Kind>;
export type Matter = keyof typeof KINDS;
const LIST: Kind[] = Object.values(KINDS) as Kind[], INDEX = Object.fromEntries(Object.keys(KINDS).map((k, i) => [k, i])) as Record<Matter, number>;

/** Floats for one of them on the graphics card: place, way, light and cover, size, seed, skin. */
const WIDE = 15;

export interface Spray {
  /** Metres from the pilot's ship, and metres a second against it. */
  at: THREE.Vector3; way?: THREE.Vector3;
  /** How many. A fraction is taken as a chance. */
  count: number;
  /** Across at first, metres. */
  size: number;
  /** Metres that they start apart, and speed that they fly apart with. */
  round?: number; fling?: number;
  /** Multiplier on how long they last. */
  life?: number;
}

/**
 * Gas, sparks, fire and dust. One cloud of them is one draw call: a square each, turned to the eye. They are moved here, in metres
 * round the pilot's ship, and stay behind when it speeds up. `unit` is what a metre is in the scene that shows them.
 */
export class Particles {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  /** The share of them that the level of detail allows, 0 to 1. */
  share = 1;
  count = 0;
  private readonly at = new Float32Array(MOST * 3);
  private readonly way = new Float32Array(MOST * 3);
  /** Age, life, size and seed. */
  private readonly own = new Float32Array(MOST * 4);
  private readonly kind = new Uint8Array(MOST);
  private readonly sent: THREE.InstancedInterleavedBuffer;
  private dt = 0;
  private next = 0;

  constructor(unit: number) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.sent = new THREE.InstancedInterleavedBuffer(new Float32Array(MOST * WIDE), WIDE);
    this.sent.setUsage(THREE.DynamicDrawUsage);
    for (const [name, size, offset] of [['iAt', 3, 0], ['iWay', 3, 3], ['iLook', 4, 6], ['iForm', 2, 10], ['iSkin', 3, 12]] as const) g.setAttribute(name, new THREE.InterleavedBufferAttribute(this.sent, size, offset));
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uLens: LENS, uUnit: { value: unit }, uGrain: { value: grain() }, uToSun: { value: new THREE.Vector3(0, 0, 1) }, uSun: { value: new THREE.Color(1, 1, 1) } },
      vertexShader: /* glsl */ `
        #include <common>
        #include <logdepthbuf_pars_vertex>
        attribute vec3 iAt, iWay, iSkin; attribute vec4 iLook; attribute vec2 iForm;
        uniform float uLens, uUnit;
        varying vec2 vAt; varying vec4 vLook; varying vec3 vSkin; varying float vSeed, vStreak;
        void main() {
          vec4 v = modelViewMatrix * vec4(iAt, 1.0);
          vec3 way = mat3(modelViewMatrix) * iWay;
          float far = max(-v.z, 1e-6), size = iForm.x * uUnit * 0.5, least = 0.8 * far / uLens, wide = max(size, least), thin = size / wide;
          vStreak = step(1e-9, dot(iWay, iWay));
          float l = length(way.xy);
          vec2 along = l > 1e-9 ? way.xy / l : vec2(1.0, 0.0);
          vec2 at = vStreak > 0.5 ? along * position.x * (wide + l * 0.5) + vec2(-along.y, along.x) * position.y * wide : position.xy * wide;
          v.xy += at;
          gl_Position = projectionMatrix * v;
          // Never quite gone when it is only a spark, and thin before the eye enters it.
          float seen = vStreak > 0.5 ? max(thin, 0.22) : thin * thin * smoothstep(size * 0.7, size * 3.0, far);
          vAt = position.xy; vLook = iLook * seen; vSkin = iSkin; vSeed = iForm.y;
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: /* glsl */ `
        #include <common>
        #include <logdepthbuf_pars_fragment>
        precision highp sampler3D;
        uniform sampler3D uGrain; uniform vec3 uToSun, uSun;
        varying vec2 vAt; varying vec4 vLook; varying vec3 vSkin; varying float vSeed, vStreak;
        void main() {
          #include <logdepthbuf_fragment>
          float r = length(vAt);
          if (r > 1.0) discard;
          if (vStreak > 0.5) {
            float a = exp(-vAt.y * vAt.y * 3.5) * (1.0 - vAt.x * vAt.x);
            gl_FragColor = vec4(linearToOutputTexel(vec4(vLook.rgb * a, 1.0)).rgb, 0.0);
            return;
          }
          // Uneven, and more so towards its edge, so that no two look alike and none is a disc.
          vec4 lump = texture(uGrain, vec3(vAt * 0.13 + vSeed * 7.3, vSeed * 3.1));
          float body = smoothstep(0.0, 0.85, 1.0 - r + (lump.a - 0.5) * 1.3 * r) * smoothstep(1.0, 0.7, r);
          vec3 n = normalize(vec3(vAt + (lump.rgb - 0.5).xy * 1.6, 0.35 + sqrt(1.0 - r * r)));
          float a = body * vLook.a;
          vec3 skin = vSkin * uSun * (0.10 + 0.9 * smoothstep(-0.5, 1.0, dot(n, uToSun)));
          gl_FragColor = vec4(linearToOutputTexel(vec4(vLook.rgb * body * (0.55 + 0.9 * lump.a), 1.0)).rgb + linearToOutputTexel(vec4(skin, 1.0)).rgb * a, a);
        }`,
      transparent: true, depthWrite: false, premultipliedAlpha: true,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.scale.setScalar(unit);
    this.mesh.visible = false;
  }

  get room(): number { return Math.floor(MOST * this.share); }

  clear(): void { this.count = 0; this.mesh.visible = false; }

  emit(matter: Matter, { at, way, count, size, round = 0, fling = 0, life = 1 }: Spray): void {
    const k = LIST[INDEX[matter]], many = Math.floor(count * this.share + Math.random()), { room } = this;
    for (let n = 0; n < many; n++) {
      // When there is no room, one of the others makes way.
      const i = this.count < room ? this.count++ : (this.next = (this.next + 7) % Math.max(1, room));
      // Somewhere in a ball, thicker towards the middle.
      const z = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, f = Math.sqrt(1 - z * z), x = f * Math.cos(a), y = f * Math.sin(a), far = Math.random() * round, fast = (0.15 + 0.85 * Math.random()) * fling;
      const vx = (way?.x ?? 0) + x * fast, vy = (way?.y ?? 0) + y * fast, vz = (way?.z ?? 0) + z * fast;
      // Let go at some moment of the last frame, so that a stream has no gaps.
      const gone = Math.random() * this.dt;
      this.at[i * 3] = at.x + x * far + vx * gone; this.at[i * 3 + 1] = at.y + y * far + vy * gone; this.at[i * 3 + 2] = at.z + z * far + vz * gone;
      this.way[i * 3] = vx; this.way[i * 3 + 1] = vy; this.way[i * 3 + 2] = vz;
      this.own[i * 4] = gone; this.own[i * 4 + 1] = k.life * life * (1 + (Math.random() - 0.5) * 2 * k.spread * 0.8); this.own[i * 4 + 2] = size * (0.7 + 0.6 * Math.random()); this.own[i * 4 + 3] = Math.random();
      this.kind[i] = INDEX[matter];
    }
  }

  /** Move on by `dt` seconds of the game. `gained` is the speed that the ship took up meanwhile, which these did not. */
  step(dt: number, gained: THREE.Vector3): void {
    this.dt = dt;
    const { at, way, own, kind } = this;
    if (this.count > this.room) this.count = this.room;
    for (let i = 0; i < this.count; i++) {
      own[i * 4] += dt;
      if (own[i * 4] >= own[i * 4 + 1]) {
        const last = --this.count;
        if (last !== i) { at.copyWithin(i * 3, last * 3, last * 3 + 3); way.copyWithin(i * 3, last * 3, last * 3 + 3); own.copyWithin(i * 4, last * 4, last * 4 + 4); kind[i] = kind[last]; }
        i--;
        continue;
      }
      const slow = Math.exp(-LIST[kind[i]].drag * dt);
      for (let j = i * 3, a = 0; a < 3; a++, j++) {
        way[j] = way[j] * slow - gained.getComponent(a);
        at[j] += way[j] * dt;
      }
    }
  }

  /** Hand them to the graphics card. `toSun` is in the view's own axes. */
  show(toSun: THREE.Vector3, sun: THREE.Color): void {
    const { at, way, own, kind, count, mesh } = this, out = this.sent.array as Float32Array, look = [0, 0, 0, 0];
    mesh.visible = count > 0;
    mesh.geometry.instanceCount = count;
    if (!count) return;
    for (let i = 0, o = 0; i < count; i++, o += WIDE) {
      const k = LIST[kind[i]], t = own[i * 4] / own[i * 4 + 1];
      k.look(t, look);
      for (let a = 0; a < 3; a++) { out[o + a] = at[i * 3 + a]; out[o + 3 + a] = way[i * 3 + a] * k.streak; out[o + 12 + a] = k.skin[a]; }
      for (let a = 0; a < 4; a++) out[o + 6 + a] = look[a];
      // Gas spreads fast at first and slower later.
      out[o + 10] = own[i * 4 + 2] * (1 + (k.swell - 1) * (1 - (1 - t) ** 1.7));
      out[o + 11] = own[i * 4 + 3];
    }
    this.sent.clearUpdateRanges();
    this.sent.addUpdateRange(0, count * WIDE);
    this.sent.needsUpdate = true;
    mesh.material.uniforms.uToSun.value.copy(toSun);
    mesh.material.uniforms.uSun.value.copy(sun);
  }
}
