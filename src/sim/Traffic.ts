import { COMMODITIES } from '../data/commodities';
import { STATIONS } from '../data/stations';
import type { CelestialBody } from './CelestialBody';
import {
  type Quat, type Vec3, add, addScaled, clamp, conjugate, cross, dot, fromUnitVectors, length, lerp, lookAlong, multiply, normalize, perpendicular, rotate, scale, sub, vec,
} from './math';
import { hash, pick } from './random';
import { type ShipState, createShip, specOf } from './Spacecraft';

/**
 * Other ships. Those that only go about their business follow a timetable: where one is depends on the
 * date alone, as prices do, so nothing has to be simulated while the pilot is elsewhere or time runs fast.
 * A ship that gets mixed up in something leaves the timetable and flies for itself (`Pilots.ts`).
 */
export type CraftKind = 'trader' | 'patrol' | 'pirate' | 'pod' | 'wreck';
export type Mood =
  /** On the timetable. */
  | 'lane'
  | 'attack' | 'flee'
  /** Going away for good. */
  | 'leave'
  /** Flying in to a station with an escort. */
  | 'convoy'
  | 'adrift'
  /** Police coming alongside to look into a hold. */
  | 'inspect'
  /** A pirate who has named a price and waits for it. */
  | 'demand';

export interface Craft {
  id: string;
  kind: CraftKind;
  name: string;
  /** Position and velocity are in the frame of `ship.refId`, always the same one as the pilot's. */
  ship: ShipState;
  mood: Mood;
  /** Who it is after: the pilot, or another craft. */
  prey: string | null;
  from: string | null;
  to: string | null;
  cargo: { good: string; tonnes: number } | null;
  /** Paid for a pirate's ship. */
  bounty: number;
  /** The pilot has scanned it. */
  known: boolean;
  /** Seconds in this mood, until the next shot, and left of turning away. */
  age: number;
  reload: number;
  away: number;
  side: Vec3;
  /** Multiplier on the harm that its guns do. */
  punch: number;
  mission: string | null;
}

export const YOU = 'you';

const FIRST = ['Brisk', 'Patient', 'Silver', 'Northern', 'Honest', 'Quiet', 'Long', 'Second', 'Lucky', 'Amber', 'Old', 'Distant', 'Steady', 'Early', 'Blue', 'Merry'];
const LAST = ['Heron', 'Bargain', 'Harvest', 'Lantern', 'Errand', 'Meridian', 'Tide', 'Compass', 'Sparrow', 'Promise', 'Kettle', 'Margin', 'Orchard', 'Ferryman', 'Winter', 'Mallard'];
const ROGUE_FIRST = ['Red', 'Hungry', 'Crooked', 'Black', 'Sly', 'Bitter', 'Grinning', 'Rusty', 'Cold', 'Last'];
const ROGUE_LAST = ['Marten', 'Magpie', 'Tooth', 'Jackal', 'Wager', 'Shrike', 'Needle', 'Widow', 'Lash', 'Pike'];

export function nameFor(kind: CraftKind, seed: string): string {
  if (kind === 'patrol') return `Patrol ${pick(['KV', 'SR', 'LM', 'TD'], `${seed}.a`)}-${10 + Math.floor(hash(`${seed}.b`) * 89)}`;
  return kind === 'pirate' ? `${pick(ROGUE_FIRST, `${seed}.a`)} ${pick(ROGUE_LAST, `${seed}.b`)}` : `${pick(FIRST, `${seed}.a`)} ${pick(LAST, `${seed}.b`)}`;
}

export function makeCraft(id: string, kind: CraftKind, specId: string, more: Partial<Craft> = {}): Craft {
  const ship = { ...createShip(), specId, position: vec(), velocity: vec(), angularVelocity: vec() };
  ship.screen = specOf(ship).screen;
  return {
    id, kind, name: nameFor(kind, id), ship, mood: 'lane', prey: null, from: null, to: null, cargo: null, bounty: 0, known: false,
    age: 0, reload: 1, away: 0, side: vec(0, 1, 0), punch: 1, mission: null, ...more,
  };
}

/** Attitude with the nose along `dir` and the roof towards `up`. */
export function facing(dir: Vec3, up: Vec3): Quat {
  const q = fromUnitVectors(vec(0, 1, 0), up);
  return multiply(q, lookAlong(rotate(conjugate(q), dir)));
}

// --- The timetable ----------------------------------------------------------

/** How far from a place its ships are drawn from the timetable, km. */
export const ROADS = 34;
const IN = 100, DOWN = 70, UP = 50, OUT = 120;
const smooth = (t: number): number => { const u = clamp(t, 0, 1); return u * u * (3 - 2 * u); };
const HAULERS = ['wayfarer', 'wayfarer', 'packhorse', 'packhorse', 'swallow', 'pathfinder', 'atlas'];

export interface Sailing { id: string; kind: 'trader' | 'patrol'; specId: string; from: string | null; to: string | null; good: string | null; share: number; slot: number; phase: number }

/** The ships that are about at a place: who, and how many seconds into their visit. */
export function sailingsAt(place: CelestialBody, time: number): Sailing[] {
  const out: Sailing[] = [], port = place.kind === 'port';
  for (let slot = 0; slot < (port ? 2 : 4); slot++) {
    const seed = `${place.id}.${slot}`, period = 860 + slot * 130, at = time / period + hash(seed), n = Math.floor(at), id = `t.${seed}.${n}`;
    const others = STATIONS.map((s) => s.body.id).filter((s) => s !== place.id);
    out.push({
      id, kind: 'trader', slot, specId: pick(port ? HAULERS.slice(0, 6) : HAULERS, `${id}.ship`), from: pick(others, `${id}.from`), to: pick(others, `${id}.to`),
      good: pick(COMMODITIES.filter((c) => !c.legalAt), `${id}.good`).id, share: 0.3 + 0.7 * hash(`${id}.share`), phase: (at - n) * period,
    });
  }
  for (let slot = 0; slot < (port ? 1 : 2); slot++) out.push({ id: `p.${place.id}.${slot}`, kind: 'patrol', slot, specId: 'sentinel', from: null, to: null, good: null, share: 0, phase: time });
  return out;
}

/** Where such a ship is, km from the place, or null while it is inside or has left. `axis` is the way out of the berth, or straight up. */
export function sailingPosition(s: Sailing, place: CelestialBody, axis: Vec3, busy: boolean): Vec3 | null {
  const port = place.kind === 'port', across = perpendicular(axis), third = cross(axis, across);
  const round = (angle: number) => addScaled(scale(across, Math.cos(angle)), third, Math.sin(angle));
  if (s.kind === 'patrol') {
    const speed = (port ? 0.045 : 0.03) * (s.slot ? -1 : 1), a = s.phase * speed + s.slot * 2.4 + hash(s.id) * 6, r = port ? 4.5 : 2.6 + s.slot * 2.2;
    return add(scale(round(a), r), scale(axis, port ? 2.6 : (s.slot ? 0.9 : -0.7) + 0.5 * Math.sin(a * 0.7)));
  }
  const wait = 60 + 200 * hash(`${s.id}.wait`), inside = 60 + 110 * hash(`${s.id}.inside`), a = hash(`${s.id}.way`) * Math.PI * 2, b = hash(`${s.id}.out`) * Math.PI * 2;
  const hold = add(scale(round(s.slot * 1.7 + 0.5), port ? 2 + s.slot : 2.2 + s.slot * 0.9), scale(axis, port ? 2.4 : 1.1 + 0.4 * s.slot));
  const far = (angle: number) => add(scale(round(angle), 30), scale(axis, port ? 9 : 8)), aside = scale(round(2 + s.slot), port ? 0 : 0.062);
  const gate = add(scale(axis, port ? 0.4 : 1.3), aside), berth = add(scale(axis, port ? 0.0002 : 0.36), aside);
  let t = s.phase;
  if (t < IN) return lerp(far(a), hold, 1 - (1 - t / IN) ** 2);
  if ((t -= IN) < wait || busy) return t < wait + DOWN + inside + UP ? hold : t < wait + DOWN + inside + UP + OUT ? lerp(hold, far(b), ((t - wait - DOWN - inside - UP) / OUT) ** 2) : null;
  if ((t -= wait) < DOWN) return t < DOWN / 2 ? lerp(hold, gate, smooth(t / (DOWN / 2))) : lerp(gate, berth, smooth(t / (DOWN / 2) - 1));
  if ((t -= DOWN) < inside) return port ? berth : null;
  if ((t -= inside) < UP) return lerp(berth, gate, smooth(t / UP));
  if ((t -= UP) < OUT) return lerp(gate, far(b), (t / OUT) ** 2);
  return null;
}

/** Everything about how a craft moves over one tick on its own engines: towards a wanted velocity, with the nose along `face`. */
export const speedFor = (gap: number, acceleration: number): number => Math.sqrt(Math.max(0, 1.1 * acceleration * gap));
export const closingOn = (c: Craft, position: Vec3, velocity: Vec3): number => {
  const to = sub(position, c.ship.position), d = length(to);
  return d ? -dot(sub(velocity, c.ship.velocity), scale(to, 1 / d)) : 0;
};
export const wayTo = (c: Craft, position: Vec3): Vec3 => normalize(sub(position, c.ship.position));
