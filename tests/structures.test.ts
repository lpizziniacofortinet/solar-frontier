import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { STATIONS } from '../src/data/stations';
import { type Geometry, Kit } from '../src/render/structures/Kit';
import { PORT_DESIGNS } from '../src/render/structures/ports';
import { STATION_DESIGNS } from '../src/render/structures/stations';

/** Call back with every corner of every triangle, in metres, and the finish it belongs to. */
function corners(geometry: Geometry, visit: (x: number, y: number, z: number, part: string) => void): number {
  let triangles = 0;
  for (const [part, g] of Object.entries(geometry)) {
    const p = (g as THREE.BufferGeometry).attributes.position;
    triangles += p.count / 3;
    for (let i = 0; i < p.count; i++) visit(p.getX(i), p.getY(i), p.getZ(i), part);
  }
  return triangles;
}

describe('stations and ports', () => {
  it('has a design for every place', () => {
    for (const { body } of STATIONS) expect(body.kind === 'port' ? PORT_DESIGNS[body.id] : STATION_DESIGNS[body.id], body.id).toBeDefined();
  });

  for (const [id, design] of Object.entries(STATION_DESIGNS)) it(`${id} leaves the way to its port open`, () => {
    const kits = [new Kit(60), new Kit(60), new Kit(60)];
    design.draw(kits[0], kits[1], kits[2]);
    let nearest = Infinity, furthest = 0, broken = 0, triangles = 0;
    for (const kit of kits) triangles += corners(kit.merge(), (x, y, z) => {
      if (!Number.isFinite(x + y + z)) broken++;
      if (y > 114) nearest = Math.min(nearest, Math.hypot(x, z));
      furthest = Math.max(furthest, Math.hypot(x, y, z));
    });
    expect(broken).toBe(0);
    expect(nearest).toBeGreaterThan(16);
    expect(furthest).toBeLessThan(500);
    expect(triangles).toBeLessThan(110_000);
  });

  for (const [id, design] of Object.entries(PORT_DESIGNS)) it(`${id} keeps its landing pad clear`, () => {
    const kit = new Kit(50);
    design.draw(kit);
    let broken = 0, blocked = 0, furthest = 0;
    const triangles = corners(kit.merge(), (x, y, z) => {
      if (!Number.isFinite(x + y + z)) broken++;
      const r = Math.hypot(x, z);
      if (y > 5.5 && r < 72) blocked++;
      furthest = Math.max(furthest, r);
    });
    expect(broken).toBe(0);
    expect(blocked).toBe(0);
    expect(furthest).toBeLessThan(750);
    expect(triangles).toBeLessThan(90_000);
  });
});
