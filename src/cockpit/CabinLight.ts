import * as THREE from 'three';

/** Size of a cell of the occupancy grid, and of the longest triangle side that keeps its own light, in metres. */
const CELL = 0.028;
export const LONGEST = 0.2;
const MIN = new THREE.Vector3(-1.75, -1.4, -1.9), SIZE = new THREE.Vector3(3.5, 2.4, 3.1);
const NX = Math.ceil(SIZE.x / CELL), NY = Math.ceil(SIZE.y / CELL), NZ = Math.ceil(SIZE.z / CELL);
/** Things nearer than this darken a corner. */
const REACH = 0.3;

/** Evenly spread directions over a sphere. */
function directions(count: number): THREE.Vector3[] {
  return Array.from({ length: count }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / count, a = i * 2.399963, r = Math.sqrt(1 - y * y);
    return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
  });
}

export interface SunPatch {
  /** Share of the cabin's surface that sunlight reaches through the windows. */
  share: number;
  /** The middle of the lit part. */
  at: THREE.Vector3;
}

/**
 * Knows which way every part of the cabin can see out. Worked out once at start-up on a coarse
 * grid of the solid parts, it gives soft shade in corners, light from a planet that enters only
 * through the windows, and the glow of the patch that the Sun falls on.
 */
export class CabinLight {
  private readonly solid = new Uint8Array(NX * NY * NZ);
  /** Points spread over the surfaces, each with its normal, for finding the sunlit patch. */
  private readonly samples: number[] = [];

  constructor(geometries: THREE.BufferGeometry[]) {
    let area = 0;
    for (const g of geometries) {
      const p = g.attributes.position.array, n = g.attributes.normal.array;
      for (let i = 0; i < p.length; i += 9) {
        const ux = p[i + 3] - p[i], uy = p[i + 4] - p[i + 1], uz = p[i + 5] - p[i + 2];
        const vx = p[i + 6] - p[i], vy = p[i + 7] - p[i + 1], vz = p[i + 8] - p[i + 2];
        const steps = Math.ceil(Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz), Math.hypot(ux - vx, uy - vy, uz - vz)) / (CELL * 0.7));
        for (let a = 0; a <= steps; a++) for (let b = 0; b <= steps - a; b++) {
          const s = a / steps, t = b / steps;
          const k = this.cell(p[i] + ux * s + vx * t, p[i + 1] + uy * s + vy * t, p[i + 2] + uz * s + vz * t);
          if (k >= 0) this.solid[k] = 1;
        }
        area += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
        while (area > 0.045) {
          area -= 0.045;
          this.samples.push(p[i] + (ux + vx) / 3, p[i + 1] + (uy + vy) / 3, p[i + 2] + (uz + vz) / 3, n[i], n[i + 1], n[i + 2]);
        }
      }
    }
    for (const g of geometries) this.bake(g);
  }

  private cell(x: number, y: number, z: number): number {
    const i = Math.floor((x - MIN.x) / CELL), j = Math.floor((y - MIN.y) / CELL), k = Math.floor((z - MIN.z) / CELL);
    return i < 0 || j < 0 || k < 0 || i >= NX || j >= NY || k >= NZ ? -1 : (k * NY + j) * NX + i;
  }

  /** Distance to the first solid cell along a ray, or Infinity when it leaves through a window. */
  private march(x: number, y: number, z: number, d: THREE.Vector3): number {
    for (let t = CELL * 1.2; t < 4; t += CELL * (t < REACH ? 0.8 : 1)) {
      const k = this.cell(x + d.x * t, y + d.y * t, z + d.z * t);
      if (k < 0) return Infinity;
      if (this.solid[k]) return t;
    }
    return Infinity;
  }

  /** Adds `shade` (1 in the open, 0 in a deep corner) and `outlook` (which way the windows are) to every vertex. */
  bake(g: THREE.BufferGeometry): void {
    const rays = directions(72), p = g.attributes.position.array, n = g.attributes.normal.array, count = p.length / 3;
    const shade = new Float32Array(count), outlook = new Float32Array(count * 4);
    const known = new Map<string, number>();
    for (let i = 0; i < count; i++) {
      const nx = n[i * 3], ny = n[i * 3 + 1], nz = n[i * 3 + 2];
      const key = `${Math.round(p[i * 3] * 90)},${Math.round(p[i * 3 + 1] * 90)},${Math.round(p[i * 3 + 2] * 90)},${Math.round(nx * 3)},${Math.round(ny * 3)},${Math.round(nz * 3)}`;
      const same = known.get(key);
      if (same !== undefined) { shade[i] = shade[same]; outlook.copyWithin(i * 4, same * 4, same * 4 + 4); continue; }
      known.set(key, i);
      const x = p[i * 3] + nx * CELL * 0.9, y = p[i * 3 + 1] + ny * CELL * 0.9, z = p[i * 3 + 2] + nz * CELL * 0.9;
      let open = 0, weight = 0;
      for (const d of rays) {
        const facing = d.x * nx + d.y * ny + d.z * nz;
        if (facing < 0.08) continue;
        const t = this.march(x, y, z, d);
        weight += facing;
        open += facing * Math.min(1, t / REACH);
        if (t === Infinity) {
          outlook[i * 4] += 3 * d.x; outlook[i * 4 + 1] += 3 * d.y; outlook[i * 4 + 2] += 3 * d.z; outlook[i * 4 + 3] += 1;
        }
      }
      shade[i] = weight ? open / weight : 1;
      for (let k = 0; k < 4; k++) outlook[i * 4 + k] /= rays.length;
    }
    g.setAttribute('shade', new THREE.BufferAttribute(shade, 1));
    g.setAttribute('outlook', new THREE.BufferAttribute(outlook, 4));
  }

  /** What sunlight from `sun`, a direction in the cabin, falls on. */
  patch(sun: THREE.Vector3): SunPatch {
    const s = this.samples, at = new THREE.Vector3();
    let lit = 0;
    for (let i = 0; i < s.length; i += 6) {
      const facing = s[i + 3] * sun.x + s[i + 4] * sun.y + s[i + 5] * sun.z;
      // Outer faces of the hull see the Sun too, but the pilot never sees them.
      if (facing < 0.05 || s[i] * s[i + 3] + (s[i + 1] + 0.2) * s[i + 4] + (s[i + 2] + 0.2) * s[i + 5] > 0.2) continue;
      if (this.march(s[i] + s[i + 3] * CELL, s[i + 1] + s[i + 4] * CELL, s[i + 2] + s[i + 5] * CELL, sun) !== Infinity) continue;
      lit += facing;
      at.x += s[i] * facing; at.y += s[i + 1] * facing; at.z += s[i + 2] * facing;
    }
    if (lit) at.divideScalar(lit);
    return { share: lit / (s.length / 6), at };
  }
}

/** Splits long triangles, so that light worked out at their corners has enough detail. */
export function refine(g: THREE.BufferGeometry, longest = LONGEST): THREE.BufferGeometry {
  const names = ['position', 'normal', 'uv', 'color'] as const, sizes = [3, 3, 2, 3];
  const out: number[][] = names.map(() => []);
  const from = names.map((n) => g.attributes[n].array);
  type Corner = number[][];
  const read = (i: number): Corner => from.map((a, k) => Array.from(a.slice(i * sizes[k], (i + 1) * sizes[k])));
  const half = (a: Corner, b: Corner): Corner => a.map((v, k) => v.map((x, i) => (x + b[k][i]) / 2));
  const gap = (a: Corner, b: Corner) => Math.hypot(a[0][0] - b[0][0], a[0][1] - b[0][1], a[0][2] - b[0][2]);
  const emit = (a: Corner, b: Corner, c: Corner): void => {
    const ab = gap(a, b), bc = gap(b, c), ca = gap(c, a), most = Math.max(ab, bc, ca);
    if (most <= longest) { for (const v of [a, b, c]) v.forEach((x, k) => out[k].push(...x)); return; }
    if (most === ab) { const m = half(a, b); emit(a, m, c); emit(m, b, c); }
    else if (most === bc) { const m = half(b, c); emit(a, b, m); emit(a, m, c); }
    else { const m = half(c, a); emit(a, b, m); emit(m, b, c); }
  };
  for (let i = 0; i < g.attributes.position.count; i += 3) emit(read(i), read(i + 1), read(i + 2));
  const r = new THREE.BufferGeometry();
  names.forEach((n, k) => r.setAttribute(n, new THREE.Float32BufferAttribute(out[k], sizes[k])));
  return r;
}
