import * as THREE from 'three';
import type { Snapshot } from '../core/Simulation';
import { FRAMES, PAD_FRAMES, type Approach } from '../sim/Approach';
import type { RockFix } from '../core/MinerDesk';
import { type Vec3, add, addScaled, cross, dot, length, normalize, rotate, scale, sub } from '../sim/math';
import { type Rig, storedIn } from '../sim/Rigs';
import type { SolarSystem } from '../sim/SolarSystem';
import { east, groundRadius } from '../sim/Surface';
import { glowSprite } from './ShipView';
import { finishes, Kit } from './structures/Kit';
import { Surroundings } from './weather';

const v3 = (v: Vec3) => new THREE.Vector3(v.x, v.y, v.z);

/** Square frames of light that mark the way in for a pilot who flies by hand. They hang in space, in kilometres. */
export class LaneView {
  readonly group = new THREE.Group();
  private readonly frames: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];

  constructor() {
    // Corners only, so that a frame reads as a gate and not as a wall.
    const c: number[] = [], bar = (x0: number, y0: number, x1: number, y1: number) => c.push(x0, y0, 0, x1, y0, 0, x1, y1, 0, x0, y0, 0, x1, y1, 0, x0, y1, 0);
    for (const x of [-1, 1]) for (const y of [-1, 1]) { bar(x, y, x * 0.55, y * 0.97); bar(x, y * 0.97, x * 0.97, y * 0.55); }
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(c, 3));
    for (let i = 0; i < FRAMES.length; i++) {
      const f = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x6fd9e4, side: THREE.DoubleSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      f.frustumCulled = false;
      this.frames.push(f);
      this.group.add(f);
    }
  }

  /** `origin` is where the frame of the approach has its centre. */
  update(a: Approach | null, origin: Vec3, eye: Vec3, seconds: number): void {
    this.group.visible = !!a;
    if (!a) return;
    const places = a.port ? PAD_FRAMES : FRAMES, turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), v3(a.out));
    this.frames.forEach((f, i) => {
      f.visible = i < places.length;
      if (!f.visible) return;
      const at = sub(add(origin, addScaled(a.goal, a.out, places[i])), eye), d = length(at);
      f.position.copy(v3(at));
      f.quaternion.copy(turn);
      f.scale.setScalar((a.port ? 0.05 : 0.04) + places[i] * 0.09);
      // A light runs along them towards the place, and they fade as the ship goes through.
      const run = (seconds * 1.2 + i / places.length) % 1;
      f.material.opacity = Math.min(1, d / 0.05) * (0.35 + 0.65 * (1 - run) ** 3) * (places[i] < a.left + 0.02 ? 1 : 0.25);
      f.material.color.set(a.aside < Math.max(0.02, a.left * 0.1) ? 0x82e09a : 0x6fd9e4);
    });
  }
}

/** The mining laser, the glare where it bites, and the grit that flies off. */
export class CutterView {
  readonly group = new THREE.Group();
  private readonly beam: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
  private readonly glare = glowSprite(0xffb066, 1);
  private readonly heart = glowSprite(0xfff0d8, 1);
  private readonly grit: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  private readonly bits = Array.from({ length: 70 }, () => ({ at: new THREE.Vector3(), way: new THREE.Vector3(), age: 9 }));
  private next = 0;

  constructor() {
    // Thin and unlit where it leaves the ship, or it would fill the windshield.
    const rod = new THREE.CylinderGeometry(1, 0.12, 1, 10, 12, true).translate(0, 0.5, 0), y = rod.attributes.position, shade: number[] = [];
    for (let i = 0; i < y.count; i++) { const s = Math.min(1, y.getY(i) * 3); shade.push(s, s, s); }
    rod.setAttribute('color', new THREE.Float32BufferAttribute(shade, 3));
    this.beam = new THREE.Mesh(rod, new THREE.MeshBasicMaterial({ color: 0xffa64d, vertexColors: true, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    this.grit = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.bits.length * 3), 3)),
      new THREE.PointsMaterial({ color: 0xffc58a, size: 2.4, sizeAttenuation: false, transparent: true, depthWrite: false }));
    for (const o of [this.beam, this.grit]) o.frustumCulled = false;
    this.group.add(this.beam, this.glare, this.heart, this.grit);
  }

  update(on: boolean, fix: RockFix | null, frame: Snapshot, eye: Vec3, seconds: number, dt: number): void {
    this.group.visible = on && !!fix;
    if (!on || !fix) return;
    const nose = rotate(frame.attitude, { x: 0, y: 0, z: -1 }), under = rotate(frame.attitude, { x: 0, y: -1, z: 0 });
    // It leaves the ship under the nose.
    const from = sub(addScaled(addScaled(frame.shipPosition, nose, 0.02), under, 0.0035), eye);
    const to = sub(fix.rock.at, frame.shipPosition), way = normalize(to), hit = sub(addScaled(frame.shipPosition, addScaled(scale(nose, 0.6), way, 0.4), fix.gap + fix.rock.size * 0.015), eye);
    const a = v3(from), b = v3(hit), along = b.clone().sub(a), l = along.length();
    this.beam.position.copy(a);
    this.beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.divideScalar(l));
    const w = 0.0007 * (1 + 0.25 * Math.sin(seconds * 71));
    this.beam.scale.set(w, l, w);
    this.glare.position.copy(b); this.heart.position.copy(b);
    this.glare.scale.setScalar(b.length() * (0.10 + 0.02 * Math.sin(seconds * 53))); this.heart.scale.setScalar(b.length() * 0.035);
    const p = this.grit.geometry.attributes.position;
    for (let k = 0; k < 2; k++) {
      const bit = this.bits[this.next = (this.next + 1) % this.bits.length];
      bit.at.copy(v3(addScaled(sub(add(hit, eye), fix.rock.at), way, 0)));
      bit.way.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.22).addScaledVector(v3(way), -0.12);
      bit.age = 0;
    }
    this.bits.forEach((bit, i) => {
      bit.age += dt;
      bit.at.addScaledVector(bit.way, dt);
      const at = bit.age > 1.6 ? hit : { x: bit.at.x + fix.rock.at.x - eye.x, y: bit.at.y + fix.rock.at.y - eye.y, z: bit.at.z + fix.rock.at.z - eye.z };
      p.setXYZ(i, at.x, at.y, at.z);
    });
    p.needsUpdate = true;
  }
}

/** The mining rigs that the pilot has left on the ground: a drill mast on three legs, a bunker and a lamp. */
export class RigView {
  readonly group = new THREE.Group();
  private readonly built = new Map<number, { group: THREE.Group; drill: THREE.Object3D; lamp: THREE.Sprite; around: Surroundings }>();

  constructor(private readonly system: SolarSystem) {}

  private build(id: number) {
    const group = new THREE.Group(), drill = new THREE.Group(), around = new Surroundings(), kit = new Kit(8), bit = new Kit(8);
    for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; kit.beam('steel', [Math.cos(a) * 5.5, -1, Math.sin(a) * 5.5], [Math.cos(a) * 0.9, 13, Math.sin(a) * 0.9], 0.5, 6); kit.tube('dark', 1.1, 1.3, 0.8, Math.cos(a) * 5.5, 0.1, Math.sin(a) * 5.5, 10); }
    kit.ring('trim', 3.2, 0.22, 0, 6.4, 0, 18, 6); kit.tube('hull', 1.5, 1.7, 2.6, 0, 13.4, 0, 12); kit.tube('trim', 1.56, 1.56, 0.4, 0, 12.6, 0, 12); kit.beam('steel', [0, 14.6, 0], [0, 17.5, 0], 0.2);
    // The bunker, with its hopper and a pipe from the drill.
    kit.box('hull', 5, 4.4, 7, 9.5, 2.5, 0); kit.box('trim', 5.1, 0.5, 7.1, 9.5, 3.9, 0); kit.box('dark', 5.3, 0.8, 7.3, 9.5, 0.2, 0); for (const z of [-2.4, 0, 2.4]) kit.box('steel', 0.3, 4, 0.5, 12.1, 2.5, z);
    kit.beam('steel', [1.4, 2.6, 0], [7.4, 5.2, 0], 0.8, 8); kit.box('light', 0.2, 0.7, 1.6, 6.96, 3, 2);
    kit.cells(4.6, 6.6, 9.5, 5.4, 0, 3);
    bit.tube('steel', 0.45, 0.45, 13, 0, 6.5, 0, 10); for (let i = 0; i < 9; i++) bit.box('trim', 1.7, 0.18, 0.4, 0, 0.8 + i * 0.7, 0, i * 0.7); bit.tube('dark', 0.9, 0.2, 1.6, 0, 0.4, 0, 10);
    const paint = finishes({ hull: 0xd8d2c4, trim: 0xe0862a, accent: 0x3f6f74, light: 0xffc884 }, around);
    for (const [k, home] of [[kit, group], [bit, drill]] as const) for (const [part, g] of Object.entries(k.merge())) home.add(new THREE.Mesh(g, paint[part as keyof typeof paint]));
    const lamp = glowSprite(0xffb547, 1);
    lamp.position.set(0, 18, 0);
    group.add(drill, lamp);
    group.scale.setScalar(0.001);
    this.group.add(group);
    const made = { group, drill, lamp, around };
    this.built.set(id, made);
    return made;
  }

  update(rigs: Rig[], frame: Snapshot, eye: Vec3, seconds: number, time: number): void {
    for (const [id, b] of this.built) if (!rigs.some((r) => r.id === id)) { this.group.remove(b.group); this.built.delete(id); }
    for (const rig of rigs) {
      if (!this.system.has(rig.bodyId)) { const far = this.built.get(rig.id); if (far) far.group.visible = false; continue; }
      const world = this.system.get(rig.bodyId), turn = this.system.orientation(world, frame.eph), up = rotate(turn, rig.site);
      const at = sub(add(frame.eph.position[world.id], scale(up, groundRadius(world, up, turn))), eye), d = length(at), seen = this.built.get(rig.id);
      if (d > 60 || dot(up, normalize(sub(eye, frame.eph.position[world.id]))) < 0.5) { if (seen) seen.group.visible = false; continue; }
      const b = seen ?? this.build(rig.id), e = east(up, world);
      b.group.visible = true;
      b.group.position.copy(v3(at));
      b.group.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(v3(e), v3(up), v3(scale(cross(up, e), -1))));
      const sun = v3(eye).normalize().negate(), high = Math.max(0, v3(up).dot(sun));
      b.around.look(b.group.quaternion, v3(at).multiplyScalar(-1000), sun, v3(up).negate(), 1, new THREE.Color(world.def.color).multiplyScalar(0.7 * high ** 0.7), new THREE.Color(0, 0, 0));
      const busy = storedIn(rig, time) < storedIn(rig, time + 3600) - 1e-6;
      if (busy) b.drill.rotation.y = seconds * 5;
      b.lamp.material.opacity = seconds % 2 < 0.3 ? 1 : 0.15;
      b.lamp.scale.setScalar(Math.max(6, d * 8));
    }
  }
}
