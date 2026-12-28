import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { GRAPHICS, Pace, QUALITIES } from '../src/render/Pace';
import { KINDS, MOST, type Matter, Particles } from '../src/render/Particles';
import { STARS, starNamed } from '../src/data/catalogue';
import { NEBULAE } from '../src/data/nebulae';
import { STATIONS } from '../src/data/stations';
import { BLUEPRINTS } from '../src/render/ShipView';
import { Hull, section } from '../src/render/ships/kit';
import { Reflections } from '../src/render/Reflections';
import { soften, softness } from '../src/render/SoftShadow';

/** Feed it frames of a length for some seconds. */
const run = (pace: Pace, dt: number, seconds: number) => { for (let t = 0; t < seconds; t += dt) pace.watch(dt); };

describe('graphics that follow the frame rate', () => {
  it('leaves everything on while frames come fast enough', () => {
    const pace = new Pace();
    run(pace, 1 / 60, 60);
    expect([pace.quality.name, pace.scale, pace.spent]).toEqual(['High', 1, false]);
  });

  it('steps down through the levels before it draws very coarsely, and gives up the glow last', () => {
    const pace = new Pace(), seen: string[] = [];
    for (let i = 0; i < 40 && !pace.spent; i++) { run(pace, 1 / 30, 0.5); seen.push(pace.quality.name); if (pace.scale < 0.69) expect(pace.quality.name).toBe('Low'); }
    expect([...new Set(seen)]).toEqual(['High', 'Medium', 'Low']);
    expect(pace.spent).toBe(true);
  });

  it('keeps to a level that the pilot chose', () => {
    const pace = new Pace();
    expect(pace.choose('medium')).toBe(true);
    expect(pace.choose('medium')).toBe(false);
    run(pace, 1 / 30, 20);
    expect(pace.quality.name).toBe('Medium');
    expect(pace.scale).toBeCloseTo(0.62);
  });

  it('starts over when another level is chosen, and ignores the time a hidden tab was away', () => {
    const pace = new Pace();
    run(pace, 1 / 30, 30);
    pace.choose('high');
    expect([pace.quality.name, pace.scale, pace.spent]).toEqual(['High', 1, false]);
    expect(pace.watch(4)).toBe(false);
    expect(GRAPHICS.length).toBe(QUALITIES.length + 1);
  });
});

describe('the finest wear', () => {
  it('is left out at Low only', () => { expect(QUALITIES.map((q) => q.wear)).toEqual([false, true, true]); });
  it('comes with grown stations at other stars, and never round the Sun', () => { for (const s of STATIONS) expect(s.body.paint).toBeUndefined(); });
});

describe('relief from orbit and shafts of light', () => {
  it('are left out at Low, and grow finer with each level', () => {
    for (const key of ['horizon', 'cast', 'shafts'] as const) {
      const [low, medium, high] = QUALITIES.map((q) => q[key]);
      expect(low).toBe(0);
      expect(medium).toBeGreaterThan(0);
      expect(high).toBeGreaterThan(medium);
    }
  });
});

describe('sparks and gas', () => {
  const still = new THREE.Vector3(), here = (cloud: Particles, i = 0) => (cloud as unknown as { at: Float32Array }).at.slice(i * 3, i * 3 + 3);
  it('are fewer at the lower levels', () => {
    const shares = QUALITIES.map((q) => q.sparks);
    expect([...shares].sort((a, b) => a - b)).toEqual(shares);
    const cloud = new Particles(1);
    cloud.share = 0.35;
    for (let i = 0; i < 50; i++) cloud.emit('fire', { at: still, count: 500, size: 1 });
    expect(cloud.count).toBe(cloud.room);
    expect(cloud.room).toBeLessThan(MOST * 0.36);
  });
  it('die away, each kind in its own time', () => {
    const cloud = new Particles(1);
    for (const kind of Object.keys(KINDS) as Matter[]) cloud.emit(kind, { at: still, count: 20, size: 1 });
    expect(cloud.count).toBe(20 * Object.keys(KINDS).length);
    for (let i = 0; i < 60 * 8; i++) cloud.step(1 / 60, still);
    expect(cloud.count).toBe(0);
  });
  it('stay behind when the ship speeds up', () => {
    const cloud = new Particles(1);
    cloud.emit('ember', { at: still, count: 1, size: 1 });
    // One second at 30 m/s2 forwards leaves it 15 m behind.
    for (let i = 0; i < 60; i++) cloud.step(1 / 60, new THREE.Vector3(0, 0, -0.5));
    expect(here(cloud)[2]).toBeCloseTo(15.25, 1);
  });
  it('give off no light and hide nothing at the end of their lives', () => {
    const out = [0, 0, 0, 0];
    for (const kind of Object.values(KINDS)) { kind.look(1, out); for (const v of out) expect(v).toBeCloseTo(0, 6); }
  });
});

describe('clouds in the sky', () => {
  it('hang only over stars that there are, and never over the Sun', () => {
    for (const id of Object.keys(NEBULAE)) expect(starNamed(id)).toBeDefined();
    expect(NEBULAE.sol).toBeUndefined();
    expect(Object.keys(NEBULAE).length).toBeLessThan(STARS.length / 2);
  });
  it('stay faint enough for stars and ships to be seen before them', () => {
    for (const n of Object.values(NEBULAE)) for (const v of [n.bright, n.dark, n.threads]) { expect(v).toBeGreaterThan(0); expect(v).toBeLessThanOrEqual(1); }
    for (const n of Object.values(NEBULAE)) expect(n.bright).toBeLessThanOrEqual(0.8);
  });
  it('hold still at Low and drift above it', () => { expect(QUALITIES.map((q) => q.clouds)).toEqual([0, 1, 2]); });
});

describe('soft shadows', () => {
  it('carry the samples and the widening in one number', () => {
    const n = softness(0.03, 90, 42, 24, 14);
    expect(Math.floor(n)).toBe(1424);
    expect(n % 1).toBeCloseTo((90 * Math.tan(0.03)) / 42, 3);
    expect(softness(1.5, 90, 1, 8, 0) % 1).toBeLessThan(1);
  });
  it('soften more under a larger Sun', () => {
    const light = new THREE.DirectionalLight(), at = (angle: number) => { soften(light, angle, 12, 8); return light.shadow.radius % 1; };
    expect(at(0.03)).toBeGreaterThan(at(0.005));
  });
});

/** Six times the volume inside a closed skin: positive when its triangles face outwards. */
function volume(g: THREE.BufferGeometry): number {
  const p = g.attributes.position, [a, b, c] = [0, 1, 2].map(() => new THREE.Vector3());
  let sum = 0;
  for (let i = 0; i < p.count; i += 3) sum += a.fromBufferAttribute(p, i).dot(b.fromBufferAttribute(p, i + 1).cross(c.fromBufferAttribute(p, i + 2)));
  return sum;
}

describe('reflections', () => {
  it('are left out at Low and take more steps the higher the level', () => {
    const [low, medium, high] = QUALITIES.map((q) => q.rays);
    expect(low).toBe(0);
    expect(medium).toBeGreaterThan(0);
    expect(high).toBeGreaterThan(medium);
  });
  it('find a point where the last frame showed it, however the camera has turned since', () => {
    const mirrors = new Reflections(), camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 100), point = new THREE.Vector3(1, 0.5, -8);
    camera.updateMatrixWorld();
    const shown = point.clone().project(camera);
    mirrors.begin(new THREE.Texture(), 8);
    mirrors.use(camera);
    expect(mirrors.uniforms.uRays.value).toBe(0); // there is no frame before the first
    mirrors.keep([camera]);
    camera.rotation.set(0.1, 0.3, 0);
    camera.updateMatrixWorld();
    mirrors.use(camera);
    expect(mirrors.uniforms.uRays.value).toBe(8);
    const found = point.clone().applyMatrix4(camera.matrixWorldInverse).applyMatrix4(mirrors.uniforms.uPast.value);
    expect(found.distanceTo(shown)).toBeLessThan(1e-6);
  });
});

describe('ship hulls', () => {
  it('face outwards whichever way round their sections run', () => {
    const rings = [section(1, 1, -2), section(1, 1, 2)];
    expect(volume(new Hull().loft(rings).build())).toBeGreaterThan(0);
    expect(volume(new Hull().loft(rings.map((r) => [...r].reverse())).build())).toBeGreaterThan(0);
    expect(Object.keys(BLUEPRINTS).length).toBe(6);
  });
});
