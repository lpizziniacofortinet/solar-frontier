import { EARTH_LAND } from '../data/earthLand';
import { FOREIGN, STATIONS } from '../data/stations';
import { TERRAIN } from '../data/terrain';
import { DEG } from './constants';
import { findLandWith } from './Sector';
import { hash as chance } from './random';
import { type Vec3, clamp, dot, scale, vec } from './math';

/**
 * Height of the ground, as a pure function of place. The graphics card works out the same
 * function in render/terrainShader.ts; any change here has to be made there too.
 */

/** Level ground round a port, km: fully level inside, untouched outside. */
export const PORT_LEVEL = 0.75;
export const PORT_EDGE = 2.6;

// --- Noise, matching render/glsl.ts ------------------------------------------

function pcg(v: number): number {
  const s = (Math.imul(v, 747796405) + 2891336453) >>> 0;
  const w = Math.imul(((s >>> ((s >>> 28) + 4)) ^ s) >>> 0, 277803737) >>> 0;
  return ((w >>> 22) ^ w) >>> 0;
}
const cell = (x: number, y: number, z: number): number => pcg(x + pcg(y + pcg(z)));
const hash = (x: number, y: number, z: number): number => cell(x, y, z) / 4294967296;

const fade = (f: number): number => f * f * f * (f * (f * 6 - 15) + 10);
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const smoothstep = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

function noise(p: Vec3): number {
  const x = Math.floor(p.x), y = Math.floor(p.y), z = Math.floor(p.z);
  const u = fade(p.x - x), v = fade(p.y - y), w = fade(p.z - z);
  const row = (dy: number, dz: number) => mix(hash(x, y + dy, z + dz), hash(x + 1, y + dy, z + dz), u);
  return mix(mix(row(0, 0), row(1, 0), v), mix(row(0, 1), row(1, 1), v), w);
}

/** One turn and step up in frequency between octaves. */
const finer = (p: Vec3): Vec3 => vec(
  (-0.8 * p.y - 0.6 * p.z) * 2.03 + 7.1,
  (0.8 * p.x + 0.36 * p.y - 0.48 * p.z) * 2.03 + 7.1,
  (0.6 * p.x - 0.48 * p.y + 0.64 * p.z) * 2.03 + 7.1,
);

/** Bowls and rims. Each crater lies in one cell and reaches no further than half a cell. */
function craters(p: Vec3): number {
  const x0 = Math.floor(p.x - 0.5), y0 = Math.floor(p.y - 0.5), z0 = Math.floor(p.z - 0.5);
  let sum = 0;
  for (let i = 0; i < 8; i++) {
    const x = x0 + (i & 1), y = y0 + ((i >> 1) & 1), z = z0 + (i >> 2);
    const a = cell(x, y, z), b = pcg(a), c = pcg(b), e = pcg(c);
    const size = e / 4294967296;
    const radius = 0.08 + 0.27 * size * size;
    const d = Math.hypot(p.x - x - a / 4294967296, p.y - y - b / 4294967296, p.z - z - c / 4294967296) / radius;
    if (d > 1.9) continue;
    sum += radius * ((d < 1 ? d * d - 1 : 0) + 0.32 * Math.exp(-(((d - 1) * 3.4) ** 2)));
  }
  return sum;
}

// --- Earth's land -------------------------------------------------------------

export const LAND_WIDTH = 1024;
export const LAND_HEIGHT = 512;
const fields = new Map<string, Uint8Array>();

/** The land of a world with seas: from the real coastlines for Earth, and made up for others. */
export function landField(id: string): Uint8Array {
  let field = fields.get(id);
  if (!field) fields.set(id, field = id === 'earth' ? earthLand() : madeUpLand(id));
  return field;
}

/** Continents out of noise, worked out on every second point. */
function madeUpLand(id: string): Uint8Array {
  const w = LAND_WIDTH / 2, h = LAND_HEIGHT / 2, coarse = new Float32Array(w * h), shift = 20 + chance(id) * 400, sorted = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dir = directionAt(((y + 0.5) / h) * 180 - 90, ((x + 0.5) / w) * 360 - 180);
    let q = vec(dir.x * 1.5 + shift, dir.y * 1.5 + shift, dir.z * 1.5 + shift), sum = 0, amp = 0.5;
    for (let i = 0; i < 5; i++) { sum += amp * noise(q); q = finer(q); amp *= 0.55; }
    coarse[y * w + x] = sum;
  }
  sorted.set(coarse);
  sorted.sort();
  // Between a quarter and a half of it is land.
  const coast = sorted[Math.floor(sorted.length * (0.5 + 0.25 * chance(`${id}.sea`)))], out = new Uint8Array(LAND_WIDTH * LAND_HEIGHT);
  const at = (x: number, y: number) => coarse[clamp(y, 0, h - 1) * w + ((x % w) + w) % w];
  for (let y = 0; y < LAND_HEIGHT; y++) for (let x = 0; x < LAND_WIDTH; x++) {
    const u = x / 2 - 0.25, v = y / 2 - 0.25, i = Math.floor(u), j = Math.floor(v);
    out[y * LAND_WIDTH + x] = Math.round(255 * smoothstep(-0.05, 0.05, mix(mix(at(i, j), at(i + 1, j), u - i), mix(at(i, j + 1), at(i + 1, j + 1), u - i), v - j) - coast));
  }
  return out;
}

/** Share of land around each point: 0 far out at sea, 255 well inland. South row first. */
function earthLand(): Uint8Array {
  const w = LAND_WIDTH, h = LAND_HEIGHT;
  let grid = new Float32Array(w * h);
  const rings = EARTH_LAND.map((r) => r.split(',').map((n) => Number(n) / 2));
  for (let row = 0; row < h; row++) {
    const lat = ((row + 0.5) / h) * 180 - 90;
    const crossings: [number, number][] = [];
    for (const r of rings) {
      for (let i = 0; i < r.length; i += 2) {
        const j = (i + 2) % r.length;
        const [x1, y1, x2, y2] = [r[i], r[i + 1], r[j], r[j + 1]];
        if ((y1 <= lat) === (y2 <= lat)) continue;
        crossings.push([x1 + ((lat - y1) / (y2 - y1)) * (x2 - x1), y1 < y2 ? 1 : -1]);
      }
    }
    crossings.sort((a, b) => a[0] - b[0]);
    let winding = 0;
    for (let i = 0; i < crossings.length - 1; i++) {
      winding += crossings[i][1];
      if (!winding) continue;
      const from = Math.ceil(((crossings[i][0] + 180) / 360) * w - 0.5), to = Math.floor(((crossings[i + 1][0] + 180) / 360) * w - 0.5);
      for (let x = from; x <= to; x++) grid[row * w + ((x % w) + w) % w] = 1;
    }
  }
  for (const [dx, dy] of [[1, 0], [0, 1], [1, 0], [0, 1]]) {
    const next = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = -1; k <= 1; k++) sum += grid[clamp(y + k * dy, 0, h - 1) * w + (x + k * dx + w) % w];
      next[y * w + x] = sum / 3;
    }
    grid = next;
  }
  return Uint8Array.from(grid, (v) => Math.round(v * 255));
}

/** 0 to 1. The coast is about 0.5. */
export function landAt(id: string, dir: Vec3): number {
  const field = landField(id);
  const u = (Math.atan2(-dir.z, dir.x) / (2 * Math.PI) + 0.5) * LAND_WIDTH - 0.5;
  const v = clamp((Math.asin(clamp(dir.y, -1, 1)) / Math.PI + 0.5) * LAND_HEIGHT - 0.5, 0, LAND_HEIGHT - 1.001);
  const x = Math.floor(u), y = Math.floor(v);
  const at = (i: number, j: number) => field[(y + j) * LAND_WIDTH + (((x + i) % LAND_WIDTH) + LAND_WIDTH) % LAND_WIDTH];
  return mix(mix(at(0, 0), at(1, 0), u - x), mix(at(0, 1), at(1, 1), u - x), v - y) / 255;
}

// --- Height -------------------------------------------------------------------

/** Unit vector in a body's own axes for a latitude and longitude in degrees. */
export const directionAt = (lat: number, lon: number): Vec3 =>
  vec(Math.cos(lat * DEG) * Math.cos(lon * DEG), Math.sin(lat * DEG), -Math.cos(lat * DEG) * Math.sin(lon * DEG));

/** Height before ports are levelled, for a point `p` in km from the centre. */
function naturalHeight(id: string, dir: Vec3, radius: number): number {
  const t = TERRAIN[id];
  const p = scale(dir, radius);
  let q = vec(p.x / t.region + 11.3, p.y / t.region + 11.3, p.z / t.region + 11.3);
  let broad = 0, amp = 0.5;
  for (let i = 0; i < 3; i++) { broad += amp * noise(q); q = finer(q); amp *= 0.5; }
  q = vec(p.x / t.hills + 3.7, p.y / t.hills + 3.7, p.z / t.hills + 3.7);
  let ridge = 0;
  amp = 0.5;
  for (let i = 0; i < 8; i++) { ridge += amp * (1 - Math.abs(noise(q) * 2 - 1)); q = finer(q); amp *= 0.5; }
  let h = t.relief * (0.12 * ridge + smoothstep(0.40, 0.60, broad / 0.875) * ridge * ridge);
  if (t.sea) h *= smoothstep(0.55, 0.9, landAt(id, dir));
  if (t.craters > 0) {
    const c = t.craterSize;
    const bowls = craters(vec(p.x / c + 5.1, p.y / c + 5.1, p.z / c + 5.1)) * c
      + craters(vec((p.x * 4.7) / c + 9.3, (p.y * 4.7) / c + 9.3, (p.z * 4.7) / c + 9.3)) * (c / 4.7);
    h += t.craters * (0.05 * c + 0.22 * bowls);
  }
  return Math.max(0, h);
}

export interface PortSite { id: string; dir: Vec3; height: number }
const sites = new Map<string, PortSite[]>();

/** Ports on a world, with the height of the ground they stand on. */
export function portSites(worldId: string, radius: number): PortSite[] {
  let list = sites.get(worldId);
  if (!list) {
    list = [...STATIONS, ...FOREIGN.values()].filter((s) => s.body.site && s.body.parent === worldId).map((s) => {
      const dir = directionAt(...s.body.site!);
      return { id: s.body.id, dir, height: Math.max(0.03, naturalHeight(worldId, dir, radius)) };
    });
    sites.set(worldId, list);
  }
  return list;
}

/** Height of the ground above the body's radius, km, in a direction given in the body's own axes. */
export function terrainHeight(worldId: string, dir: Vec3, radius: number): number {
  let h = naturalHeight(worldId, dir, radius);
  for (const s of portSites(worldId, radius)) {
    if (dot(s.dir, dir) < 0.9) continue;
    const d = Math.hypot(dir.x - s.dir.x, dir.y - s.dir.y, dir.z - s.dir.z) * radius;
    if (d < PORT_EDGE) h = mix(s.height, h, smoothstep(PORT_LEVEL, PORT_EDGE, d));
  }
  return h;
}

export const isSolid = (id: string): boolean => id in TERRAIN;

findLandWith((id, lat, lon) => landAt(id, directionAt(lat, lon)) > 0.85);
