import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CelestialBody } from '../sim/CelestialBody';
import { plated, wrapPanels } from './plating';
import { glowSprite } from './ShipView';
import type { Ephemeris } from '../sim/SolarSystem';
import { type Vec3, sub } from '../sim/math';

type Part = 'hull' | 'dark' | 'trim' | 'steel' | 'panel' | 'light' | 'guide';

/** Metres covered by one sheet of hull plates: large enough to read as decks and sections. */
const PLATE = 60;

/** Station geometry in metres. The docking port faces +Y, which is also the spin axis. */
function build(): { wheel: Record<string, THREE.BufferGeometry>; core: Record<string, THREE.BufferGeometry> } {
  const collect = () => {
    const parts: Partial<Record<Part, THREE.BufferGeometry[]>> = {};
    const add = (part: Part, g: THREE.BufferGeometry) => { (parts[part] ??= []).push(g.userData.plated ? g : wrapPanels(g, PLATE)); };
    const merge = () => Object.fromEntries(Object.entries(parts).map(([k, list]) => [k, mergeGeometries(list)!]));
    return { add, merge };
  };
  const wheel = collect(), core = collect();
  const radius = 270, sides = 16;

  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    const length = 2 * radius * Math.tan(Math.PI / sides);
    // Plates are laid on before a section is turned into place, so that they follow its walls.
    const place = (g: THREE.BufferGeometry, r: number, y = 0) => {
      const laid = wrapPanels(g.translate(0, y, i * 23), PLATE).translate(r, 0, -i * 23).rotateY(a);
      laid.userData.plated = true;
      return laid;
    };
    const box = (part: Part, w: number, h: number, d: number, x: number, y: number, z: number) =>
      wheel.add(part, place(new THREE.BoxGeometry(w, h, d).translate(0, 0, z), radius + x, y));
    // Alternate modules differ in depth so that the turning of the wheel can be seen.
    const deep = i % 4 === 0;
    const w = deep ? 62 : 46, h = deep ? 78 : 56, l = length * 0.93;
    box('hull', w, h, l, 0, 0, 0);
    box('dark', 32, 40, length * 1.08, 0, 0, 0);
    // Frames round both ends of a module, and stringers along its outer wall.
    for (const s of [-1, 1]) {
      box(deep ? 'trim' : 'hull', w + 4, h + 4, 5, 0, 0, s * (l / 2 - 3));
      box('steel', w + 2.4, h + 2.4, 1.6, 0, 0, s * (l / 2 - 11));
      box('steel', 2.4, 2.4, l - 14, w / 2, s * (h / 2 - 5), 0);
      box('dark', w * 0.62, 3, l * 0.7, 0, s * (h / 2 + 0.6), 0);
      // Pipes on the way through the joint.
      for (const x of [-10, 8]) wheel.add('steel', place(new THREE.CylinderGeometry(1.6, 1.6, length * 1.1, 6).rotateX(Math.PI / 2), radius + x, s * 22));
    }
    for (const y of [-12, 0, 12]) {
      box('dark', 1, 5.4, l - 26, w / 2 + 0.1, y, 0);
      for (let k = 0; k < 14; k++) {
        if ((i * 7 + k * 3 + y + ((i * k) % 4)) % 5 === 0) continue; // some rooms are dark
        box('light', 1.5, 2.6, 3.2, w / 2 + 0.3, y, (k - 6.5) * 5.9);
      }
    }
    for (const s of [-1, 1]) for (let k = 0; k < 7; k++) if ((i + k * 2) % 3) box('light', 1.6, 1, 6, w / 2 - 6, s * (h / 2 + 0.2), (k - 3) * 12);
    // On top: a radiator, a service house or an aerial, by turns.
    if (i % 4 === 2) {
      for (let k = 0; k < 6; k++) box('steel', 26, 9, 0.8, -4, h / 2 + 4, (k - 2.5) * 7);
    } else if (i % 2) {
      box('hull', 16, 8, 22, -6, h / 2 + 4, 12);
      box('dark', 9, 5, 12, -4, h / 2 + 2, -20);
      box('steel', 0.9, 30, 0.9, 8, h / 2 + 15, -30);
      box('guide', 1.8, 1.8, 1.8, 8, h / 2 + 31, -30);
    } else {
      wheel.add('steel', place(new THREE.CylinderGeometry(6, 6, 34, 10).rotateX(Math.PI / 2), radius - 8, h / 2 + 4));
      wheel.add('steel', place(new THREE.CylinderGeometry(6, 6, 34, 10).rotateX(Math.PI / 2), radius - 22, h / 2 + 4));
    }
    box('hull', 5, 26, 34, -w / 2 - 2, 0, 0);
  }
  // Spokes: a lift shaft with collars, and an open truss beside it.
  for (let i = 0; i < 4; i++) {
    const turn = (g: THREE.BufferGeometry) => { const laid = wrapPanels(g, PLATE).rotateY((i * Math.PI) / 2); laid.userData.plated = true; return laid; };
    wheel.add('hull', turn(new THREE.CylinderGeometry(9, 12, radius - 60, 12).rotateZ(Math.PI / 2).translate((radius + 20) / 2, 0, 0)));
    for (let k = 0; k < 6; k++) wheel.add(k % 2 ? 'steel' : 'dark', turn(new THREE.CylinderGeometry(13, 13, 3, 12).rotateZ(Math.PI / 2).translate(62 + k * 34, 0, 0)));
    for (const s of [-1, 1]) for (const e of [-1, 1]) wheel.add('steel', turn(new THREE.BoxGeometry(radius - 66, 1.4, 1.4).translate((radius + 20) / 2, s * 19, e * 7)));
    for (let k = 0; k < 11; k++) for (const s of [-1, 1]) {
      wheel.add('steel', turn(new THREE.BoxGeometry(1.1, 1.1, 14).translate(56 + k * 18.5, s * 19, 0)));
      wheel.add('steel', turn(new THREE.BoxGeometry(1, 1, 22).rotateY((k % 2 ? 1 : -1) * 0.88).translate(65 + k * 18.5, s * 19, 0)));
    }
    for (let k = 0; k < 9; k++) if ((i + k) % 4) wheel.add('light', turn(new THREE.BoxGeometry(3, 1.2, 0.8).translate(70 + k * 20, 3, 11.4)));
  }
  wheel.add('dark', new THREE.CylinderGeometry(48, 48, 44, 24));
  for (const y of [-19, 0, 19]) wheel.add('steel', new THREE.CylinderGeometry(50, 50, 3, 24).translate(0, y, 0));

  core.add('hull', new THREE.CylinderGeometry(36, 36, 170, 24).translate(0, -10, 0));
  for (const y of [-88, -60, -36, 34, 58]) core.add('steel', new THREE.CylinderGeometry(38, 38, 3, 24).translate(0, y, 0));
  for (let i = 0; i < 12; i++) for (const y of [-70, -48, 46]) if ((i * 5 + y) % 4) core.add('light', new THREE.BoxGeometry(6, 2.2, 1.4).translate(0, y, 36).rotateY((i / 12) * Math.PI * 2));
  core.add('hull', new THREE.CylinderGeometry(58, 38, 40, 8).translate(0, 90, 0));
  core.add('trim', new THREE.CylinderGeometry(59.5, 58.5, 5, 8).translate(0, 107, 0));
  core.add('dark', new THREE.CylinderGeometry(46, 46, 4, 8).translate(0, 111, 0));
  // Tanks clamped to the hub, below the wheel.
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.26;
    core.add(i % 3 ? 'hull' : 'trim', new THREE.CapsuleGeometry(11, 34, 4, 12).translate(48, -118, 0).rotateY(a));
    core.add('steel', new THREE.CylinderGeometry(11.8, 11.8, 2.4, 12).translate(48, -108, 0).rotateY(a));
    core.add('steel', new THREE.BoxGeometry(30, 3, 4).translate(28, -128, 0).rotateY(a));
  }
  core.add('hull', new THREE.CylinderGeometry(13, 18, 220, 12).translate(0, -190, 0));
  // An open lattice round the tail.
  for (let i = 0; i < 4; i++) {
    core.add('steel', new THREE.BoxGeometry(2, 160, 2).translate(24, -205, 0).rotateY((i * Math.PI) / 2 + 0.79));
    for (let k = 0; k < 8; k++) core.add('steel', new THREE.BoxGeometry(34, 1.4, 1.4).rotateZ(k % 2 ? 0.53 : -0.53).translate(0, -136 - k * 20, 17).rotateY((i * Math.PI) / 2));
  }
  // Solar wings on the tail, clear of traffic at the port.
  for (const s of [-1, 1]) {
    core.add('steel', new THREE.BoxGeometry(190, 5, 5).translate(s * 95, -255, 0));
    for (let i = 0; i < 3; i++) for (const z of [-1, 1]) {
      const x = s * (62 + i * 50);
      core.add('panel', new THREE.BoxGeometry(44, 1.2, 96).translate(x, -255, z * 55));
      for (const e of [-1, 1]) core.add('steel', new THREE.BoxGeometry(1.4, 2.4, 98).translate(x + e * 22, -255, z * 55));
      for (let k = 0; k < 5; k++) core.add('steel', new THREE.BoxGeometry(45, 1.9, 0.8).translate(x, -255, z * (7 + k * 24)));
    }
  }
  core.add('dark', new THREE.SphereGeometry(24, 20, 12).translate(0, -305, 0));
  core.add('steel', new THREE.CylinderGeometry(25, 25, 3, 20).translate(0, -305, 0));
  // Dishes that listen for the rest of the system.
  for (const s of [-1, 1]) {
    core.add('steel', new THREE.BoxGeometry(46, 2.4, 2.4).translate(s * 34, -170, 0).rotateY(0.8));
    core.add('hull', new THREE.CylinderGeometry(17, 5, 8, 20, 1).rotateZ(-s * Math.PI / 2).translate(s * 60, -170, 0).rotateY(0.8));
    core.add('steel', new THREE.BoxGeometry(14, 0.8, 0.8).translate(s * 71, -170, 0).rotateY(0.8));
  }
  // Berth arms, and lights that mark the way in.
  for (const a of [0, Math.PI]) {
    core.add('hull', new THREE.BoxGeometry(8, 88, 14).translate(34, 152, 0).rotateY(a));
    for (const z of [-8, 8]) {
      core.add('steel', new THREE.BoxGeometry(2, 88, 2).translate(31, 152, z).rotateY(a));
      core.add('trim', new THREE.BoxGeometry(1, 80, 1.6).translate(29.8, 152, z * 0.72).rotateY(a));
    }
    for (let i = 0; i < 9; i++) core.add(i % 2 ? 'steel' : 'dark', new THREE.BoxGeometry(2.4, 2.2, 18).translate(30, 114 + i * 9.5, 0).rotateY(a));
    core.add('dark', new THREE.BoxGeometry(16, 10, 10).translate(25, 192, 0).rotateY(a));
    core.add('trim', new THREE.BoxGeometry(3, 11, 11).translate(18, 192, 0).rotateY(a));
    for (let i = 0; i < 6; i++) core.add('guide', new THREE.BoxGeometry(2, 5, 2).translate(29, 118 + i * 14, 0).rotateY(a));
  }
  for (let i = 0; i < 8; i++) core.add('guide', new THREE.BoxGeometry(7, 2, 7).translate(50, 112, 0).rotateY((i / 8) * Math.PI * 2 + 0.39));
  return { wheel: wheel.merge(), core: core.merge() };
}

const SPIN = (2 * Math.PI) / 70;

/** One orbital station. All five share the same geometry and materials. */
export class StationView {
  readonly group = new THREE.Group();
  /** km from the camera. */
  distance = Infinity;
  private readonly wheel = new THREE.Group();
  private static parts: ReturnType<typeof build> | null = null;
  private static materials: Record<Part, THREE.Material> | null = null;

  constructor(readonly body: CelestialBody) {
    const parts = (StationView.parts ??= build());
    const materials = (StationView.materials ??= {
      hull: plated(0xf2efe6, 0.6, 0.1), dark: plated(0x66727a, 0.75), trim: plated(0xd8702c, 0.6, 0.05),
      steel: new THREE.MeshStandardMaterial({ color: 0x8d979d, roughness: 0.45, metalness: 0.45, flatShading: true }),
      panel: new THREE.MeshStandardMaterial({ color: 0x1b3560, roughness: 0.28, metalness: 0.35, flatShading: true }),
      light: new THREE.MeshBasicMaterial({ color: 0xffd79a }), guide: new THREE.MeshBasicMaterial({ color: 0x74f0a4 }),
    });
    const fill = (group: THREE.Group, geometry: Record<string, THREE.BufferGeometry>) => {
      for (const [name, g] of Object.entries(geometry)) {
        const mesh = new THREE.Mesh(g, materials[name as Part]);
        mesh.frustumCulled = false;
        mesh.castShadow = mesh.receiveShadow = !(materials[name as Part] instanceof THREE.MeshBasicMaterial);
        group.add(mesh);
      }
    };
    fill(this.wheel, parts.wheel);
    fill(this.group, parts.core);
    this.group.add(this.wheel);
    this.group.scale.setScalar(0.001);
    const q = body.tilt;
    this.group.quaternion.set(q.x, q.y, q.z, q.w);
  }

  /** The wheel turns on real time, so it never becomes a blur when time is accelerated. */
  update(eph: Ephemeris, camera: Vec3, pixelsPerRadian: number, seconds: number): void {
    const o = sub(eph.position[this.body.id], camera);
    this.distance = Math.hypot(o.x, o.y, o.z);
    this.group.visible = (0.3 / this.distance) * pixelsPerRadian > 0.4;
    if (!this.group.visible) return;
    this.group.position.set(o.x, o.y, o.z);
    this.wheel.rotation.y = seconds * SPIN;
  }
}

/** Small craft and marker buoys round a station, so that a port looks like a working place. */
export class TrafficView {
  readonly group = new THREE.Group();
  private readonly craft: { body: THREE.Group; radius: number; height: number; speed: number; phase: number }[] = [];
  private readonly buoys: THREE.Sprite[] = [];

  constructor() {
    const hull = new THREE.MeshStandardMaterial({ color: 0xc3c8ca, roughness: 0.6, metalness: 0.2, flatShading: true });
    const shape = mergeGeometries([
      new THREE.BoxGeometry(9, 6, 20).toNonIndexed(), new THREE.BoxGeometry(22, 1.5, 7).translate(0, 0, 6).toNonIndexed(),
      new THREE.CylinderGeometry(1.5, 4, 8, 6).rotateX(-Math.PI / 2).translate(0, 0, -14).toNonIndexed(),
    ])!;
    for (let i = 0; i < 6; i++) {
      const body = new THREE.Group();
      body.add(new THREE.Mesh(shape, hull));
      const engine = glowSprite(0x9fd0ff, 0.9);
      engine.position.z = 14;
      engine.scale.setScalar(26);
      const lamp = glowSprite(i % 2 ? 0xff5a48 : 0x5dff9c, 0.9);
      lamp.position.set(i % 2 ? -11 : 11, 0, 6);
      lamp.scale.setScalar(12);
      body.add(engine, lamp);
      this.group.add(body);
      this.craft.push({ body, radius: 520 + i * 190, height: (i % 3 - 1) * 260 + 60, speed: (i % 2 ? -1 : 1) * (0.028 - i * 0.0025), phase: i * 1.7 });
    }
    // Two rows of buoys mark the lane to the port.
    for (let i = 0; i < 6; i++) for (const s of [-1, 1]) {
      const buoy = glowSprite(s < 0 ? 0xff5a48 : 0x5dff9c, 1);
      buoy.position.set(s * 95, 330 + i * 170, 0);
      buoy.scale.setScalar(16);
      this.buoys.push(buoy);
      this.group.add(buoy);
    }
    this.group.traverse((o) => { o.frustumCulled = false; });
    this.group.scale.setScalar(0.001);
  }

  /** Attach to the nearest station, when there is one close enough to see. */
  update(station: StationView | null, seconds: number): void {
    this.group.visible = !!station;
    if (!station) return;
    this.group.position.copy(station.group.position);
    this.group.quaternion.copy(station.group.quaternion);
    for (const c of this.craft) {
      const a = c.phase + seconds * c.speed;
      c.body.position.set(Math.cos(a) * c.radius, c.height, Math.sin(a) * c.radius);
      c.body.rotation.y = -a + (c.speed > 0 ? Math.PI : 0);
    }
    // The buoys light in sequence, towards the port.
    this.buoys.forEach((b, i) => { b.material.opacity = ((seconds * 5 + Math.floor(i / 2)) % 6) < 1 ? 1 : 0.35; });
  }
}
