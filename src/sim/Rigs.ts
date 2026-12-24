import { DEPOSITS } from '../data/deposits';
import type { CelestialBody } from './CelestialBody';
import { type Vec3, distance, scale } from './math';
import { hash, pick } from './random';

/** A machine that a pilot has left on the ground to dig. */
export interface Rig {
  id: number;
  bodyId: string;
  /** Direction from the world's centre, in its own axes. */
  site: Vec3;
  good: string;
  /** Tonnes an hour. */
  rate: number;
  /** Tonnes in its bunker at `since`, and tonnes still in the ground then. */
  stored: number;
  left: number;
  since: number;
}

export const MAX_RIGS = 5;
export const RIG_PRICE = 2600;
/** What a yard gives back for one. */
export const RIG_RETURN = 1500;
/** Hold space that a folded rig takes, tonnes. */
export const RIG_LOAD = 5;
/** km between rigs, and how close a ship has to stand to load from one. */
export const RIG_SPACING = 3;
export const RIG_REACH = 0.25;

/** Tonnes that the bunker holds, and that one place yields. The dearer the stuff, the less there is of it. */
export const bunkerOf = (good: string): number => (good === 'rare' ? 8 : 30);
const seamOf = (good: string): number => (good === 'rare' ? 45 : 240);

export interface Ground { good: string; note: string; rate: number; richness: number }

/** What lies under a place. The same spot always holds the same. */
export function groundAt(body: CelestialBody, site: Vec3): Ground | null {
  const deposits = DEPOSITS[body.id];
  if (!deposits) return null;
  const p = scale(site, body.radius / 4), seed = `${body.id}.${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.z)}`;
  const { good, rate, note } = pick(deposits, seed), richness = 0.6 + hash(`${seed}.r`);
  return { good, note, rate: rate * richness, richness };
}
export const richnessName = (r: number): string => (r > 1.3 ? 'rich' : r > 0.9 ? 'fair' : 'poor');

export const freshRig = (id: number, bodyId: string, site: Vec3, ground: Ground, time: number): Rig =>
  ({ id, bodyId, site, good: ground.good, rate: ground.rate, stored: 0, left: seamOf(ground.good), since: time });

/** Tonnes waiting in the bunker. A function of time, so rigs cost nothing to run at any time setting. */
export const storedIn = (rig: Rig, time: number): number =>
  Math.min(bunkerOf(rig.good), rig.stored + Math.min(rig.left, (rig.rate * Math.max(0, time - rig.since)) / 3600));

/** Take whole tonnes out. */
export function unloadRig(rig: Rig, tonnes: number, time: number): void {
  const full = storedIn(rig, time);
  rig.left -= full - rig.stored;
  rig.stored = full - tonnes;
  rig.since = time;
}

/** Seconds until the bunker is full, or the ground is empty. */
export function fullIn(rig: Rig, time: number): number {
  const most = Math.min(bunkerOf(rig.good), rig.stored + rig.left);
  return Math.max(0, ((most - storedIn(rig, time)) / rig.rate) * 3600);
}

export const apart = (a: Vec3, b: Vec3, radius: number): number => distance(a, b) * radius;
