import type { CelestialBody } from './CelestialBody';

/** Scale height of the air, in body radii; the same figure as in render/airShader.ts. */
const SCALE = 0.006;

/** How thick the air is at a distance from a body's centre: 1 at the ground on Earth, 0 where there is none. */
export function airDensity(body: CelestialBody, r: number): number {
  const thickness = body.def.atmosphere?.[3] ?? 0;
  const high = r / body.radius - 1;
  return thickness === 0 || high > SCALE * 9 ? 0 : thickness * Math.exp(-Math.max(0, high) / SCALE);
}
