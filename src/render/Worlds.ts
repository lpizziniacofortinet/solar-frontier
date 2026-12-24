import * as THREE from 'three';
import type { SolarSystem } from '../sim/SolarSystem';
import { BodyView, isSea } from './BodyView';
import { GroundView } from './GroundView';
import { OrbitLines } from './OrbitLines';
import { type Painted, PlanetBaker } from './PlanetBaker';
import { PortView } from './PortView';
import { StationView } from './StationView';

/** Everything to look at that belongs to one star. It is made anew after each jump. */
export class Worlds {
  readonly group = new THREE.Group();
  readonly bodies: BodyView[] = [];
  readonly stations: (StationView | PortView)[] = [];
  readonly ground: GroundView;
  readonly orbits: OrbitLines;

  private constructor(readonly starId: string, system: SolarSystem, readonly textures: Map<string, THREE.Texture>, private readonly painted: Map<string, Painted>, starlight: THREE.Color) {
    for (const body of system.bodies) {
      if (body.kind === 'star') continue;
      if (body.isStation) {
        const station = body.kind === 'port' ? new PortView(body, system) : new StationView(body);
        this.stations.push(station);
        this.group.add(station.group);
        continue;
      }
      const { map, texel } = painted.get(body.id)!;
      const view = new BodyView(body, { map, texel, clouds: painted.get(`${body.id}/clouds`)?.map, starlight });
      this.bodies.push(view);
      this.group.add(view.group);
    }
    this.ground = new GroundView(system, this.bodies);
    this.orbits = new OrbitLines(system);
    this.group.add(this.ground.mesh, this.orbits.group);
  }

  /** Paint the worlds of the system that `system` is at, one for each step. */
  static *make(gl: THREE.WebGLRenderer, system: SolarSystem, width: number, starlight: THREE.Color): Generator<{ done: number; name: string }, Worlds> {
    const starId = system.id, baker = new PlanetBaker(gl, width), painted = new Map<string, Painted>(), textures = new Map<string, THREE.Texture>();
    let finished = false;
    try {
      const globes = system.bodies.filter((b) => b.kind === 'planet' || b.kind === 'moon');
      for (const [i, body] of globes.entries()) {
        yield { done: i / globes.length, name: body.name };
        const p = baker.bake(body);
        painted.set(body.id, p);
        textures.set(body.id, p.map);
        if (!isSea(body)) continue;
        yield { done: (i + 0.5) / globes.length, name: `clouds of ${body.name}` };
        painted.set(`${body.id}/clouds`, baker.bake(body, true));
      }
      finished = true;
      return new Worlds(starId, system, textures, painted, starlight);
    } finally {
      baker.dispose();
      // Given up half way, when another system was entered first.
      if (!finished) for (const p of painted.values()) p.free();
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const p of this.painted.values()) p.free();
    for (const v of [...this.bodies, ...this.stations, this.ground, this.orbits]) v.dispose();
  }
}
