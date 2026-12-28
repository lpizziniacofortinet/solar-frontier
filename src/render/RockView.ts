import * as THREE from 'three';
import { TERRAIN } from '../data/terrain';
import type { CelestialBody } from '../sim/CelestialBody';
import { type Quat, type Vec3, conjugate, cross, normalize, rotate, sub, vec } from '../sim/math';
import type { Ephemeris } from '../sim/SolarSystem';
import { portSites, terrainHeight } from '../sim/Terrain';

/** Rocks are kept in a square of cells round the camera, in three sizes. Lengths in km. */
interface Layer { cell: number; across: number; range: number; least: number; most: number; detail: number }
const LAYERS: Layer[] = [
  { cell: 0.0026, across: 44, range: 0.056, least: 0.00008, most: 0.00034, detail: 0 },
  { cell: 0.0095, across: 34, range: 0.16, least: 0.0003, most: 0.0017, detail: 1 },
  { cell: 0.09, across: 24, range: 1.05, least: 0.0018, most: 0.0085, detail: 2 },
];
/** Stones per cell, and their colour. Worlds not listed here have none. */
const STONES: Record<string, { share: number; color: number }> = {
  mercury: { share: 0.75, color: 0x7d7268 }, moon: { share: 0.7, color: 0x8a8885 }, mars: { share: 0.8, color: 0x774a2e }, earth: { share: 0.22, color: 0x6a6860 },
  ceres: { share: 0.7, color: 0x6c6862 }, europa: { share: 0.3, color: 0xd0cbbf }, ganymede: { share: 0.55, color: 0x7d766b }, callisto: { share: 0.75, color: 0x5d5449 }, enceladus: { share: 0.4, color: 0xe8eef4 }, titan: { share: 0.45, color: 0x7a5a2e },
};
/** What lies about on a world. Made-up ones follow their kind of ground. */
function stonesOf(body: CelestialBody): { share: number; color: number } | null {
  const look = body.def.look;
  if (!look || !TERRAIN[body.id]) return STONES[body.id] ?? null;
  const share = { rock: 0.7, desert: 0.75, ocean: 0.2, ice: 0.35, lava: 0.8 }[look.style as string] ?? 0;
  const [a, b] = look.colors, t = look.style === 'ice' ? 0.8 : 0.45;
  return { share, color: look.style === 'ocean' ? 0x6a6860 : new THREE.Color(...a.map((v, i) => (v + (b[i] - v) * t) * 0.85) as [number, number, number]).getHex(THREE.LinearSRGBColorSpace) };
}
/** New stones placed in one frame, so that moving over fresh ground never holds a frame up. */
const PER_FRAME = 90;
/** Nothing is drawn above this height. */
const CEILING = 0.9;

/** Small repeatable random numbers for a cell. */
function chance(x: number, y: number, k: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(k + 1, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** A weathered boulder with flat breaks in it. */
export function boulder(detail: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, v = new THREE.Vector3();
  const cuts = Array.from({ length: 9 }, (_, i) => ({ n: new THREE.Vector3(chance(i, 1, 0) - 0.5, chance(i, 2, 0) - 0.4, chance(i, 3, 0) - 0.5).normalize(), at: 0.62 + 0.25 * chance(i, 4, 0) }));
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    for (const { n, at } of cuts) { const over = v.dot(n) - at; if (over > 0) v.addScaledVector(n, -over * 0.92); }
    v.multiplyScalar(1 + 0.05 * Math.sin(v.x * 9 + v.z * 7) * Math.cos(v.y * 8));
    p.setXYZ(i, v.x, v.y * 0.78 + 0.22, v.z);
  }
  g.computeVertexNormals();
  return g;
}

class RockLayer {
  readonly group = new THREE.Group();
  private readonly rocks: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private readonly shadows: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly keys: string[];
  private readonly origin = { x: 0, y: 0, z: 0 };
  private readonly eye = { value: new THREE.Vector3() };
  private world = '';

  constructor(private readonly layer: Layer) {
    const geometry = boulder(layer.detail);
    const count = layer.across ** 2;
    this.keys = new Array(count).fill('');
    const material = new THREE.MeshStandardMaterial({ roughness: 0.96, metalness: 0, flatShading: true });
    // Stones shrink away at the edge of their range, and the big ones make room for the ship.
    const fade = `float gone = smoothstep(${layer.range.toFixed(4)}, ${(layer.range * 0.72).toFixed(4)}, distance(instanceMatrix[3].xyz, uEye))${layer.range > 1 ? ' * smoothstep(0.018, 0.045, distance(instanceMatrix[3].xyz, uEye))' : ''}; transformed *= gone;`;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uEye = this.eye;
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform vec3 uEye;').replace('#include <begin_vertex>', `#include <begin_vertex>\n${fade}`);
    };
    material.customProgramCacheKey = () => `rock${layer.range}`;
    this.rocks = new THREE.InstancedMesh(geometry, material, count);
    this.rocks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    // Each shadow is the stone itself, flattened on to the ground along the sunlight.
    const flat = new THREE.InstancedBufferGeometry();
    flat.setAttribute('position', boulder(Math.min(1, layer.detail)).attributes.position);
    for (let i = 0; i < 4; i++) flat.setAttribute(`m${i}`, new THREE.InterleavedBufferAttribute(this.interleaved(), 4, i * 4));
    flat.instanceCount = count;
    this.shadows = new THREE.Mesh(flat, new THREE.ShaderMaterial({
      uniforms: { uEye: this.eye, uSun: { value: new THREE.Vector3(0, 1, 0) }, uDark: { value: 0.8 } },
      vertexShader: /* glsl */ `
        #include <common>
        #include <logdepthbuf_pars_vertex>
        attribute vec4 m0, m1, m2, m3; uniform vec3 uEye, uSun; varying float vSeen;
        void main() {
          mat4 instanceMatrix = mat4(m0, m1, m2, m3);
          vec3 transformed = position;
          ${fade}
          vec3 at = (instanceMatrix * vec4(transformed, 1.0)).xyz, up = normalize(m1.xyz + vec3(0.0, 1e-9, 0.0));
          float low = max(dot(uSun, up), 0.16), high = max(dot(at - m3.xyz, up), 0.0);
          at += (up - uSun / low) * high - up * high + up * length(m1.xyz) * 0.035;
          vSeen = smoothstep(0.02, 0.10, dot(uSun, up));
          gl_Position = projectionMatrix * modelViewMatrix * vec4(at, 1.0);
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: /* glsl */ `
        #include <common>
        #include <logdepthbuf_pars_fragment>
        varying float vSeen; uniform float uDark;
        void main() {
          #include <logdepthbuf_fragment>
          gl_FragColor = vec4(0.0, 0.0, 0.0, uDark * vSeen);
        }`,
      transparent: true, depthWrite: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    }));
    this.shadows.renderOrder = -1;
    this.group.add(this.rocks, this.shadows);
    this.rocks.frustumCulled = this.shadows.frustumCulled = false;
    this.rocks.receiveShadow = true;
  }

  /** The stones' own matrices, shared with their shadows. */
  private buffer: THREE.InstancedInterleavedBuffer | null = null;
  private interleaved(): THREE.InstancedInterleavedBuffer {
    if (!this.buffer) {
      this.buffer = new THREE.InstancedInterleavedBuffer(this.rocks.instanceMatrix.array as Float32Array, 16, 1);
      this.buffer.setUsage(THREE.DynamicDrawUsage);
    }
    return this.buffer;
  }

  /** Forget every stone, as their places no longer mean anything. */
  private clear(): void {
    this.keys.fill('');
    this.rocks.instanceMatrix.array.fill(0);
  }

  update(body: CelestialBody, at: Vec3, turn: Quat, sun: THREE.Vector3, sunSeen: number, air: number): void {
    const { cell, across, range, least, most } = this.layer;
    if (this.world !== body.id) { this.world = body.id; this.clear(); this.rocks.material.color.set(stonesOf(body)!.color); }
    // Work in a frame whose axes are the two flattest to walk along: cells are numbered on a cube round the world.
    const r = Math.hypot(at.x, at.y, at.z), up = { x: at.x / r, y: at.y / r, z: at.z / r };
    const { a, b, c } = axes(up);
    const span = body.radius, sign = Math.sign(up[c]) || 1;
    const u = (up[a] / Math.abs(up[c])) * span, v = (up[b] / Math.abs(up[c])) * span;
    const iu = Math.floor(u / cell), iv = Math.floor(v / cell), half = across / 2;
    if (Math.hypot(at.x - this.origin.x, at.y - this.origin.y, at.z - this.origin.z) > range * 3) { Object.assign(this.origin, at); this.clear(); }

    let budget = PER_FRAME, changed = false;
    const matrix = new THREE.Matrix4(), stone = stonesOf(body)!;
    // From the middle outwards, so that the nearest gaps are filled first.
    for (let ring = 0; ring < half && budget > 0; ring++) for (let y = -ring; y <= ring && budget > 0; y++) {
      for (let x = -ring; x <= ring && budget > 0; x += Math.abs(y) === ring ? 1 : Math.max(1, ring * 2)) {
        const cu = iu + x, cv = iv + y, slot = mod(cv, across) * across + mod(cu, across), key = `${c}${sign}:${cu}:${cv}`;
        if (this.keys[slot] === key) continue;
        this.keys[slot] = key;
        changed = true;
        matrix.makeScale(0, 0, 0);
        if (chance(cu, cv, 0) < stone.share) {
          budget--;
          const p = { x: 0, y: 0, z: 0 };
          p[a] = (cu + chance(cu, cv, 1)) * cell; p[b] = (cv + chance(cu, cv, 2)) * cell; p[c] = sign * span;
          this.place(matrix, body, normalize(p), least + (most - least) * chance(cu, cv, 3) ** 5, chance(cu, cv, 4) * 7, chance(cu, cv, 5));
        }
        this.rocks.setMatrixAt(slot, matrix);
      }
    }
    if (changed) { this.rocks.instanceMatrix.needsUpdate = true; this.buffer!.needsUpdate = true; }
    const from = sub(this.origin, at), here = rotate(turn, from);
    this.group.position.set(here.x, here.y, here.z);
    this.group.quaternion.set(turn.x, turn.y, turn.z, turn.w);
    this.eye.value.set(-from.x, -from.y, -from.z);
    this.shadows.material.uniforms.uSun.value.copy(sun);
    this.shadows.material.uniforms.uDark.value = (0.86 - 0.35 * air) * sunSeen;
  }

  private place(matrix: THREE.Matrix4, body: CelestialBody, dir: Vec3, size: number, yaw: number, squash: number): void {
    const height = terrainHeight(body.id, dir, body.radius);
    if (TERRAIN[body.id].sea && height < 0.004) return;
    if (portSites(body.id, body.radius).some((s) => Math.hypot(dir.x - s.dir.x, dir.y - s.dir.y, dir.z - s.dir.z) * body.radius < 1.1)) return;
    // The slope under the stone, from two more heights close by.
    const e = normalize(cross(Math.abs(dir.y) < 0.9 ? vec(0, 1, 0) : vec(1, 0, 0), dir)), n = cross(dir, e), step = Math.max(size, 0.002);
    const beside = (t: Vec3) => (terrainHeight(body.id, normalize({ x: dir.x + (t.x * step) / body.radius, y: dir.y + (t.y * step) / body.radius, z: dir.z + (t.z * step) / body.radius }), body.radius) - height) / step;
    const de = beside(e), dn = beside(n);
    const up = new THREE.Vector3(dir.x - e.x * de - n.x * dn, dir.y - e.y * de - n.y * dn, dir.z - e.z * de - n.z * dn).normalize();
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), up).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw));
    const r = body.radius + height;
    matrix.compose(new THREE.Vector3(dir.x * r - this.origin.x, dir.y * r - this.origin.y, dir.z * r - this.origin.z), turn,
      new THREE.Vector3(size * (0.8 + 0.5 * squash), size * (0.55 + 0.5 * (1 - squash)), size));
  }
}

type Axis = 'x' | 'y' | 'z';
/** The cube face a direction points at: its axis last, and the two along the face first. */
function axes(d: Vec3): { a: Axis; b: Axis; c: Axis } {
  const x = Math.abs(d.x), y = Math.abs(d.y), z = Math.abs(d.z);
  return y >= x && y >= z ? { a: 'x', b: 'z', c: 'y' } : x >= z ? { a: 'y', b: 'z', c: 'x' } : { a: 'x', b: 'y', c: 'z' };
}
const mod = (n: number, m: number): number => ((n % m) + m) % m;

/** Stones and boulders strewn over the ground near the ship. Scenery only: nothing collides with them. */
export class RockView {
  readonly group = new THREE.Group();
  private readonly layers: RockLayer[];

  constructor() {
    this.layers = LAYERS.map((l) => new RockLayer(l));
    this.group.add(...this.layers.map((l) => l.group));
    this.group.visible = false;
  }

  /** `body` is the world below, or null when the ship is too high to see its stones. */
  update(body: CelestialBody | null, eph: Ephemeris, turn: Quat | null, eye: Vec3, sun: Vec3, sunSeen: number): void {
    this.group.visible = false;
    if (!body || !turn || !stonesOf(body)) return;
    const back = conjugate(turn), at = rotate(back, sub(eye, eph.position[body.id])), r = Math.hypot(at.x, at.y, at.z);
    if (r - body.radius > CEILING + TERRAIN[body.id].relief) return;
    const high = r - body.radius - terrainHeight(body.id, { x: at.x / r, y: at.y / r, z: at.z / r }, body.radius);
    if (high > CEILING) return;
    this.group.visible = true;
    const s = rotate(back, sun), light = new THREE.Vector3(s.x, s.y, s.z);
    this.layers.forEach((l, i) => {
      l.group.visible = high < LAYERS[i].range;
      if (l.group.visible) l.update(body, at, turn, light, sunSeen, body.def.atmosphere?.[3] ?? 0);
    });
  }
}
