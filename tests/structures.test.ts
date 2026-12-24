import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { STATIONS } from '../src/data/stations';
import { bounce } from '../src/render/structures/Bounce';
import { type Geometry, Kit, glowOf } from '../src/render/structures/Kit';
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

  it('works out more lamplight by a lamp than far from it, and more shade in a corner than on a wall', () => {
    const kit = new Kit(50);
    kit.box('hull', 60, 2, 60, 0, -1, 0);
    kit.box('hull', 2, 40, 60, -30, 20, 0);
    kit.box('light', 4, 4, 4, 20, 4, 20);
    const work = bounce(kit.merge(), glowOf({ hull: 0xffffff, trim: 0, accent: 0, light: 0xffffff }));
    let step = work.next();
    while (!step.done) step = work.next();
    const map = step.value!, { data, width, height } = map.texture.image as { data: Uint8Array; width: number; height: number };
    const at = (x: number, y: number, z: number, c: number) => {
      const [i, j, k] = [x - map.low.x, y - map.low.y, z - map.low.z].map((v) => Math.floor(v / map.cell));
      return data[((k * height + j) * width + i) * 4 + c];
    };
    expect(at(18, 7, 18, 0)).toBeGreaterThan(at(-20, 7, -20, 0) * 2);
    expect(at(-27, 3, 0, 3)).toBeGreaterThan(at(10, 7, -10, 3) * 1.5);
    expect(at(0, 30, 0, 3)).toBeLessThan(10);
  });
});
