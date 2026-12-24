import type { ShipState } from './Spacecraft';
import type { CelestialBody } from './CelestialBody';
import {
  type Quat, type Vec3, addScaled, clamp, conjugate, cross, dot, fromAxisAngle, length, multiply, normalize,
  normalizeQuat, perpendicular, rotate, scale, sub, vec,
} from './math';
import { TERRAIN } from '../data/terrain';
import { DEG } from './constants';
import type { Ephemeris, SolarSystem } from './SolarSystem';
import { isSolid, landAt, terrainHeight } from './Terrain';

/** From the ship's centre down to its landing legs, and the height of a port's landing pad, km. */
export const LEGS = 0.0078;
export const PAD = 0.004;
/** Hills stay below this height, so nothing needs checking above it. */
export const HIGHEST = 2;

/** How fast a body turns, as a vector along its axis, rad/s. Locked moons turn once an orbit. */
export function spinOf(body: CelestialBody): Vec3 {
  const rate = body.def.rotationHours ? (2 * Math.PI) / (body.def.rotationHours * 3600) : body.orbit?.meanMotion ?? 0;
  return scale(rotate(body.tilt, vec(0, 1, 0)), rate);
}

/** Distance from the centre to the ground in a direction given in the simulation's axes. */
export function groundRadius(body: CelestialBody, up: Vec3, orientation: Quat): number {
  return body.radius + terrainHeight(body.id, rotate(conjugate(orientation), up), body.radius);
}

/**
 * How far the ship belongs to the ground below rather than to space: 1 in low flight, 0 far out.
 * In between, holding still turns gradually from standing over one spot into hanging in space.
 */
export function groundHold(body: CelestialBody, r: number): number {
  if (!isSolid(body.id)) return 0;
  return clamp((0.4 - (r / body.radius - 1)) / 0.15, 0, 1);
}
export const isLow = (body: CelestialBody, r: number): boolean => groundHold(body, r) === 1;

/** Velocity of the frame that flight assist holds still in, and how it turns. */
export function heldFrame(body: CelestialBody, position: Vec3): { spin: Vec3; velocity: Vec3 } {
  const spin = scale(spinOf(body), groundHold(body, length(position)));
  return { spin, velocity: cross(spin, position) };
}

export const east = (up: Vec3, body: CelestialBody): Vec3 => {
  const e = cross(rotate(body.tilt, vec(0, 1, 0)), up);
  return length(e) < 1e-6 ? perpendicular(up) : normalize(e);
};

export interface SurfaceFix {
  /** Height of the landing legs above the ground, km. */
  height: number;
  lat: number;
  lon: number;
  /** Compass heading of the nose, degrees. */
  heading: number;
  /** Climb rate and speed over the ground, km/s. */
  climb: number;
  speed: number;
}

/** What the surface instruments read, or null when the ship is not flying low over solid ground. */
export function surfaceFix(ship: ShipState, system: SolarSystem, eph: Ephemeris): SurfaceFix | null {
  const body = system.get(ship.refId);
  const r = length(ship.position);
  if (!isLow(body, r)) return null;
  const up = scale(ship.position, 1 / r);
  const orientation = system.orientation(body, eph);
  const local = rotate(conjugate(orientation), up);
  const v = sub(ship.velocity, cross(spinOf(body), ship.position));
  const climb = dot(v, up);
  return {
    height: Math.max(0, r - groundRadius(body, up, orientation) - LEGS),
    lat: Math.asin(clamp(local.y, -1, 1)) / DEG,
    lon: Math.atan2(-local.z, local.x) / DEG,
    heading: bearing(rotate(ship.attitude, vec(0, 0, -1)), up, body),
    climb,
    speed: length(addScaled(v, up, -climb)),
  };
}

/** Compass bearing of a direction as seen by someone standing at `up`, degrees from north. */
export function bearing(direction: Vec3, up: Vec3, body: CelestialBody): number {
  const e = east(up, body);
  const b = Math.atan2(dot(direction, e), dot(direction, cross(up, e))) / DEG;
  return (b + 360) % 360;
}

/** Turn the ship about its nose until its wings are level with the horizon. */
export function levelWings(ship: ShipState, up: Vec3, dt: number, rate = 1.6): void {
  const right = dot(rotate(ship.attitude, vec(1, 0, 0)), up);
  const top = dot(rotate(ship.attitude, vec(0, 1, 0)), up);
  // Looking straight up or down there is no level, so ease off towards that.
  const sure = clamp((right * right + top * top) * 3, 0, 1);
  const error = Math.atan2(right, top);
  const turn = -error * (1 - Math.exp(-rate * sure * dt));
  ship.attitude = normalizeQuat(multiply(ship.attitude, fromAxisAngle(vec(0, 0, 1), turn)));
}

/** Turn the whole ship by a rotation vector given in the simulation's axes. */
export function carry(ship: ShipState, turn: Vec3): void {
  const angle = length(turn);
  if (angle < 1e-12) return;
  ship.attitude = normalizeQuat(multiply(fromAxisAngle(scale(turn, 1 / angle), angle), ship.attitude));
}

/**
 * Keep an assisted ship off the ground: limit how fast it may sink to what it can still stop,
 * and climb in time for rising ground ahead. Returns the extra velocity to add.
 */
export function groundGuard(ship: ShipState, relative: Vec3, body: CelestialBody, orientation: Quat, accel: number, dt: number): Vec3 {
  const r = length(ship.position);
  const none = vec();
  if (r > body.radius + HIGHEST + LEGS + dot(relative, relative) / accel) return none;
  const up = scale(ship.position, 1 / r);
  const sink = dot(relative, up);
  const level = addScaled(relative, up, -sink);
  const clear = r - groundRadius(body, up, orientation) - LEGS;
  let least = -(Math.sqrt(0.9 * accel * Math.max(0, clear)) + 0.003);
  const pace = length(level);
  if (pace > 0.01) {
    const margin = Math.min(0.12, pace * 0.12);
    for (const t of [0.35, 1, 2, 3.5]) {
      const there = normalize(addScaled(ship.position, level, t));
      least = Math.max(least, (groundRadius(body, there, orientation) + LEGS + margin - r) / t);
    }
  }
  return sink >= least ? none : scale(up, Math.min(least - sink, accel * 6 * dt));
}

/** The flattest dry spot within a few hundred metres, in the body's own axes; or null at sea. */
export function landingSpot(body: CelestialBody, below: Vec3): Vec3 | null {
  const e = Math.abs(below.y) < 0.99 ? normalize(cross(vec(0, 1, 0), below)) : vec(1, 0, 0);
  const n = cross(below, e);
  const at = (x: number, y: number) => normalize(addScaled(addScaled(below, e, x / body.radius), n, y / body.radius));
  let best: Vec3 | null = null, least = Infinity;
  for (let i = 0; i < 40; i++) {
    const a = i * 2.4, d = 0.09 * Math.sqrt(i);
    const x = Math.cos(a) * d, y = Math.sin(a) * d;
    const spot = at(x, y);
    if (TERRAIN[body.id].sea && landAt(body.id, spot) < 0.56) continue;
    const h = [[0, 0], [0.02, 0], [-0.02, 0], [0, 0.02], [0, -0.02]].map(([u, v]) => terrainHeight(body.id, at(x + u, y + v), body.radius));
    const slope = Math.max(...h) - Math.min(...h) + d * 0.004;
    if (slope < least) { least = slope; best = spot; }
  }
  return best;
}

