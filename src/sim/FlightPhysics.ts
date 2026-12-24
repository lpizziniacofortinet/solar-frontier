import type { ControlInput } from '../core/GameState';
import {
  type Vec3, addScaled, clamp, clampLength, conjugate, cross, dot, fromAxisAngle, length, multiply,
  normalizeQuat, rotate, scale, sub, vec,
} from './math';
import { LIMP, type ShipState, specOf, noseOf } from './Spacecraft';

/** Newtonian gravity from the reference body. */
export function gravityAt(position: Vec3, mu: number): Vec3 {
  const r = length(position);
  return scale(position, -mu / (r * r * r));
}

/**
 * Turn the ship. Attitude runs on real time, not accelerated time, so the ship
 * stays controllable at any time setting.
 */
export function stepAttitude(ship: ShipState, input: ControlInput, assist: boolean, dt: number): void {
  const spec = specOf(ship);
  const blend = 1 - Math.exp(-spec.turnResponse * dt);
  const follow = (rate: number, stick: number, max: number): number => {
    // Without assist, a released stick leaves the ship turning.
    if (!assist && Math.abs(stick) < 0.01) return rate;
    return rate + (stick * max - rate) * blend;
  };
  const w = ship.angularVelocity;
  ship.angularVelocity = vec(
    follow(w.x, input.pitch, spec.turnRate.x),
    follow(w.y, input.yaw, spec.turnRate.y),
    follow(w.z, input.roll, spec.turnRate.z),
  );
  integrateAttitude(ship, dt);
}

/** Swing the nose towards a direction, slowing as it arrives. */
export function turnTowards(ship: ShipState, direction: Vec3, dt: number): void {
  const spec = specOf(ship);
  const local = rotate(conjugate(ship.attitude), direction);
  const angle = Math.acos(clamp(-local.z, -1, 1));
  let axis = cross(vec(0, 0, -1), local);
  const s = length(axis);
  axis = s > 1e-4 ? scale(axis, 1 / s) : vec(0, 1, 0);
  const max = Math.min(spec.turnRate.x, spec.turnRate.y) * 1.25;
  const wanted = scale(axis, Math.min(max, angle * 2.2));
  const blend = 1 - Math.exp(-spec.turnResponse * dt);
  ship.angularVelocity = addScaled(ship.angularVelocity, sub(wanted, ship.angularVelocity), blend);
  integrateAttitude(ship, dt);
}

function integrateAttitude(ship: ShipState, dt: number): void {
  const rate = length(ship.angularVelocity);
  if (rate < 1e-7) return;
  const step = fromAxisAngle(scale(ship.angularVelocity, 1 / rate), rate * dt);
  ship.attitude = normalizeQuat(multiply(ship.attitude, step));
}

export interface ManualFlight {
  input: ControlInput;
  assist: boolean;
  stopping: boolean;
  /** Speed the cruise computer wants, or null when cruise is off. */
  cruiseSpeed: number | null;
}

/** Velocity change from the pilot's engines over `dt`, before gravity. */
export function manualThrust(ship: ShipState, flight: ManualFlight, dt: number): Vec3 {
  const spec = specOf(ship);
  const reserve = ship.fuel > 0 ? 1 : LIMP;
  const accel = spec.acceleration * reserve * (flight.input.boost ? spec.boost : 1);
  const budget = accel * dt;
  const nose = noseOf(ship);
  const v = ship.velocity;

  if (flight.stopping) return clampLength(scale(v, -1), budget);
  if (flight.cruiseSpeed !== null) {
    return clampLength(sub(scale(nose, flight.cruiseSpeed), v), budget);
  }

  let dv = scale(nose, flight.input.thrust * budget);
  if (flight.assist) {
    // Swing the direction of travel round to the nose without changing speed.
    const forward = dot(v, nose);
    const drift = addScaled(v, nose, -forward);
    const fix = clampLength(scale(drift, -1), budget);
    dv = { x: dv.x + fix.x, y: dv.y + fix.y, z: dv.z + fix.z };
    const left = addScaled(drift, fix, 1);
    const kept = Math.sqrt(Math.max(0, dot(v, v) - dot(left, left))) - Math.abs(forward);
    dv = addScaled(dv, nose, kept * (forward < 0 ? -1 : 1));
    // With the throttle closed, a crawl settles to a full stop.
    if (flight.input.thrust === 0 && length(v) < 0.02) dv = scale(v, -1);
  }
  return dv;
}

/** Fuel percentage used for a velocity change. */
export function fuelFor(ship: ShipState, dv: number, boost: boolean): number {
  return (dv / specOf(ship).deltaV) * 100 * (boost ? 1.5 : 1);
}

export interface Orbit { low: number; high: number; period: number }

/** Lowest and highest distance from the centre, and the period; or null when the path is not closed. */
export function orbitOf(position: Vec3, velocity: Vec3, mu: number): Orbit | null {
  const r = length(position);
  const energy = dot(velocity, velocity) / 2 - mu / r;
  if (!(energy < 0)) return null;
  const a = -mu / (2 * energy);
  const h = length(cross(position, velocity));
  const e = Math.sqrt(Math.max(0, 1 - (h * h) / (mu * a)));
  return { low: a * (1 - e), high: a * (1 + e), period: 2 * Math.PI * Math.sqrt(a ** 3 / mu) };
}

/** Velocity of a circular orbit from here, in the direction closest to the present motion or the nose. */
export function circularVelocity(ship: ShipState, mu: number): Vec3 {
  const r = length(ship.position);
  const up = scale(ship.position, 1 / r);
  const level = (v: Vec3) => addScaled(v, up, -dot(v, up));
  let along = level(ship.velocity);
  if (length(along) < 0.05) along = level(noseOf(ship));
  if (length(along) < 0.05) along = level(rotate(ship.attitude, vec(1, 0, 0)));
  return scale(along, Math.sqrt(mu / r) / length(along));
}
