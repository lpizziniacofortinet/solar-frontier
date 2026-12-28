import { type Vec3, length, normalize, vec } from './math';
import { hash } from './random';

/**
 * The shapes that asteroids come in. Each is a height over every direction of a unit ball, so one sum gives both
 * the picture and the surface that a ship can touch.
 */

type Form = 'potato' | 'twin' | 'top' | 'shard' | 'battered';
const FORMS: readonly Form[] = ['potato', 'battered', 'twin', 'shard', 'top', 'potato', 'shard', 'battered'];
export const SHAPES = FORMS.length;

/** No shape reaches further out than this, for a mean radius of 1. */
export const FURTHEST = 1.4;

interface Crater { at: Vec3; size: number; depth: number }

/** A repeatable number from 0 to 1 for a corner of a grid. */
function corner(x: number, y: number, z: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ Math.imul(seed + 1, 1597334677);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 668265263);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** Smooth noise, from -1 to 1. */
function noise(x: number, y: number, z: number, seed: number): number {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), ease = (t: number) => t * t * (3 - 2 * t);
  const u = ease(x - i), v = ease(y - j), w = ease(z - k);
  const row = (b: number, c: number) => { const l = corner(i, b, c, seed); return l + (corner(i + 1, b, c, seed) - l) * u; };
  const face = (c: number) => { const l = row(j, c); return l + (row(j + 1, c) - l) * v; };
  const near = face(k);
  return (near + (face(k + 1) - near) * w) * 2 - 1;
}

const direction = (key: string): Vec3 => {
  const y = hash(key + 'y') * 2 - 1, a = hash(key + 'a') * Math.PI * 2, r = Math.sqrt(1 - y * y);
  return vec(Math.cos(a) * r, y, Math.sin(a) * r);
};

/** Where a line from inside a ball leaves it. */
function leave(v: Vec3, at: number, r: number): number {
  const b = v.x * at;
  return b + Math.sqrt(Math.max(0, r * r - at * at + b * b));
}

export class RockShape {
  private readonly craters: Crater[] = [];
  private readonly cuts: { n: Vec3; at: number }[] = [];
  private readonly form: Form;
  private scale = 1;

  constructor(private readonly seed: number) {
    const key = `shape${seed}`, form = this.form = FORMS[seed];
    // Few large craters and many small ones. A shard broke off lately and has hardly any.
    const count = form === 'battered' ? 44 : form === 'shard' ? 12 : 30, largest = form === 'battered' ? 0.85 : form === 'shard' ? 0.25 : 0.5;
    for (let i = 0; i < count; i++) {
      const size = 0.09 + (largest - 0.09) * (i / count - 1) ** 6 * (0.75 + 0.25 * hash(`${key}s${i}`));
      this.craters.push({ at: direction(`${key}c${i}`), size, depth: 0.45 + 0.55 * hash(`${key}d${i}`) });
    }
    if (form === 'shard') for (let i = 0; i < 13; i++) this.cuts.push({ n: direction(`${key}n${i}`), at: 0.72 + 0.4 * hash(`${key}f${i}`) });
    let sum = 0, most = 0;
    for (let i = 0; i < 600; i++) { const r = this.height(direction(`way${i}`)); sum += r; most = Math.max(most, r); }
    // A little room is left, as the highest peak may lie between the samples.
    this.scale = Math.min(600 / sum, (FURTHEST - 0.06) / most);
  }

  private ground(v: Vec3): number {
    const { seed, form } = this;
    const swell = noise(v.x * 1.3 + 5, v.y * 1.3, v.z * 1.3, seed), hills = noise(v.x * 2.9, v.y * 2.9 + 5, v.z * 2.9, seed), knolls = noise(v.x * 6.7, v.y * 6.7, v.z * 6.7 + 5, seed);
    const fine = noise(v.x * 15, v.y * 15, v.z * 15, seed);
    const rough = 0.10 * hills + 0.05 * knolls + 0.018 * fine;
    if (form === 'twin') {
      // Two bodies that came to rest against each other, with a soft neck between.
      const a = leave(v, 0.55, 0.68), b = leave(v, -0.48, 0.6), k = 6;
      return Math.log(Math.exp(a * k) + Math.exp(b * k)) / k + 0.07 * swell + rough * 0.8;
    }
    // Spun up until its rubble crept to the equator.
    if (form === 'top') return 0.84 + 0.26 * Math.exp(-Math.abs(v.y) * 3.2) + 0.05 * swell + rough * 0.7;
    if (form === 'shard') {
      let inside = 0;
      for (const { n, at } of this.cuts) inside += Math.exp((11 * (n.x * v.x + n.y * v.y + n.z * v.z)) / at);
      return Math.min(1.7, 11 / Math.log(inside + 1)) + 0.04 * swell + rough * 0.5;
    }
    // A plain lump, longer one way.
    return 0.8 + 0.34 * v.x * v.x + 0.2 * swell + rough;
  }

  /** How far the craters lower the ground, or raise it at their rims. */
  private pits(v: Vec3): number {
    let sum = 0;
    for (const { at, size, depth } of this.craters) {
      const x = v.x - at.x, y = v.y - at.y, z = v.z - at.z, d2 = (x * x + y * y + z * z) / (size * size);
      if (d2 > 3.2) continue;
      const d = Math.sqrt(d2), rim = d < 1 ? d ** 5 : Math.exp(-(d - 1) * 5);
      sum += size * depth * ((d < 1 ? -0.56 * (1 - d2) : 0) + 0.17 * rim);
    }
    return sum;
  }

  private height(v: Vec3): number { return this.ground(v) + this.pits(v); }

  /** Distance from the centre to the surface in the direction of a unit vector. */
  radius(v: Vec3): number { return Math.min(FURTHEST, Math.max(0.3, this.height(v) * this.scale)); }

  /** From -1 on the floor of a deep crater to 1 on a sharp rim, for the colour of the ground. */
  tone(v: Vec3): number { return Math.max(-1, Math.min(1, this.pits(v) * 9)); }
}

const made: RockShape[] = [];
export const rockShape = (i: number): RockShape => (made[i] ??= new RockShape(i));

/** Where a direction from the centre of a stretched rock meets the ball that its shape is drawn on. */
export const unstretch = (d: Vec3, axes: Vec3): Vec3 => normalize(vec(d.x / axes.x, d.y / axes.y, d.z / axes.z));

/** Distance to the surface of a stretched rock with a mean radius of 1, in a direction along its own axes. */
export function reach(shape: number, axes: Vec3, d: Vec3): number {
  const v = unstretch(d, axes), r = rockShape(shape).radius(v);
  return r * length(vec(v.x * axes.x, v.y * axes.y, v.z * axes.z));
}
