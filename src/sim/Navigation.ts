import type { AutopilotState, GameState } from '../core/GameState';
import type { CelestialBody } from './CelestialBody';
import {
  type Vec3, add, addScaled, clamp, clampLength, cross, distance, dot, length, normalize, perpendicular, scale, sub,
} from './math';
import type { Ephemeris, SolarSystem } from './SolarSystem';
import { east } from './Surface';
import { isSolid } from './Terrain';
import { LIMP, specOf, noseOf } from './Spacecraft';

/** Share of engine power planned for braking. The rest is margin for corrections. */
const BRAKE_SHARE = 0.85;
/** Final approach settles exponentially with this time constant, seconds. */
const SETTLE = 1.5;
const ALIGNED = Math.cos(3 * Math.PI / 180);

export interface Course {
  /** Straight-line distance to the destination's centre, km. */
  distance: number;
  /** Distance still to fly, to the parking point and round any obstacle, km. */
  remaining: number;
  /** Rate at which the distance is falling, km/s. */
  closing: number;
  /** Seconds of game time to arrival under autopilot, starting from the present motion. */
  eta: number;
  /** Seconds to arrival if nothing changes, or null when not getting closer. */
  coasting: number | null;
}

export const shipGlobal = (state: GameState, eph: Ephemeris): Vec3 =>
  add(eph.position[state.ship.refId], state.ship.position);
export const shipGlobalVelocity = (state: GameState, eph: Ephemeris): Vec3 =>
  add(eph.velocity[state.ship.refId], state.ship.velocity);

/** Share of the remaining fuel that braking may count on. The rest goes on corrections. */
const FUEL_SHARE = 0.97;

/** Velocity change left in the tank, km/s. */
const reserveOf = (state: GameState): number => (state.ship.fuel / 100) * specOf(state.ship).deltaV / specOf(state.ship).thrift;

/**
 * Fastest speed that can still be stopped in `gap` km, braking at `b` until `fuel` km/s of
 * velocity change is spent and at limp power after that. Without the second part, a ship
 * whose tank ran dry on the way would fly past its destination and have to come back.
 */
export function stoppableSpeed(gap: number, b: number, fuel = Infinity): number {
  if (gap <= 0) return 0;
  const f = fuel * FUEL_SHARE;
  const covered = (f * f) / (2 * b);
  if (gap <= covered) return Math.sqrt(2 * b * gap);
  // Speed u is left for limp braking: u^2 / 2c + f u / b = gap - covered.
  const c = b * LIMP;
  return f + c * (Math.sqrt((f / b) ** 2 + (2 * (gap - covered)) / c) - f / b);
}

/**
 * Time to cover `d` from closing speed `v`: accelerate at `a`, then brake at `b` to reach
 * speed `end`. A negative `v` is flying away, and includes the time to turn that round.
 */
export function travelTime(d: number, v: number, a: number, b = a * BRAKE_SHARE, end = 0, fuel = Infinity): number {
  if (d <= 0) return 0;
  const peak = Math.sqrt((2 * a * b * d + b * v * v + a * end * end) / (a + b));
  if (Math.max(peak - v, 0) + peak > fuel * FUEL_SHARE) return shortOfFuel(d, v, a, b, end, fuel);
  // Already too fast to slow down in time, so the best case is braking all the way.
  if (v > 0 && v * v >= 2 * b * d + end * end) return (2 * d) / (v + end);
  if (peak < end) return (Math.sqrt(v * v + 2 * a * d) - v) / a;
  return (peak - v) / a + (peak - end) / b;
}

/** The same when the tank will run dry on the way: find the peak speed that fits the distance. */
function shortOfFuel(d: number, v: number, a: number, b: number, end: number, fuel: number): number {
  const plan = (peak: number) => {
    const dry = Math.min(peak, v + fuel);
    const left = Math.max(0, fuel - (dry - v)) * FUEL_SHARE;
    const limpTo = Math.max(end, peak - left);
    return {
      distance: (dry * dry - v * v) / (2 * a) + (peak * peak - dry * dry) / (2 * a * LIMP)
        + (peak * peak - limpTo * limpTo) / (2 * b) + (limpTo * limpTo - end * end) / (2 * b * LIMP),
      time: (dry - v) / a + (peak - dry) / (a * LIMP) + (peak - limpTo) / b + (limpTo - end) / (b * LIMP),
    };
  };
  let low = Math.max(v, end), high = low + 1;
  while (plan(high).distance < d) high *= 2;
  for (let i = 0; i < 30; i++) {
    const mid = (low + high) / 2;
    if (plan(mid).distance < d) low = mid; else high = mid;
  }
  return plan(low).time;
}

/** Sideways speed that can still be cancelled well within `room` km, at half thrust. */
const driftLimit = (room: number, accel: number): number => Math.sqrt(0.25 * accel * room);

/**
 * Fastest speed for passing a detour point. A slight bend, as when skirting the Sun on a long
 * flight, can be flown flat out; a sharp one close to a planet has to be taken slowly.
 */
function cornerSpeedAt(obstacle: CelestialBody, from: Vec3, corner: Vec3, to: Vec3, accel: number): number {
  const bend = Math.acos(clamp(dot(normalize(sub(corner, from)), normalize(sub(to, corner))), -1, 1));
  const round = Math.sqrt(1.6 * accel * obstacle.surfaceRadius) / Math.max(bend, 0.01);
  // With little room after the bend, what is left of the old direction must be small too.
  return Math.min(round, driftLimit(distance(corner, to), accel) / Math.max(Math.sin(Math.min(bend, Math.PI / 2)), 0.01));
}

/** First body that a straight flight from `from` to `to` would pass too close to. */
export function findObstacle(
  system: SolarSystem, eph: Ephemeris, from: Vec3, to: Vec3, ignoreId: string, margin = 1.4,
): CelestialBody | null {
  const path = sub(to, from);
  const span = length(path);
  if (span === 0) return null;
  const dir = scale(path, 1 / span);
  let nearest: CelestialBody | null = null;
  let nearestAlong = Infinity;
  for (const body of system.bodies) {
    if (body.id === ignoreId) continue;
    const toBody = sub(eph.position[body.id], from);
    const along = dot(toBody, dir);
    if (along <= 0 || along >= span) continue;
    // A ship already inside the safety margin may still leave.
    // unless its path leads through the ground.
    const ground = isSolid(body.id) ? body.radius * 1.003 + 1.2 : 0;
    const safe = Math.min(body.surfaceRadius * margin, Math.max(length(toBody) * 0.97, ground));
    const miss = length(addScaled(toBody, dir, -along));
    if (miss < safe && along < nearestAlong) {
      nearest = body;
      nearestAlong = along;
    }
  }
  return nearest;
}

/**
 * The sky as it will be on arrival, near the destination. Moons and stations move a long way
 * during a flight, so whether a planet is in the way depends on where they are by then.
 */
function atArrival(system: SolarSystem, eph: Ephemeris, target: CelestialBody, from: Vec3, closing: number, accel: number, fuel: number): Ephemeris {
  if (target.kind !== 'moon' && !target.isStation) return eph;
  const eta = travelTime(distance(from, eph.position[target.id]) - target.standoff, closing, accel, undefined, 0, fuel);
  const later = system.ephemeris(eph.time + eta);
  const shift = sub(eph.position[target.planet.id], later.position[target.planet.id]);
  const position = { ...eph.position };
  for (const body of system.bodies) {
    if (body.planet === target.planet) position[body.id] = add(later.position[body.id], shift);
  }
  return { ...eph, position };
}

function parkingPoint(target: CelestialBody, eph: Ephemeris, from: Vec3): Vec3 {
  const centre = eph.position[target.id];
  if (target.kind === 'port') {
    // Low to the south, with the port and the horizon behind it in view.
    const world = target.parent!;
    const up = normalize(sub(centre, eph.position[world.id]));
    const south = cross(east(up, world), up);
    return addScaled(centre, addScaled(scale(up, 0.45), south, 0.89), target.standoff);
  }
  return addScaled(centre, normalize(sub(from, centre)), target.standoff);
}

/** Point beside the obstacle, on the side the direct line already favours. */
function detour(obstacle: CelestialBody, eph: Ephemeris, from: Vec3, to: Vec3): Vec3 {
  const centre = eph.position[obstacle.id];
  const start = sub(from, centre);
  if (length(start) < obstacle.surfaceRadius * 1.5) {
    // Already close to the ground: rise over the horizon first, as far round as is still in view.
    const up = normalize(start);
    const goal = sub(to, centre);
    const flat = addScaled(goal, up, -dot(goal, up));
    const along = length(flat) > obstacle.radius * 0.001 ? normalize(flat) : perpendicular(up);
    const half = Math.min(Math.atan2(dot(goal, along), dot(goal, up)) / 2, 1.05);
    return scale(add(scale(up, Math.cos(half)), scale(along, Math.sin(half))), (obstacle.surfaceRadius * 1.04) / Math.cos(half));
  }
  const dir = normalize(sub(to, from));
  const toBody = sub(centre, from);
  const offset = sub(addScaled(from, dir, dot(toBody, dir)), centre);
  const side = length(offset) > obstacle.radius * 0.01 ? normalize(offset) : perpendicular(dir);
  return scale(side, obstacle.surfaceRadius * 2.2);
}

/** Points of the planned route after the ship itself: an optional detour, then the parking point. */
export function route(state: GameState, system: SolarSystem, eph: Ephemeris): Vec3[] {
  if (!state.targetId) return [];
  const ship = shipGlobal(state, eph);
  const end = parkingPoint(system.get(state.targetId), eph, ship);
  const wp = state.autopilot?.waypoint;
  if (wp) return [add(eph.position[wp.bodyId], wp.offset), end];
  if (state.autopilot) return [end];
  const target = system.get(state.targetId);
  const later = atArrival(system, eph, target, ship, 0, specOf(state.ship).acceleration, reserveOf(state));
  const block = findObstacle(system, later, ship, parkingPoint(target, later, ship), state.targetId);
  return block ? [add(eph.position[block.id], detour(block, eph, ship, end)), end] : [end];
}

export function courseTo(
  targetId: string, state: GameState, system: SolarSystem, eph: Ephemeris,
): Course {
  const target = system.get(targetId);
  const ship = shipGlobal(state, eph);
  const centre = eph.position[targetId];
  const dist = distance(ship, centre);
  const relative = sub(shipGlobalVelocity(state, eph), eph.velocity[targetId]);
  const closing = dot(relative, normalize(sub(centre, ship)));
  const a = specOf(state.ship).acceleration;
  let remaining = target.kind === 'port' ? distance(ship, parkingPoint(target, eph, ship)) : Math.max(0, dist - target.standoff);
  const fuel = reserveOf(state);
  const brake = a * BRAKE_SHARE;
  let eta = travelTime(remaining, closing, a, brake, 0, fuel);
  const points = targetId === state.targetId ? route(state, system, eph) : [];
  if (points.length === 2) {
    const [corner, end] = points;
    const leg1 = distance(ship, corner), leg2 = distance(corner, end);
    const v = dot(relative, normalize(sub(corner, ship)));
    const obstacle = nearestTo(system, eph, corner);
    const limit = cornerSpeedAt(obstacle, ship, corner, end, a);
    remaining = leg1 + leg2;
    eta = travelTime(remaining, v, a, brake, 0, fuel);
    // Two separate legs, if the bend is too sharp for the speed the ship would have there.
    if (limit < Math.min(Math.sqrt(v * v + 2 * a * leg1), Math.sqrt(2 * brake * leg2))) {
      const kept = limit * Math.max(0, dot(normalize(sub(corner, ship)), normalize(sub(end, corner))));
      eta = travelTime(leg1, v, a, brake, limit, fuel)
        + travelTime(leg2, kept, a, brake, 0, Math.max(0, fuel - Math.abs(limit - v)));
    }
  }
  // Lining up with the course at the start, and settling at the end.
  if (state.autopilot?.phase === 'turn') eta = 2;
  else if (remaining > 0.05) eta += !state.autopilot || state.autopilot.phase === 'align' ? 3 : 0.5;
  return { distance: dist, remaining, closing, eta, coasting: closing > 0.001 ? Math.max(0, dist - target.standoff) / closing : null };
}

const nearestTo = (system: SolarSystem, eph: Ephemeris, point: Vec3): CelestialBody =>
  system.bodies.reduce((best, b) =>
    (distance(eph.position[b.id], point) / b.surfaceRadius < distance(eph.position[best.id], point) / best.surfaceRadius ? b : best));

export interface Guidance {
  /** Commanded change of velocity over this step, km/s. */
  dv: Vec3;
  /** Direction the nose should hold. */
  heading: Vec3;
  arrived: boolean;
}

/**
 * Autopilot for one integration step. It accelerates towards the
 * destination, then brakes with the front thrusters, nose still ahead, along the curve v = sqrt(2 b d) that
 * reaches zero speed at the parking point. Phase changes are written to `ap`.
 */
export function guide(
  ap: AutopilotState, state: GameState, system: SolarSystem, eph: Ephemeris, dt: number,
): Guidance {
  const target = system.get(state.targetId!);
  const full = specOf(state.ship).acceleration;
  const accel = full * (state.ship.fuel > 0 ? 1 : LIMP);
  const brake = full * BRAKE_SHARE;
  const fuel = reserveOf(state);
  const ship = shipGlobal(state, eph);
  const shipVel = shipGlobalVelocity(state, eph);
  const end = parkingPoint(target, eph, ship);
  const still: Vec3 = { x: 0, y: 0, z: 0 };

  // Once parked, only the turn to face the destination is left.
  if (ap.phase === 'turn') {
    const heading = normalize(sub(eph.position[target.id], ship));
    const rel = sub(eph.velocity[target.id], shipVel);
    const dv = clampLength(rel, accel * dt);
    return { dv, heading, arrived: dot(noseOf(state.ship), heading) > ALIGNED && length(rel) <= accel * dt + 1e-6 };
  }

  const later = atArrival(system, eph, target, ship,
    dot(sub(shipVel, eph.velocity[target.id]), normalize(sub(end, ship))), full, fuel);
  const laterEnd = parkingPoint(target, later, ship);
  if (ap.waypoint) {
    const wp = add(eph.position[ap.waypoint.bodyId], ap.waypoint.offset);
    const near = distance(ship, wp) < Math.min(system.get(ap.waypoint.bodyId).surfaceRadius * 0.3,
      target.kind === 'port' ? distance(wp, end) * 0.15 : Infinity);
    // Ask for more room before dropping a detour than before adding one, or it would flicker.
    // And only leave it early once the ship can turn in without sliding past the destination.
    const ahead = normalize(sub(end, ship));
    const motion = sub(shipVel, eph.velocity[target.id]);
    const steady = length(addScaled(motion, ahead, -dot(motion, ahead))) <= driftLimit(distance(ship, end), accel);
    if (near || (steady && !findObstacle(system, later, ship, laterEnd, target.id, 1.6))) ap.waypoint = null;
  } else {
    const block = findObstacle(system, later, ship, laterEnd, target.id);
    if (block) ap.waypoint = { bodyId: block.id, offset: detour(block, later, ship, laterEnd) };
  }

  // Something smaller, such as the moon being left, may stand between the ship and the detour.
  if (ap.waypoint) {
    const point = add(eph.position[ap.waypoint.bodyId], ap.waypoint.offset);
    const block = findObstacle(system, eph, ship, point, ap.waypoint.bodyId);
    if (block) ap.waypoint = { bodyId: block.id, offset: detour(block, eph, ship, point) };
  }

  // Aim for the detour if there is one, slow enough there to make the turn.
  let aim = end;
  let aimVel = eph.velocity[target.id];
  let onward = 0;
  let corner = 0;
  if (ap.waypoint) {
    aim = add(eph.position[ap.waypoint.bodyId], ap.waypoint.offset);
    aimVel = eph.velocity[ap.waypoint.bodyId];
    onward = distance(aim, end);
    corner = cornerSpeedAt(system.get(ap.waypoint.bodyId), ship, aim, end, accel);
  }
  /** Fastest speed at this distance from the aim point that can still be brought under control. */
  const speedAt = (left: number): number => {
    const gap = Math.max(0, left);
    return ap.waypoint
      ? Math.min(Math.hypot(corner, stoppableSpeed(gap, brake, fuel)), stoppableSpeed(gap + onward, brake, fuel))
      : Math.min(stoppableSpeed(gap, brake, fuel), gap / SETTLE);
  };

  const toAim = sub(aim, ship);
  const d = length(toAim);
  // At the parking point the direction becomes meaningless, so aim at the body instead.
  const dir = d > 0.01 ? scale(toAim, 1 / d) : normalize(sub(eph.position[target.id], ship));
  const v = sub(shipVel, aimVel);
  const closing = dot(v, dir);
  const limit = speedAt(d);
  // Sideways drift has to be gone before arrival, so do not close in faster than it can be cancelled.
  const drift = scale(addScaled(v, dir, -closing), -1);
  const steadying = length(drift) / (accel * 0.5);
  const patient = !ap.waypoint && steadying > 3 ? d / (steadying * 1.5) : Infinity;
  const wanted = Math.min(limit, patient);

  if (!ap.waypoint && d < 0.1 && length(v) < 0.1) {
    ap.phase = 'turn';
    return { dv: clampLength(scale(v, -1), accel * dt), heading: dir, arrived: false };
  }

  const nose = noseOf(state.ship);
  if (ap.phase === 'align' && dot(nose, dir) > ALIGNED) ap.phase = 'burn';
  // The step's own travel counts, or long steps would start braking late.
  if ((ap.phase === 'burn' || ap.phase === 'align') && closing + accel * dt >= speedAt(d - Math.max(0, closing) * dt)) ap.phase = 'brake';
  // Well under the braking curve, usually because a detour has just been cleared: speed up again.
  if (ap.phase === 'brake' && closing < wanted * 0.7 && wanted - closing > accel * 4) ap.phase = 'align';

  if (ap.phase === 'align') return { dv: still, heading: dir, arrived: false };

  // Spend up to half the thrust on cancelling sideways drift and the rest along the path.
  const budget = accel * dt;
  const sideways = clampLength(drift, budget * (patient < limit ? 0.8 : 0.5));
  const spare = Math.sqrt(budget ** 2 - dot(sideways, sideways));
  const wantedNext = Math.min(speedAt(d - closing * dt), patient);
  const along = Math.max(-spare, Math.min(spare, (ap.phase === 'burn' ? wanted : wantedNext) - closing));
  return {
    dv: addScaled(sideways, dir, along),
    // The last few metres can carry the ship just past the parking point; keep facing the body.
    heading: !ap.waypoint && d < 1 ? normalize(sub(eph.position[target.id], ship)) : dir,
    arrived: false,
  };
}

/** Fuel percentage for an autopilot trip of `d` km that starts and ends at rest. */
export function tripFuel(d: number, state: GameState): number {
  const spec = specOf(state.ship);
  const a = spec.acceleration, b = a * BRAKE_SHARE;
  return (2 * Math.sqrt((2 * a * b * d) / (a + b)) / spec.deltaV) * 100 * spec.thrift;
}
