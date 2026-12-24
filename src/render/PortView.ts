import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CelestialBody } from '../sim/CelestialBody';
import { type Vec3, cross, normalize, scale, sub } from '../sim/math';
import type { Ephemeris, SolarSystem } from '../sim/SolarSystem';
import { PAD, east } from '../sim/Surface';
import { plated, wrapPanels } from './plating';
import { glowSprite } from './ShipView';

type Part = 'wall' | 'dark' | 'steel' | 'roof' | 'paint' | 'light' | 'guide' | 'soot';

/** Where the lamps stand round the main pad, in metres. */
const LAMPS: [number, number][] = [[-70, -70], [70, -70], [-70, 70], [70, 70]];

/** Port geometry in metres: +Y up, -Z north. Ships land at the origin, on the main pad. */
function build(): Record<string, THREE.BufferGeometry> {
  const parts: Partial<Record<Part, THREE.BufferGeometry[]>> = {};
  const add = (part: Part, g: THREE.BufferGeometry) => { (parts[part] ??= []).push(part === 'soot' ? g.toNonIndexed() : wrapPanels(g, 50)); };
  const box = (part: Part, w: number, h: number, d: number, x: number, y: number, z: number, turn = 0) =>
    add(part, new THREE.BoxGeometry(w, h, d).rotateY(turn).translate(x, y + h / 2, z));
  const top = PAD * 1000;

  const pad = (x: number, z: number, r: number) => {
    // The foot goes well below ground, as level ground is only level to the eye.
    add('dark', new THREE.CylinderGeometry(r, r + 5, 14, 8).rotateY(Math.PI / 8).translate(x, top - 7.2, z));
    add('roof', new THREE.CylinderGeometry(r - 3, r - 3, 0.4, 8).rotateY(Math.PI / 8).translate(x, top - 0.2, z));
    add('paint', new THREE.RingGeometry(r * 0.52, r * 0.57, 40).rotateX(-Math.PI / 2).translate(x, top + 0.08, z));
    for (const s of [-1, 1]) box('paint', r * 0.07, 0.06, r * 0.5, x + s * r * 0.17, top + 0.03, z);
    box('paint', r * 0.34, 0.06, r * 0.07, x, top + 0.03, z);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + 0.2;
      box('guide', 1.6, 0.9, 1.6, x + Math.cos(a) * r * 0.9, top, z + Math.sin(a) * r * 0.9);
      // Blocks of the kerb, with every other one painted.
      if (i % 2) box('paint', r * 0.2, 0.3, 1.6, x + Math.sin(a) * r * 0.82, top - 0.1, z + Math.cos(a) * r * 0.82, a);
    }
    // Buttresses, drains and a stair up to the deck.
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      box('steel', 3, 9, 5, x + Math.sin(a) * (r * 0.93 + 3), top - 9.6, z + Math.cos(a) * (r * 0.93 + 3), a);
    }
    for (let i = 0; i < 5; i++) box('steel', 7, 0.5, 1.4, x + r * 0.38, top - 0.8 - i * 0.55, z + r + 0.6 + i * 1.3);
    // Years of exhaust.
    add('soot', new THREE.CircleGeometry(r * 0.5, 40).rotateX(-Math.PI / 2).translate(x, top + 0.13, z));
  };
  pad(0, 0, 62);
  pad(-190, -40, 40);
  pad(178, -78, 40);

  // Control tower, straight ahead of a landed ship.
  box('wall', 22, 62, 22, 38, -2, -165);
  add('dark', new THREE.CylinderGeometry(21, 14, 11, 8).translate(38, 65, -165));
  add('light', new THREE.CylinderGeometry(20.6, 20.6, 4, 8, 1, true).translate(38, 67, -165));
  add('wall', new THREE.CylinderGeometry(15, 21, 5, 8).translate(38, 73, -165));
  box('dark', 1.2, 34, 1.2, 38, 75, -165);

  for (let k = 0; k < 4; k++) box('dark', 22.8, 1, 22.8, 38, 8 + k * 14, -165);
  for (const s of [-1, 1]) box('steel', 1.6, 62, 1.6, 38 + s * 11.6, 0, -153.6);
  for (let k = 0; k < 5; k++) box('light', 2.4, 2, 0.6, 35 + (k % 2) * 6, 10 + k * 11, -153.9);
  for (const [y, w] of [[84, 9], [92, 6], [100, 4]]) box('steel', w, 0.6, 0.6, 38, y, -165);
  add('roof', new THREE.CylinderGeometry(5, 1.5, 2.4, 14).rotateX(1.1).translate(47, 80, -160));

  // Terminal, with rows of lit windows, and a covered walk to the pad.
  box('wall', 150, 24, 34, -62, -2, -150);
  box('roof', 154, 3, 38, -62, 22, -150);
  for (let row = 0; row < 3; row++) for (let i = 0; i < 17; i++) if ((i * 5 + row * 3) % 7) box('light', 5, 2.6, 0.6, -130 + i * 8.5, 3 + row * 6.4, -132.8);
  for (let i = 0; i <= 10; i++) box('steel', 1.4, 25, 1.8, -136 + i * 14.8, -2, -132.6);
  for (let row = 0; row < 3; row++) box('dark', 149, 0.7, 1.4, -62, 1.4 + row * 6.4, -132.6);
  for (let i = 0; i < 7; i++) {
    box(i % 3 ? 'steel' : 'dark', 9, 3.4, 8, -122 + i * 20, 25, -152 + (i % 2) * 7);
    if (i % 2) box('dark', 1, 11, 1, -114 + i * 20, 25, -160);
  }
  box('wall', 9, 7, 72, -62, 0, -97);
  for (let i = 0; i < 9; i++) {
    box('steel', 9.8, 7.6, 1, -62, 0, -128 + i * 8);
    if (i < 8) for (const s of [-1, 1]) box('light', 0.4, 1.6, 4, -62 + s * 4.5, 3, -124 + i * 8);
  }

  // Habitat domes.
  for (const [x, z, r] of [[-190, -230, 46], [-105, -262, 34], [-268, -180, 30]]) {
    add('roof', new THREE.IcosahedronGeometry(r, 2).scale(1, 0.72, 1).translate(x, 0, z));
    add('dark', new THREE.CylinderGeometry(r + 2, r + 3, 9, 20).translate(x, 1, z));
    // Ribs over the dome, and a vent at the crown.
    for (let i = 0; i < 6; i++) add('steel', new THREE.TorusGeometry(r + 0.4, 0.8, 5, 24, Math.PI).scale(1, 0.72, 1).rotateY((i * Math.PI) / 6).translate(x, 0, z));
    add('steel', new THREE.CylinderGeometry(4, 5, 3, 12).translate(x, r * 0.72 + 0.6, z));
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      box('light', 4, 2.2, 1.4, x + Math.sin(a) * (r + 2.4), 2.4, z + Math.cos(a) * (r + 2.4), a);
    }
  }
  box('wall', 12, 9, 60, -150, 0, -246, 1.2);

  // Hangars, cargo stacks and fuel tanks.
  for (let i = 0; i < 3; i++) {
    add('wall', new THREE.CylinderGeometry(23, 23, 64, 14, 1, false, 0, Math.PI).rotateX(Math.PI / 2).rotateZ(Math.PI / 2).rotateY(Math.PI / 2).translate(150 + i * 54, -1, -196));
    for (let k = 0; k < 6; k++) add('steel', new THREE.TorusGeometry(23.3, 0.7, 5, 14, Math.PI).translate(150 + i * 54, -1, -226 + k * 12));
    for (let k = 0; k < 5; k++) box('steel', 0.8, 15, 1.6, 138 + i * 54 + k * 6, 0, -163.5);
    box('paint', 32, 1.4, 1.5, 150 + i * 54, 0, -163.5);
    box('dark', 32, 15, 1, 150 + i * 54, 0, -163.6);
    box('light', 26, 1.2, 1.4, 150 + i * 54, 16, -163.4);
  }
  for (let i = 0; i < 26; i++) {
    const row = i % 13, col = Math.floor(i / 13);
    const tall = 1 + ((i * 7) % 3);
    for (let k = 0; k < tall; k++) box(k % 2 ? 'dark' : i % 4 ? 'wall' : 'paint', 12, 5.4, 5.4, 118 + col * 20, k * 5.6, 40 + row * 8);
  }
  for (let i = 0; i < 5; i++) {
    add('roof', new THREE.CylinderGeometry(14, 14, 22, 18).translate(-240 + i * 34, 10, 70 + (i % 2) * 26));
    add('dark', new THREE.CylinderGeometry(14.6, 14.6, 2, 18).translate(-240 + i * 34, 7, 70 + (i % 2) * 26));
  }
  for (let i = 0; i < 5; i++) {
    const x = -240 + i * 34, z = 70 + (i % 2) * 26;
    add('steel', new THREE.CylinderGeometry(9, 13.6, 2.4, 18).translate(x, 22, z));
    box('steel', 1.2, 24, 0.6, x, 0, z - 14.4);
    box('steel', 1.4, 1.4, z - 56, x, 3, (z + 34) / 2 + 0);
  }
  for (const y of [3, 5.4]) box('steel', 170, 1.3, 1.3, -172, y, 48);
  for (let i = 0; i < 12; i++) box('dark', 1.2, 6, 2.4, -254 + i * 15, 0, 48);
  // Masts for the lamps round the pad, and two ground cars.
  for (const [x, z] of LAMPS) { box('steel', 0.7, 16, 0.7, x, -0.5, z); box('dark', 4, 0.7, 1.4, x, 15.4, z); }
  for (const [x, z, a] of [[96, -112, 0.1], [-104, -34, 1.5]]) {
    box('wall', 5.4, 2, 2.6, x, 1.2, z, a); box('dark', 4.8, 1, 3, x, 0.5, z, a); box('light', 5.6, 0.4, 1.6, x, 1.9, z, a);
  }

  // Roads between them, and lamps along the way in from the south.
  for (const [w, d, x, z] of [[14, 130, 0, -125], [330, 12, 6, -124], [12, 90, 178, -140], [150, 12, -130, -20], [12, 200, -210, -130]]) box('dark', w, 5, d, x, -4.6, z);
  for (let i = 0; i < 9; i++) for (const s of [-1, 1]) box('guide', 2, 2.4, 2, s * 34, 0, 95 + i * 45);
  return Object.fromEntries(Object.entries(parts).map(([k, list]) => [k, mergeGeometries(list)!]));
}

/** A soft round spot, for soot and lamplight. */
function pool(): THREE.CanvasTexture {
  const c = document.createElement('canvas').getContext('2d')!;
  c.canvas.width = c.canvas.height = 128;
  const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [at, v] of [[0, 255], [0.35, 150], [0.7, 45], [1, 0]]) g.addColorStop(at, `rgb(${v},${v},${v})`);
  c.fillStyle = g;
  c.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c.canvas);
}

/** One port on the ground. All share the same buildings. */
export class PortView {
  readonly group = new THREE.Group();
  /** km from the camera. */
  distance = Infinity;
  private readonly beacon = glowSprite(0xff5a48, 1);
  private readonly lamps: THREE.Sprite[] = [];
  private static geometry: Record<string, THREE.BufferGeometry> | null = null;
  private static materials: Record<Part, THREE.Material> | null = null;

  constructor(readonly body: CelestialBody, private readonly system: SolarSystem) {
    const geometry = (PortView.geometry ??= build());
    const materials = (PortView.materials ??= {
      wall: plated(0xe2ddd2, 0.75, 0.1), dark: plated(0x5c666c, 0.85, 0.15), roof: plated(0xa7afb0, 0.65, 0.15), paint: plated(0xe0822a, 0.7, 0.05),
      steel: new THREE.MeshStandardMaterial({ color: 0x848e93, roughness: 0.5, metalness: 0.4, flatShading: true }),
      soot: new THREE.MeshBasicMaterial({ color: 0x0d0c0b, alphaMap: pool(), transparent: true, opacity: 0.4, depthWrite: false }),
      light: new THREE.MeshBasicMaterial({ color: 0xffd79a }), guide: new THREE.MeshBasicMaterial({ color: 0x74f0a4 }),
    });
    for (const [name, g] of Object.entries(geometry)) {
      const material = materials[name as Part];
      const mesh = new THREE.Mesh(g, material);
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = !(material instanceof THREE.MeshBasicMaterial);
      this.group.add(mesh);
    }
    // The ground has its own shader, so the shadows on it are drawn as a sheet just above.
    const shade = new THREE.Mesh(new THREE.PlaneGeometry(720, 720).rotateX(-Math.PI / 2).translate(0, 0.5, 0), new THREE.ShadowMaterial({ opacity: 0.55, depthWrite: false }));
    shade.receiveShadow = true;
    shade.frustumCulled = false;
    this.group.add(shade);
    this.beacon.position.set(38, 112, -165);
    this.group.add(this.beacon);
    for (const [x, z] of LAMPS) {
      const lamp = glowSprite(0xfff0cf, 0.8);
      lamp.position.set(x, 16, z);
      lamp.scale.setScalar(16);
      this.lamps.push(lamp);
      this.group.add(lamp);
    }
    this.group.scale.setScalar(0.001);
  }

  update(eph: Ephemeris, camera: Vec3, pixelsPerRadian: number, seconds: number): void {
    const at = eph.position[this.body.id];
    const o = sub(at, camera);
    this.distance = Math.hypot(o.x, o.y, o.z);
    // The beacon reads as a spark of light from far off; the rest needs to be close.
    this.group.visible = (0.3 / this.distance) * pixelsPerRadian > 0.6;
    if (!this.group.visible) return;
    this.group.position.set(o.x, o.y, o.z);
    const world = this.system.get(this.body.parent!.id);
    const up = normalize(sub(at, eph.position[world.id])), e = east(up, world), south = scale(cross(up, e), -1);
    this.group.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(
      new THREE.Vector3(e.x, e.y, e.z), new THREE.Vector3(up.x, up.y, up.z), new THREE.Vector3(south.x, south.y, south.z)));
    this.beacon.scale.setScalar(Math.max(22, this.distance * 9));
    this.beacon.material.opacity = seconds % 1.6 < 0.25 ? 1 : 0.12;
  }
}
