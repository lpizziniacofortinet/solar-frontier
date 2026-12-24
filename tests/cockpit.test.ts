import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CockpitCamera } from '../src/cockpit/CockpitCamera';
import { buildCockpit } from '../src/cockpit/CockpitGeometry';
import type { CockpitMaterials } from '../src/cockpit/CockpitMaterials';
import { VIEW } from '../src/cockpit/config';
import { Painter } from '../src/cockpit/CockpitScreens';

const plain = new THREE.MeshBasicMaterial();
const materials = { finish: new Proxy({}, { get: () => plain }), glass: plain } as unknown as CockpitMaterials;
const parts = buildCockpit(materials);
const solid = [...parts.solid, ...parts.throttle.children, ...parts.stick.children] as THREE.Mesh[];
for (const m of [parts.throttle, parts.stick]) m.updateMatrixWorld(true);

/** Points of a display that something solid hides from `eye`. */
function hidden(name: keyof typeof parts.screens, eye: THREE.Vector3): number {
  const screen = new THREE.Mesh(parts.screens[name], plain), p = parts.screens[name].attributes.position, ray = new THREE.Raycaster();
  let count = 0;
  for (let i = 0; i < p.count; i += 3) {
    const at = [0, 1, 2].reduce((s, k) => s.add(new THREE.Vector3().fromBufferAttribute(p, i + k)), new THREE.Vector3()).divideScalar(3);
    ray.set(eye, at.clone().sub(eye).normalize());
    const [own] = ray.intersectObject(screen);
    const [other] = ray.intersectObjects(solid, false);
    if (!own || (other && other.distance < own.distance)) count++;
  }
  return count;
}

describe('cockpit', () => {
  it('hides no display from the pilot', () => {
    for (const name of Object.keys(parts.screens) as (keyof typeof parts.screens)[]) {
      for (const y of [0, VIEW.rise]) expect([name, hidden(name, new THREE.Vector3(0, y, 0))]).toEqual([name, 0]);
    }
  });

  it('frames the view ahead without blocking it', () => {
    const ray = new THREE.Raycaster();
    for (const [x, y] of [[0, 0], [0, 0.15], [0, -0.15], [0.4, 0], [-0.4, 0], [0.3, 0.2], [-0.3, -0.1]]) {
      ray.set(new THREE.Vector3(), new THREE.Vector3(x, y, -1).normalize());
      expect(ray.intersectObjects(parts.solid, false)).toEqual([]);
    }
  });

  it('turns the head with the mouse, within limits, and looks ahead again', () => {
    const head = new CockpitCamera(), nose = () => new THREE.Vector3(0, 0, -1).applyQuaternion(head.quaternion);
    const settle = () => { for (let i = 0; i < 200; i++) head.update(1.6, 1 / 60); };
    settle();
    const ahead = nose();
    head.look(200, 0, 1); settle();
    expect(nose().x).toBeGreaterThan(0.3);
    head.look(0, -99999, 1); settle();
    expect(Math.asin(nose().y)).toBeLessThan(((VIEW.up + VIEW.pitch) * Math.PI) / 180 + 0.01);
    head.recentre(); settle();
    expect(nose().distanceTo(ahead)).toBeLessThan(1e-3);
  });

  it('leans in until the lower console fills most of the view, in any window shape', () => {
    for (const aspect of [0.7, 1.33, 1.6, 2.4]) {
      const head = new CockpitCamera();
      head.leaning = true;
      for (let i = 0; i < 200; i++) head.update(aspect, 1 / 60);
      const camera = new THREE.PerspectiveCamera(head.fov, aspect, 0.04, 10);
      camera.position.copy(head.position); camera.quaternion.copy(head.quaternion); camera.updateMatrixWorld();
      const p = parts.screens.console.attributes.position;
      let reach = 0;
      for (let i = 0; i < p.count; i++) { const q = new THREE.Vector3().fromBufferAttribute(p, i).project(camera); reach = Math.max(reach, Math.abs(q.x), Math.abs(q.y)); }
      expect(reach).toBeGreaterThan(0.75);
      expect(reach).toBeLessThan(1);
      expect(hidden('console', head.position)).toBe(0);
    }
  });

  it('gives the same drawing steps for the same contents', () => {
    const draw = (hover: string | null, n: number) => { const p = new Painter(hover); p.text(0, 0, String(n)); p.button('go', 0, 0, 90, 30, 'Go', { run: () => {} }); return JSON.stringify(p.ops); };
    expect(draw(null, 1)).toBe(draw(null, 1));
    expect(draw(null, 2)).not.toBe(draw(null, 1));
    expect(draw('go', 1)).not.toBe(draw(null, 1));
  });
});
