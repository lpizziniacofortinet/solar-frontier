import * as THREE from 'three';
import type { Geometry, Vent } from './structures/Kit';

/** Pixels on the screen for one radian of view; the same for every effect in a frame. */
export const LENS = { value: 900 };

const VERTEX_HEAD = '#include <common>\n#include <logdepthbuf_pars_vertex>\nuniform float uLens, uTime;';
const FRAGMENT_HEAD = '#include <common>\n#include <logdepthbuf_pars_fragment>';
/** A soft uneven puff for a point sprite, turned by `spin`. */
const PUFF = /* glsl */ `
  float puff(vec2 at, float spin) {
    vec2 p = at * 2.0 - 1.0;
    p = mat2(cos(spin), sin(spin), -sin(spin), cos(spin)) * p;
    float r = length(p) + 0.16 * sin(p.x * 5.0 + spin * 3.0) + 0.13 * sin(p.y * 6.0 + p.x * 3.0 + spin);
    return pow(1.0 - smoothstep(0.0, 1.0, r), 1.5) * smoothstep(1.0, 0.75, length(p));
  }`;

const points = (attributes: Record<string, [number[], number]>, material: THREE.ShaderMaterial): THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> => {
  const g = new THREE.BufferGeometry();
  for (const [name, [list, size]] of Object.entries(attributes)) g.setAttribute(name, new THREE.Float32BufferAttribute(list, size));
  const p = new THREE.Points(g, material);
  p.frustumCulled = false;
  return p;
};

const STROBE = new THREE.Color(1, 0.16, 0.1), FLASH = new THREE.Color(0.9, 0.95, 1);

/**
 * Warning lights on the outermost points of a structure, found from its own shape: a slow red
 * light on each, with a quick white double flash on every other one.
 */
export function strobes(geometry: Geometry, standing: boolean): THREE.Points | null {
  const tips = new Map<string, THREE.Vector3>(), reach = new Map<string, number>();
  const offer = (key: string, value: number, x: number, y: number, z: number) => {
    if (value > (reach.get(key) ?? -Infinity)) { reach.set(key, value); tips.set(key, new THREE.Vector3(x, y, z)); }
  };
  for (const [part, g] of Object.entries(geometry)) {
    if (part === 'soot') continue;
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i += 3) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      // On the ground whatever is tall gets a light; in space, whatever reaches out.
      if (standing) { if (y > 40) offer(`${Math.round(x / 110)},${Math.round(z / 110)}`, y, x, y, z); }
      else {
        const a = Math.floor(((Math.atan2(z, x) / Math.PI + 1) / 2) * 6);
        offer(`out ${a}`, Math.hypot(x, z), x, y, z); offer('top', y, x, y, z); offer('foot', -y, x, y, z);
      }
    }
  }
  if (!tips.size) return null;
  const position: number[] = [], tint: number[] = [], beat: number[] = [];
  [...tips.values()].forEach((t, i) => {
    position.push(t.x * 1.002, t.y + (standing ? 1 : 0), t.z * 1.002);
    const white = i % 2 === 1;
    tint.push(...(white ? FLASH : STROBE).toArray());
    beat.push(white ? 1.5 : 2.2, (i * 0.37) % 1, white ? 1 : 0);
  });
  return points({ position: [position, 3], tint: [tint, 3], beat: [beat, 3] }, new THREE.ShaderMaterial({
    uniforms: { uLens: LENS, uTime: TIME },
    vertexShader: `${VERTEX_HEAD}
      attribute vec3 tint, beat; varying vec3 vTint;
      void main() {
        float t = fract(uTime / beat.x + beat.y);
        float on = beat.z > 0.5 ? step(t, 0.045) + step(0.11, t) * step(t, 0.155) : smoothstep(0.0, 0.12, t) * smoothstep(0.55, 0.25, t);
        vTint = tint * on * (beat.z > 0.5 ? 9.0 : 5.0);
        vec4 v = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * v;
        float px = 0.0055 * uLens / max(-v.z, 1e-5);
        gl_PointSize = on > 0.01 ? clamp(px, 2.5, 64.0) : 0.0;
        // Fainter once it is as small as it gets, but never quite gone.
        vTint *= clamp(px / 2.5, 0.12, 1.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `${FRAGMENT_HEAD}
      varying vec3 vTint;
      void main() {
        #include <logdepthbuf_fragment>
        float r = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(vTint * (exp(-r * r * 9.0) + 0.10 * exp(-r * r * 2.5)) * smoothstep(1.0, 0.7, r), 1.0);
        #include <colorspace_fragment>
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
}

/** Seconds, shared by whatever moves by itself. */
export const TIME = { value: 0 };

/** Steam and vapour, and the flame of a flare. `light` is the light on the steam, in the place's own day. */
export function plumes(vents: Vent[], light: { value: THREE.Color }): THREE.Points[] {
  const made: THREE.Points[] = [];
  for (const fire of [false, true]) {
    const list = vents.filter((v) => (v.kind === 'fire') === fire);
    if (!list.length) continue;
    const position: number[] = [], drift: number[] = [], puff: number[] = [];
    for (const v of list) {
      const count = fire ? 46 : 34;
      for (let i = 0; i < count; i++) {
        position.push(...v.at);
        drift.push(v.rise[0], v.rise[1], v.rise[2]);
        puff.push((i + 0.5 * Math.sin(i * 9.1)) / count, v.size, v.life, v.kind === 'jet' ? 1 : 0);
      }
    }
    made.push(points({ position: [position, 3], drift: [drift, 3], puff: [puff, 4] }, new THREE.ShaderMaterial({
      uniforms: { uLens: LENS, uTime: TIME, uLight: light },
      vertexShader: `${VERTEX_HEAD}
        attribute vec3 drift; attribute vec4 puff; varying float vAge, vSpin, vThin;
        void main() {
          float age = fract(uTime / puff.z + puff.x), turn = puff.x * 91.0 + floor(uTime / puff.z + puff.x) * 7.7;
          vec3 at = position + drift * puff.z * (puff.w > 0.5 ? age : ${fire ? 'age' : '1.0 - pow(1.0 - age, 1.6)'});
          vec3 stray = vec3(sin(turn + age * 4.0), 0.4 * sin(turn * 1.7 + age * 3.0), cos(turn * 1.3 + age * 5.0));
          at += stray * puff.y * age * (${fire ? '0.55' : 'puff.w > 0.5 ? 1.6 : 1.1'});
          float size = puff.y * ${fire ? '(0.7 + 1.1 * age) * (1.0 - 0.75 * age * age)' : '(0.6 + 2.6 * age)'};
          vec4 v = modelViewMatrix * vec4(at, 1.0);
          gl_Position = projectionMatrix * v;
          float px = size * 0.002 * uLens / max(-v.z, 1e-5);
          gl_PointSize = clamp(px, 1.0, 420.0);
          vAge = age; vSpin = turn; vThin = min(px, 1.0) * smoothstep(0.6, 2.0, -v.z / (size * 0.001));
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `${FRAGMENT_HEAD}
        uniform vec3 uLight; varying float vAge, vSpin, vThin;
        ${PUFF}
        void main() {
          #include <logdepthbuf_fragment>
          float a = puff(gl_PointCoord, vSpin) * vThin;
          ${fire ? `vec3 c = mix(vec3(3.4, 1.9, 0.7), vec3(1.6, 0.30, 0.05), smoothstep(0.05, 0.7, vAge)) * a * (1.0 - vAge) * 0.9;
          gl_FragColor = vec4(c, 1.0);`
    : `a *= 0.34 * smoothstep(0.0, 0.08, vAge) * pow(1.0 - vAge, 1.3);
          gl_FragColor = vec4(uLight * (0.75 + 0.35 * (1.0 - gl_PointCoord.y)), a);`}
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, blending: fire ? THREE.AdditiveBlending : THREE.NormalBlending,
    })));
  }
  return made;
}

const GRAINS = 320;

/**
 * Dust that the engines blow off the ground just before landing. Without air it shoots out flat
 * and straight; with air it billows and hangs. In metres, with the ship at the origin.
 */
export class LandingDust {
  readonly mesh: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private strength = 0;

  constructor() {
    const seeds: number[] = [];
    for (let i = 0; i < GRAINS; i++) seeds.push((i * 0.618034) % 1, (i * 0.754878) % 1, (i * 0.569840) % 1);
    this.mesh = points({ position: [seeds, 3] }, new THREE.ShaderMaterial({
      uniforms: { uLens: LENS, uTime: TIME, uStrength: { value: 0 }, uAir: { value: 0 }, uColor: { value: new THREE.Color() } },
      vertexShader: `${VERTEX_HEAD}
        uniform float uStrength, uAir; varying float vFade, vSpin, vShade;
        void main() {
          float life = mix(1.5, 3.4, uAir) * (0.7 + 0.6 * position.z), age = fract(uTime / life + position.y);
          float a = position.x * PI2 + floor(uTime / life + position.y) * 2.4;
          float far = 5.0 + mix(120.0 * age, 62.0 * (1.0 - pow(1.0 - age, 2.4)), uAir) * (0.6 + 0.7 * position.z);
          float high = mix(0.8 + far * 0.045 * position.z, 1.5 + (2.0 + 13.0 * position.z) * age, uAir);
          float size = mix(5.0 + 13.0 * age, 9.0 + 24.0 * age, uAir);
          vec4 v = modelViewMatrix * vec4(cos(a) * far, high, sin(a) * far, 1.0);
          gl_Position = projectionMatrix * v;
          gl_PointSize = clamp(size * uLens / max(-v.z, 0.1), 1.0, 520.0);
          // Puffs thin out before the eye enters them.
          vFade = uStrength * smoothstep(0.0, 0.1, age) * pow(1.0 - age, 1.4) * smoothstep(size * 0.4, size * 1.8, -v.z) * mix(0.95, 1.0, uAir);
          vSpin = position.x * 40.0 + age * uAir * 1.5; vShade = 0.75 + 0.5 * position.z;
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `${FRAGMENT_HEAD}
        uniform vec3 uColor; varying float vFade, vSpin, vShade;
        ${PUFF}
        void main() {
          #include <logdepthbuf_fragment>
          gl_FragColor = vec4(uColor * vShade, puff(gl_PointCoord, vSpin) * vFade);
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false,
    }));
    this.mesh.visible = false;
  }

  /** `height` is metres from the hull to the ground, `loose` how much dust lies there, and `power` whether the engines hold the ship up. */
  update(height: number, loose: number, power: number, up: THREE.Vector3, air: number, color: THREE.Color, dt: number): void {
    const near = Math.max(0, Math.min(1, (80 - height) / 50));
    this.strength += (near * near * loose * power - this.strength) * (1 - Math.exp(-dt * (power ? 3 : 1.2)));
    this.mesh.visible = this.strength > 0.01;
    if (!this.mesh.visible) return;
    this.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
    this.mesh.position.copy(up).multiplyScalar(-height);
    const u = this.mesh.material.uniforms;
    u.uStrength.value = this.strength;
    u.uAir.value = air;
    u.uColor.value.copy(color);
  }
}
