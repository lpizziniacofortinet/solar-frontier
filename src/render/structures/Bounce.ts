import * as THREE from 'three';
import type { Geometry } from './Kit';
import { CUT_PARTS } from '../cutouts';

/** What gives off light, and how strongly for its area. */
const SOURCES: Record<string, number> = { light: 1, guide: 0.8, hot: 2.4 };
/** Finishes that are neither walls nor lamps. */
const IGNORED = new Set(['soot', ...CUT_PARTS]);

export interface Lamp { at: [number, number, number]; color: THREE.Color; power: number }

export interface Bounce { texture: THREE.Data3DTexture; low: THREE.Vector3; size: THREE.Vector3; cell: number }

/**
 * Works out, on a coarse grid round a structure, how much lamplight reaches each place (rgb) and
 * how closed in it is (alpha). Shaders read it to light walls near windows and to darken corners.
 * It is a generator, so that the work can be spread over many frames: each step takes a few
 * milliseconds.
 */
export function* bounce(geometry: Geometry, glow: Record<string, THREE.Color>, lamps: Lamp[] = []): Generator<void, Bounce | null> {
  const box = new THREE.Box3();
  for (const g of Object.values(geometry)) { g.computeBoundingBox(); box.union(g.boundingBox!); }
  if (box.isEmpty()) return null;
  const extent = box.getSize(new THREE.Vector3());
  const cell = Math.max(3.5, Math.cbrt((extent.x + 40) * (extent.y + 40) * (extent.z + 40) / 420_000));
  box.expandByScalar(cell * 3);
  const low = box.min, [nx, ny, nz] = box.getSize(new THREE.Vector3()).toArray().map((d) => Math.ceil(d / cell)), n = nx * ny * nz;
  const fields: Float32Array[] = [0, 1, 2, 3].map(() => new Float32Array(n));
  const index = (x: number, y: number, z: number) =>
    (Math.min(nz - 1, Math.max(0, Math.floor((z - low.z) / cell))) * ny + Math.min(ny - 1, Math.max(0, Math.floor((y - low.y) / cell)))) * nx
      + Math.min(nx - 1, Math.max(0, Math.floor((x - low.x) / cell)));

  const a = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3(), cross = new THREE.Vector3();
  let work = 0;
  for (const [part, g] of Object.entries(geometry)) {
    if (IGNORED.has(part)) continue;
    const p = g.attributes.position as THREE.BufferAttribute, power = SOURCES[part] ?? 0, tint = glow[part];
    for (let i = 0; i < p.count; i += 3) {
      a.fromBufferAttribute(p, i);
      u.fromBufferAttribute(p, i + 1).sub(a);
      v.fromBufferAttribute(p, i + 2).sub(a);
      const area = cross.crossVectors(u, v).length() / 2;
      const steps = Math.min(60, Math.max(1, Math.ceil(Math.max(u.length(), v.length(), u.distanceTo(v)) / (cell * 0.8))));
      const share = area / (steps * steps) / (cell * cell);
      // The middles of the small triangles that this one divides into.
      for (let r = 0; r < steps; r++) for (let c = 0; c < steps - r; c++) for (let half = 0; half < (c < steps - r - 1 ? 2 : 1); half++) {
        const s = (r + (half ? 2 : 1) / 3) / steps, t = (c + (half ? 2 : 1) / 3) / steps;
        const k = index(a.x + u.x * s + v.x * t, a.y + u.y * s + v.y * t, a.z + u.z * s + v.z * t);
        if (power) { fields[0][k] += tint.r * share * power; fields[1][k] += tint.g * share * power; fields[2][k] += tint.b * share * power; }
        else fields[3][k] = Math.min(1, fields[3][k] + share * 0.75);
        work++;
      }
      if (work > 25_000) { work = 0; yield; }
    }
  }
  for (const { at, color, power } of lamps) {
    // Spread round, or the coarse grid would show in the pool of light below.
    for (let dx = -3; dx <= 3; dx++) for (let dy = -3; dy <= 3; dy++) for (let dz = -3; dz <= 3; dz++) {
      const share = (power * Math.exp(-(dx * dx + dy * dy + dz * dz) / 3)) / 29, k = index(at[0] + dx * cell, at[1] + dy * cell, at[2] + dz * cell);
      fields[0][k] += color.r * share; fields[1][k] += color.g * share; fields[2][k] += color.b * share;
    }
  }
  yield;

  /** A running average over 2r+1 cells along one axis. */
  const blur = (from: Float32Array, r: number, axis: number): Float32Array => {
    const to = new Float32Array(n), length = [nx, ny, nz][axis], step = [1, nx, nx * ny][axis];
    const [m1, s1, m2, s2] = axis === 0 ? [ny, nx, nz, nx * ny] : axis === 1 ? [nx, 1, nz, nx * ny] : [nx, 1, ny, nx];
    for (let i = 0; i < m1; i++) for (let j = 0; j < m2; j++) {
      const start = i * s1 + j * s2;
      let sum = 0;
      for (let k = 0; k < Math.min(r, length); k++) sum += from[start + k * step];
      for (let k = 0; k < length; k++) {
        if (k + r < length) sum += from[start + (k + r) * step];
        if (k - r - 1 >= 0) sum -= from[start + (k - r - 1) * step];
        to[start + k * step] = Math.max(0, sum / (2 * r + 1));
      }
    }
    return to;
  };
  // Light falls off quickly at first and then slowly, so a narrow and a wide blur are added.
  for (let c = 0; c < 4; c++) {
    let tight: Float32Array = fields[c];
    for (let axis = 0; axis < 3; axis++) { tight = blur(tight, 1, axis); yield; }
    let wide: Float32Array = tight;
    for (let axis = 0; axis < 3; axis++) { wide = blur(wide, c === 3 ? 2 : 4, axis); yield; }
    const [near, far] = c === 3 ? [0.6, 0.5] : [1.1, 2.6];
    for (let i = 0; i < n; i++) fields[c][i] = tight[i] * near + wide[i] * far;
    yield;
  }
  const data = new Uint8Array(n * 4);
  // Square roots, because eight bits are few for dim light.
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.min(255, Math.sqrt(fields[c][i]) * 255);
    data[i * 4 + 3] = Math.min(255, fields[3][i] * 255);
  }
  const texture = new THREE.Data3DTexture(data, nx, ny, nz);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return { texture, low: low.clone(), size: new THREE.Vector3(nx, ny, nz).multiplyScalar(cell), cell };
}
