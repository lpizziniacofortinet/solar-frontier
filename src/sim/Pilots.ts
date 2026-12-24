import type { CelestialBody } from './CelestialBody';
import { turnTowards } from './FlightPhysics';
import { type Vec3, addScaled, clampLength, distance, dot, length, normalize, perpendicular, rotate, scale, sub, vec, fromAxisAngle } from './math';
import { type ShipState, noseOf, specOf } from './Spacecraft';
import type { Craft } from './Traffic';

/** What the computer pilots do with their stick and throttle. */

/** Fly towards a velocity, with the nose along `face`, for `dt` seconds. */
export function fly(c: Craft, wanted: Vec3, face: Vec3, dt: number, share = 1): void {
  const { ship } = c, budget = specOf(ship).acceleration * share * dt;
  const dv = clampLength(sub(wanted, ship.velocity), budget);
  ship.velocity = addScaled(ship.velocity, dv, 1);
  ship.position = addScaled(ship.position, ship.velocity, dt);
  turnTowards(ship, face, Math.min(dt, 0.05));
  const push = budget > 0 ? dot(dv, noseOf(ship)) / budget : 0;
  ship.thrust += (push - ship.thrust) * Math.min(1, dt * 6);
}

/** Come alongside something and stay there. */
export function join(c: Craft, position: Vec3, velocity: Vec3, off: number, dt: number, top = Infinity): number {
  const to = sub(position, c.ship.position), d = length(to), way = scale(to, 1 / (d || 1)), gap = d - off;
  const speed = Math.sign(gap) * Math.min(top, Math.abs(gap) / 2, Math.sqrt(1.1 * specOf(c.ship).acceleration * Math.abs(gap)));
  fly(c, addScaled(velocity, way, speed), way, dt);
  return d;
}

/** Nearest and furthest that a fight is fought at, km. */
const CLOSE = 0.45, FIGHT = 1.3;
/** How well its guns bear: 0 when they do not. */
export const GUNS = 3.4;

/** Attack runs: in, along the way firing, and off to one side. Returns whether the guns bear. */
export function press(c: Craft, prey: { position: Vec3; velocity: Vec3 }, dt: number, chance: () => number): boolean {
  const to = sub(prey.position, c.ship.position), gap = length(to), way = scale(to, 1 / (gap || 1)), { acceleration } = specOf(c.ship);
  if (c.away > 0) {
    c.away -= dt;
    const out = normalize(addScaled(c.side, way, gap > 1.6 ? 0.4 : -0.5));
    fly(c, addScaled(prey.velocity, out, 0.55), out, dt);
    return false;
  }
  if (gap < CLOSE) {
    c.away = 2 + chance() * 2.5;
    c.side = rotate(fromAxisAngle(way, chance() * Math.PI * 2), perpendicular(way));
  }
  // It weaves a little, so that it is not a sitting target on the way in.
  const weave = scale(rotate(fromAxisAngle(way, c.age * 1.1), perpendicular(way)), gap < 6 ? 0.12 : 0);
  const pace = gap > FIGHT ? Math.min(40, 0.16 + Math.sqrt(1.1 * acceleration * (gap - FIGHT))) : 0.16;
  fly(c, addScaled(addScaled(prey.velocity, way, pace), weave, 1), way, dt);
  return gap < GUNS && dot(noseOf(c.ship), way) > 0.996;
}

/** Chance that a pulse finds a ship at this distance that moves across the line of fire at this speed. */
export function marksmanship(gap: number, across: number): number {
  return Math.max(0.06, 0.78 - gap * 0.12 - across * 0.55);
}

/** Keep off the ground and out of the thick air. */
export function keepClear(c: Craft, body: CelestialBody): void {
  if (body.kind === 'star' || body.kind === 'station') return;
  const r = length(c.ship.position), floor = body.surfaceRadius * 1.004 + 1.2;
  if (r >= floor || c.kind === 'pod' || c.kind === 'wreck') return;
  const up = scale(c.ship.position, 1 / (r || 1)), sinking = Math.min(0, dot(c.ship.velocity, up));
  c.ship.position = scale(up, floor);
  c.ship.velocity = addScaled(c.ship.velocity, up, -sinking);
}

export const gapTo = (c: Craft, ship: ShipState): number => distance(c.ship.position, ship.position);
export const still = vec();
