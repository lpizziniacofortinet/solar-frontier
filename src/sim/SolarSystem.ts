import type { StarDefinition } from '../data/catalogue';
import type { StationDefinition } from '../data/stations';
import { CelestialBody } from './CelestialBody';
import { type Quat, type Vec3, add, cross, distance, normalize, rotate, scale, sub, vec } from './math';
import { HOME, chartOf, starOf } from './Sector';
import { spinOf } from './Surface';
import { portSites } from './Terrain';
import { stateAt } from './OrbitalMechanics';

/** Where every body is at one instant, in heliocentric game kilometres. */
export interface Ephemeris {
  time: number;
  position: Record<string, Vec3>;
  velocity: Record<string, Vec3>;
}

const visited = new Map<string, SolarSystem>();
/** A system that the ship is not in, to look things up in. */
export function systemAt(starId: string): SolarSystem {
  let s = visited.get(starId);
  if (!s) visited.set(starId, s = new SolarSystem(starId));
  return s;
}

/** A star and everything round it. The same object is filled anew when the ship arrives at another star. */
export class SolarSystem {
  star!: StarDefinition;
  bodies: CelestialBody[] = [];
  /** Its stations and ports. */
  stations: StationDefinition[] = [];
  private index = new Map<string, CelestialBody>();

  constructor(starId: string = HOME) { this.enter(starId); }

  get id(): string { return this.star.id; }

  enter(starId: string): void {
    const chart = chartOf(starId);
    this.star = chart.star;
    this.stations = chart.stations;
    this.bodies = [];
    this.index = new Map();
    for (const def of [...chart.bodies, ...chart.stations.map((s) => s.body)]) {
      const body = new CelestialBody(def, def.parent ? this.index.get(def.parent) : undefined);
      this.bodies.push(body);
      this.index.set(body.id, body);
    }
  }

  get sun(): CelestialBody { return this.bodies[0]; }

  /** A body of this system; or of another one, for its name and nature only: it has no place here. */
  get(id: string): CelestialBody {
    const body = this.index.get(id) ?? (starOf(id) !== this.id ? systemAt(starOf(id)).index.get(id) : undefined);
    if (!body) throw new Error(`Unknown body: ${id}`);
    return body;
  }

  /** Whether it is here, and whether it is anywhere. */
  has(id: string): boolean { return this.index.has(id); }
  knows(id: string): boolean { return this.index.has(id) || systemAt(starOf(id)).index.has(id); }

  /** Pure function of time, so any past or future moment can be evaluated directly. */
  ephemeris(time: number): Ephemeris {
    const position: Record<string, Vec3> = {};
    const velocity: Record<string, Vec3> = {};
    // Parents precede their children in the data files, and stations come last.
    for (const body of this.bodies) {
      if (body.kind === 'port') {
        // Ports stand on the ground and turn with it.
        const world = body.parent!;
        const site = portSites(world.id, world.radius).find((s) => s.id === body.id)!;
        const offset = rotate(this.orientation(world, { time, position, velocity }), scale(site.dir, world.radius + site.height));
        position[body.id] = add(position[world.id], offset);
        velocity[body.id] = add(velocity[world.id], cross(spinOf(world), offset));
        continue;
      }
      if (!body.orbit || !body.parent) {
        position[body.id] = vec();
        velocity[body.id] = vec();
        continue;
      }
      const s = stateAt(body.orbit, time);
      position[body.id] = add(position[body.parent.id], body.orbitToSim(s.position));
      velocity[body.id] = add(velocity[body.parent.id], body.orbitToSim(s.velocity));
    }
    return { time, position, velocity };
  }

  /** Attitude of a body: turns its own axes into the simulation's. */
  orientation(body: CelestialBody, eph: Ephemeris): Quat {
    const toParent = body.parent ? normalize(sub(eph.position[body.parent.id], eph.position[body.id])) : vec(1, 0, 0);
    return body.orientation(eph.time, toParent);
  }

  /**
   * The innermost body whose sphere of influence contains `point`.
   * The current reference gets 10% extra reach, so the frame does not flicker at the edge.
   */
  referenceAt(point: Vec3, eph: Ephemeris, currentId: string): CelestialBody {
    let ref = this.sun;
    for (;;) {
      const inner = ref.children.find((c) =>
        distance(point, eph.position[c.id]) < c.soi * (this.isWithin(currentId, c.id) ? 1.1 : 1));
      if (!inner) return ref;
      ref = inner;
    }
  }

  private isWithin(id: string, ancestorId: string): boolean {
    for (let b: CelestialBody | undefined = this.get(id); b; b = b.parent) {
      if (b.id === ancestorId) return true;
    }
    return false;
  }
}
