import * as THREE from 'three';
import type { CelestialBody } from '../sim/CelestialBody';
import type { Ephemeris } from '../sim/SolarSystem';
import type { Vec3 } from '../sim/math';
import { plumes, strobes } from './Effects';
import { Surroundings } from './weather';
import { type Bounce, type Lamp, bounce } from './structures/Bounce';
import { type Kit, type Palette, finishes, furnish, glowOf } from './structures/Kit';

/** The air and light where the viewer is. */
export interface Light { daylight: number; sunlight: THREE.Color; seen: number }

const v3 = (v: Vec3): THREE.Vector3 => new THREE.Vector3(v.x, v.y, v.z);

/** Milliseconds a frame may spend on working out lamplight. */
const BUDGET = 3;
/** Places waiting for their lamplight, nearest wish first. */
const waiting: Structure[] = [];

/** Give back the graphics memory of everything in a group. */
export function discard(group: THREE.Group): void {
  group.traverse((o) => {
    if (o instanceof THREE.Mesh || o instanceof THREE.Points) o.geometry.dispose();
    // All sprites share one geometry, which stays.
    else if (!(o instanceof THREE.Sprite)) return;
    for (const m of [o.material].flat()) m.dispose();
  });
}

/** The part of a station that turns together, or a whole port: its meshes, what surrounds them, and its own lamplight. */
export class Structure {
  readonly around = new Surroundings();
  /** The light on steam. */
  private readonly steam = { value: new THREE.Color(1, 1, 1) };
  private work: Generator<void, Bounce | null> | null;
  /** The finished light map, for others that want to draw with it. */
  onLit: ((b: Bounce) => void) | null = null;

  constructor(readonly group: THREE.Group, kit: Kit, palette: Palette, standing: boolean, lamps: Lamp[] = []) {
    const geometry = kit.merge();
    furnish(group, geometry, finishes(palette, this.around));
    const warning = strobes(geometry, standing);
    if (warning) group.add(warning);
    const steam = plumes(kit.vents, this.steam);
    if (steam.length) group.add(...steam);
    this.work = bounce(geometry, glowOf(palette), lamps);
    waiting.push(this);
  }

  dispose(): void {
    this.work = null;
    const place = waiting.indexOf(this);
    if (place >= 0) waiting.splice(place, 1);
    this.around.uniforms.uBounce.value?.dispose();
    discard(this.group);
  }

  /** Carry on with the light map for a few milliseconds. True when it is finished. */
  step(until: number): boolean {
    while (this.work && performance.now() < until) {
      const { done, value } = this.work.next();
      if (!done) continue;
      this.work = null;
      if (value) { this.around.light(value); this.onLit?.(value); }
    }
    return !this.work;
  }

  /** `turn` is how the structure stands in the world and `eye` where the viewer is from it, in metres. */
  update(turn: THREE.Quaternion, eye: THREE.Vector3, body: CelestialBody, eph: Ephemeris, light: Light, dt: number): void {
    const at = v3(eph.position[body.id]), sun = at.clone().normalize().negate(), parent = body.parent!;
    const down = v3(eph.position[parent.id]).sub(at), d = down.length();
    down.divideScalar(d);
    const port = body.kind === 'port', size = port ? 1 : Math.min(0.999, parent.radius / d);
    // A place on the ground sees ground lit as brightly as the Sun stands high; one in orbit sees part of a lit globe.
    const lit = port ? Math.max(0, -down.dot(sun)) ** 0.7 * light.seen : Math.max(0, 0.5 - 0.5 * down.dot(sun));
    const ground = new THREE.Color(parent.def.color), air = parent.def.atmosphere;
    const world = ground.clone().multiplyScalar(lit * (port ? 0.7 : 0.95));
    const sky = new THREE.Color(0, 0, 0);
    if (port) {
      world.multiply(light.sunlight);
      if (air) sky.setRGB(air[0], air[1], air[2]).multiplyScalar(0.75 * light.daylight);
    }
    this.around.look(turn, eye, sun, down, size, world, sky);
    const seen = this.around.uniforms.uBounceSeen.value;
    if (!this.work && seen.x < 1) seen.x = Math.min(1, seen.x + dt * 1.2);
    this.around.uniforms.uLamps.value = port ? 1.5 - 1.05 * Math.min(1, Math.max(0, -down.dot(sun)) * 5) * light.seen : 1.15 - 0.35 * light.seen;
    const high = port ? Math.max(0, -down.dot(sun)) : 1;
    this.steam.value.copy(light.sunlight).multiplyScalar(light.seen * (0.25 + 0.75 * Math.min(1, high * 3)) * 0.85).add(sky.multiplyScalar(0.35)).addScalar(0.05);
  }
}

/** Spend a little time on the light maps still to be made. Call once a frame. */
export function lampWork(): void {
  if (waiting.length && waiting[0].step(performance.now() + BUDGET)) waiting.shift();
}
