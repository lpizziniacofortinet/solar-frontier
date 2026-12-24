import type { DockingState } from '../core/GameState';
import type { CelestialBody } from './CelestialBody';
import {
  type Vec3, add, addScaled, clampLength, dot, length, normalize, perpendicular, rotate, scale, sub, vec,
} from './math';
import { type ShipState, specOf, noseOf } from './Spacecraft';

/** Distances from the station's centre, km. */
export const DOCK_DISTANCE = 0.21;
export const GATE_DISTANCE = 1.3;
export const DOCKING_RANGE = 10;
/** Fastest approach that traffic control accepts, km/s. */
export const DOCKING_SPEED = 0.5;

/** The spin axis, which the docking port looks along. It keeps still while the wheel turns. */
export const dockingAxis = (station: CelestialBody): Vec3 => rotate(station.tilt, vec(0, 1, 0));

export interface DockingStep { dv: Vec3; heading: Vec3; done: boolean }

/**
 * The docking computer, for one integration step in the station's frame. Inbound it flies to
 * a gate in front of the port, lines up, and glides in. Outbound it backs away to the gate.
 */
export function dockingGuidance(docking: DockingState, ship: ShipState, station: CelestialBody, dt: number): DockingStep {
  const axis = dockingAxis(station);
  const inward = scale(axis, -1);
  const gate = scale(axis, GATE_DISTANCE);
  let goal = gate;
  let top = 0.4;
  let heading = normalize(sub(gate, ship.position));

  if (docking.phase === 'gate') {
    // Go round the wheel, not through it: aim beside the station while it is in the way.
    const path = sub(gate, ship.position);
    const dir = normalize(path);
    const along = -dot(ship.position, dir);
    const closest = addScaled(ship.position, dir, along);
    if (along > 0 && along < length(path) && length(closest) < 0.75) {
      const flat = addScaled(ship.position, axis, -dot(ship.position, axis));
      const side = length(flat) > 0.05 ? normalize(flat) : perpendicular(axis);
      goal = scale(side, 1.2);
      // Once abreast of the wheel, carry on over its edge to the gate.
      if (length(sub(ship.position, goal)) < 0.4) goal = add(scale(side, 0.9), scale(axis, 0.7));
      heading = normalize(sub(goal, ship.position));
    }
    if (length(sub(ship.position, gate)) < 0.3) heading = inward;
    if (length(sub(ship.position, gate)) < 0.03 && length(ship.velocity) < 0.03 && dot(noseOf(ship), inward) > 0.999) {
      docking.phase = 'final';
    }
  }
  if (docking.phase === 'final') { goal = scale(axis, DOCK_DISTANCE); top = 0.12; heading = inward; }
  if (docking.phase === 'launch') { goal = gate; top = 0.15; heading = inward; }

  const toGoal = sub(goal, ship.position);
  const d = length(toGoal);
  const speed = Math.min(top, d / 1.2 + 0.002);
  const wanted = scale(normalize(toGoal), speed);
  const dv = clampLength(sub(wanted, ship.velocity), specOf(ship).acceleration * dt);
  const done = (docking.phase === 'final' && d < 0.004) || (docking.phase === 'launch' && d < 0.1);
  return { dv, heading, done };
}
