import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CONSOLE, GLASS, PANELS, RADIO, ROWS, SCREENS } from './config';
import { CabinLight, refine } from './CabinLight';
import { type CockpitMaterials, FLAT, type Finish, LABELS, LABEL_GRID, type Label, dice } from './CockpitMaterials';
import { KEY, STRIP } from './CockpitScreens';

type P3 = readonly [number, number, number];
const v3 = (p: P3): THREE.Vector3 => new THREE.Vector3(...p);
const rad = THREE.MathUtils.degToRad;

/** A frame at `yaw` and `pitch` degrees from the eye that faces the eye: +X right, +Y up, +Z towards the pilot. */
export function facing(yaw: number, pitch: number, distance: number): THREE.Matrix4 {
  const y = rad(yaw), p = rad(pitch);
  const direction = new THREE.Vector3(Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p));
  return new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(p, -y, 0, 'YXZ')).setPosition(direction.multiplyScalar(distance));
}

function panel(side: number): THREE.Matrix4 {
  const turn = rad(PANELS.turn) * -side, half = PANELS.sideWidth / 2;
  const x = side * (PANELS.centreWidth / 2 + PANELS.joint + half * Math.cos(turn));
  return new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-rad(PANELS.tilt), turn, 0, 'YXZ'))
    .setPosition(x, PANELS.y, PANELS.z + Math.abs(side) * half * Math.sin(rad(PANELS.turn)));
}

export const panelFrames = () => ({
  left: panel(-1),
  centre: panel(0),
  right: panel(1),
  console: facing(0, CONSOLE.pitch, CONSOLE.distance),
});

/** Gathers solid parts by finish and joins each finish into one mesh. */
class Workshop {
  private readonly parts = new Map<Finish, THREE.BufferGeometry[]>();
  private at = new THREE.Matrix4();

  /** Build inside a local frame. */
  in(frame: THREE.Matrix4, build: () => void): void {
    const before = this.at;
    this.at = before.clone().multiply(frame);
    build();
    this.at = before;
  }

  add(finish: Finish, source: THREE.BufferGeometry, local?: THREE.Matrix4): void {
    const g = source.index ? source.toNonIndexed() : source;
    if (!g.attributes.color) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3));
    const m = local ? this.at.clone().multiply(local) : this.at;
    g.applyMatrix4(m);
    this.parts.set(finish, [...(this.parts.get(finish) ?? []), g]);
  }

  /** A block with chamfered edges. The chamfers are lighter, as if the paint had rubbed off them. */
  box(finish: Finish, [x, y, z]: P3, [w, h, d]: P3, { bevel = 0.004, rx = 0, ry = 0, rz = 0 } = {}): void {
    this.add(finish, chamfered(w, h, d, Math.min(bevel, w * 0.45, h * 0.45, d * 0.45)),
      new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z));
  }

  /** A stuffed block with round edges. */
  cushion(finish: Finish, [x, y, z]: P3, [w, h, d]: P3, { round = 0.03, rx = 0, ry = 0, rz = 0 } = {}): void {
    const g = new RoundedBoxGeometry(w, h, d, 3, Math.min(round, w * 0.49, h * 0.49, d * 0.49));
    const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      // The three corners of a triangle must agree on which way the sheet is laid.
      const k = i - (i % 3), a = [0, 1, 2].map((c) => Math.abs(n.getComponent(k, c) + n.getComponent(k + 1, c) + n.getComponent(k + 2, c)));
      const [u, v] = a[2] >= a[0] && a[2] >= a[1] ? [0, 1] : a[0] >= a[1] ? [2, 1] : [0, 2];
      uv.setXY(i, p.getComponent(i, u) / SHEET + 0.5 / 8, p.getComponent(i, v) / SHEET + 0.5 / 8);
    }
    this.add(finish, g, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z));
  }

  /** A block between two points; `up` sets which way its height points. */
  beam(finish: Finish, a: P3, b: P3, w: number, h: number, bevel = 0.012, up: P3 = [0, 1, 0]): void {
    const from = v3(a), to = v3(b), z = to.clone().sub(from), length = z.length();
    z.normalize();
    const x = v3(up).cross(z).normalize(), y = z.clone().cross(x);
    this.add(finish, chamfered(w, h, length, bevel), new THREE.Matrix4().makeBasis(x, y, z).setPosition(from.lerp(to, 0.5)));
  }

  /** Lettering on a flat surface that faces +Z. */
  label(text: Label, x: number, y: number, height: number, z = 0.001, rz = 0): void {
    const i = LABELS.indexOf(text), { columns, rows, aspect } = LABEL_GRID;
    const g = new THREE.PlaneGeometry(height * aspect, height), uv = g.attributes.uv;
    for (let k = 0; k < 4; k++) uv.setXY(k, ((i % columns) + uv.getX(k)) / columns, 1 - (Math.floor(i / columns) + 1 - uv.getY(k)) / rows);
    this.add('label', g, new THREE.Matrix4().makeRotationZ(rz).setPosition(x, y, z));
  }

  /** A run of cables side by side, held by clamps. `across` is the direction they are laid out in. */
  loom(finishes: Finish[], points: readonly P3[], r: number, across: P3): void {
    const a = v3(across).normalize(), n = finishes.length;
    finishes.forEach((finish, i) => {
      const shift = a.clone().multiplyScalar((i - (n - 1) / 2) * r * 2.15);
      this.pipe(finish, points.map((p) => [p[0] + shift.x, p[1] + shift.y, p[2] + shift.z] as P3), r * (i % 2 ? 0.82 : 1), points.length * 5);
    });
    for (let i = 1; i < points.length - 1; i++) {
      const p = points[i], half = a.clone().multiplyScalar(n * r * 1.15), along = v3(points[i + 1]).sub(v3(points[i - 1]));
      this.beam('steel', [p[0] - half.x, p[1] - half.y, p[2] - half.z], [p[0] + half.x, p[1] + half.y, p[2] + half.z], r * 2.6, 0.014, 0.002, [along.x, along.y, along.z]);
    }
  }

  /** A flat four-cornered plate, thickened away from `inside`. */
  plate(finish: Finish, corners: readonly P3[], thickness = 0.03, inside: P3 = [0, 0, 0]): void {
    const c = corners.map(v3);
    const n = c[1].clone().sub(c[0]).cross(c[2].clone().sub(c[0])).normalize();
    if (n.dot(v3(inside).sub(c[0])) > 0) n.negate();
    this.add(finish, solidFrom([...c, ...c.map((p) => p.clone().addScaledVector(n, thickness))],
      [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]));
  }

  rod(finish: Finish, a: P3, b: P3, r: number, sides = 10, r2 = r): void {
    const from = v3(a), to = v3(b), dir = to.clone().sub(from);
    const g = new THREE.CylinderGeometry(r2, r, dir.length(), sides, 1);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    this.add(finish, g, new THREE.Matrix4().makeRotationFromQuaternion(q).setPosition(from.lerp(to, 0.5)));
  }

  pipe(finish: Finish, points: readonly P3[], r: number, steps = 24): void {
    this.add(finish, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(v3)), steps, r, 8));
  }

  meshes(materials: CockpitMaterials): THREE.Mesh[] {
    return [...this.parts].map(([finish, parts]) => {
      const joined = mergeGeometries(parts)!;
      const mesh = new THREE.Mesh(FLAT.includes(finish) ? joined : refine(joined), materials.finish[finish]);
      mesh.name = finish;
      mesh.castShadow = mesh.receiveShadow = !FLAT.includes(finish);
      return mesh;
    });
  }
}

/** Metres that one sheet of the paint texture covers. */
const SHEET = 0.8;

/** Flat faces from corner lists. Assumes a convex solid, so faces can be turned to look outwards. */
function solidFrom(points: THREE.Vector3[], faces: number[][], shade: (face: number) => number = () => 1): THREE.BufferGeometry {
  const middle = points.reduce((s, p) => s.add(p), new THREE.Vector3()).divideScalar(points.length);
  const position: number[] = [], normal: number[] = [], uv: number[] = [], color: number[] = [];
  faces.forEach((face, f) => {
    const p = face.map((i) => points[i]);
    const n = p[1].clone().sub(p[0]).cross(p[2].clone().sub(p[0])).normalize();
    if (n.dot(p[0].clone().sub(middle)) < 0) { p.reverse(); n.negate(); }
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z), tone = shade(f);
    for (let i = 1; i < p.length - 1; i++) for (const q of [p[0], p[i], p[i + 1]]) {
      position.push(q.x, q.y, q.z);
      normal.push(n.x, n.y, n.z);
      const [u, v] = az > ax && az > ay ? [q.x, q.y] : ax > ay ? [q.z, q.y] : [q.x, q.z];
      uv.push(u / SHEET + points.length * 0.137 + middle.x, v / SHEET + middle.z * 1.7 + 0.21);
      color.push(tone, tone, tone);
    }
  });
  const g = new THREE.BufferGeometry();
  for (const [name, data, size] of [['position', position, 3], ['normal', normal, 3], ['uv', uv, 2], ['color', color, 3]] as const) {
    g.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
  }
  return g;
}

function chamfered(w: number, h: number, d: number, b: number): THREE.BufferGeometry {
  const X = w / 2, Y = h / 2, Z = d / 2;
  const points: THREE.Vector3[] = [];
  // Three points at every corner, one on each face that meets there.
  const corner = (sx: number, sy: number, sz: number) => ((sx > 0 ? 4 : 0) + (sy > 0 ? 2 : 0) + (sz > 0 ? 1 : 0)) * 3;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    points.push(new THREE.Vector3(sx * X, sy * (Y - b), sz * (Z - b)), new THREE.Vector3(sx * (X - b), sy * Y, sz * (Z - b)), new THREE.Vector3(sx * (X - b), sy * (Y - b), sz * Z));
  }
  const faces: number[][] = [];
  for (const s of [-1, 1]) {
    faces.push([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => corner(s, p, q)));
    faces.push([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => corner(p, s, q) + 1));
    faces.push([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => corner(p, q, s) + 2));
  }
  for (const s of [-1, 1]) for (const t of [-1, 1]) {
    faces.push([corner(s, t, -1), corner(s, t, 1), corner(s, t, 1) + 1, corner(s, t, -1) + 1]);
    faces.push([corner(s, -1, t), corner(s, 1, t), corner(s, 1, t) + 2, corner(s, -1, t) + 2]);
    faces.push([corner(-1, s, t) + 1, corner(1, s, t) + 1, corner(1, s, t) + 2, corner(-1, s, t) + 2]);
  }
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) { const c = corner(sx, sy, sz); faces.push([c, c + 1, c + 2]); }
  return solidFrom(points, faces, (f) => (f < 6 ? 0.92 : 1.75));
}

/** A rectangle in a panel's frame that shows part of a display. */
function face(frame: THREE.Matrix4, x: number, y: number, z: number, w: number, h: number, u0 = 0, u1 = 1): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, u0 + (u1 - u0) * uv.getX(i));
  // Place on the pane, for the cover glass.
  const p = g.attributes.position, pane = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) pane.set([p.getX(i), p.getY(i), w / 2, h / 2], i * 4);
  g.setAttribute('pane', new THREE.BufferAttribute(pane, 4));
  g.translate(x, y, z);
  return g.applyMatrix4(frame).toNonIndexed();
}

export interface CockpitParts {
  solid: THREE.Mesh[];
  glass: THREE.Mesh;
  /** Where each display's picture appears. */
  screens: Record<'left' | 'centre' | 'right' | 'strip' | 'keys' | 'console', THREE.BufferGeometry>;
  throttle: THREE.Group;
  stick: THREE.Group;
  /** Needles of the two dials beside the throttle, which turn about their own Z. */
  needles: { fuel: THREE.Mesh; thrust: THREE.Mesh };
  light: CabinLight;
}

/** Model the whole cabin. Everything still is joined by finish; only the controls and needles move. */
export function buildCockpit(materials: CockpitMaterials): CockpitParts {
  const shop = new Workshop();
  const frames = panelFrames();
  const random = dice(23);
  const mirror = (p: P3, s: number): P3 => [p[0] * s, p[1], p[2]];
  const mix = (a: P3, b: P3, t: number): P3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

  const bolt = (x: number, y: number, z: number, r = 0.0055) => {
    shop.rod('steel', [x, y, z - 0.001], [x, y, z + 0.0012], r * 1.45, 8);
    shop.rod('steel', [x, y, z], [x, y, z + 0.0045], r, 6, r * 0.92);
  };
  /** A bank of small switches, knobs, buttons, breakers and tell-tale lamps on a flat surface (+Z faces the pilot). */
  const bank = (x: number, y: number, columns: number, rows: number, step = 0.034, kinds = 'ttbkl', title?: Label) => {
    const w = columns * step + 0.016, h = rows * step + 0.016;
    // A plate standing on spacers over a dark gap, with a raised lip.
    shop.box('trim', [x, y, 0.002], [w + 0.008, h + 0.008, 0.006], { bevel: 0.002 });
    shop.box('panel', [x, y, 0.0065], [w, h, 0.005], { bevel: 0.002 });
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) bolt(x + sx * (w / 2 - 0.005), y + sy * (h / 2 - 0.005), 0.009, 0.0026);
    if (title) {
      const lh = Math.min(0.019, (w * 0.8) / LABEL_GRID.aspect);
      shop.box('trim', [x, y + h / 2 + lh * 0.42, 0.004], [lh * LABEL_GRID.aspect, lh * 0.72, 0.004], { bevel: 0.001 });
      shop.label(title, x, y + h / 2 + lh * 0.42, lh, 0.0066);
    }
    for (let i = 0; i < columns; i++) for (let j = 0; j < rows; j++) {
      const px = x + (i - (columns - 1) / 2) * step, py = y + (j - (rows - 1) / 2) * step;
      const kind = kinds[Math.floor(random() * kinds.length)];
      const light: Finish = random() < 0.62 ? 'cyan' : random() < 0.6 ? 'amber' : 'dim';
      if (kind === 't' || kind === 'g') { // toggle switch, some under a flip-up guard
        const lean = random() < 0.65 ? 0.008 : -0.008;
        shop.rod('steel', [px, py, 0.008], [px, py, 0.0105], 0.0078, 6);
        shop.rod('steel', [px, py, 0.01], [px, py, 0.014], 0.0056, 10);
        shop.rod('steel', [px, py, 0.012], [px, py + lean, 0.031], 0.0022, 6, 0.0036);
        if (kind === 'g') for (const e of [-1, 1]) shop.box('accent', [px + e * 0.0105, py, 0.02], [0.0025, step * 0.72, 0.024], { bevel: 0.001 });
        if (kind === 'g') shop.box('accent', [px, py - step * 0.32, 0.026], [0.023, 0.0025, 0.013], { bevel: 0.001 });
        else if (random() < 0.4) shop.box(light, [px, py - step * 0.38, 0.0095], [0.008, 0.0035, 0.002], { bevel: 0.0005 });
      } else if (kind === 'b') { // lit push button in a frame
        shop.box('trim', [px, py, 0.0105], [step * 0.84, step * 0.72, 0.006], { bevel: 0.002 });
        shop.box('panel', [px, py, 0.0135], [step * 0.7, step * 0.56, 0.008], { bevel: 0.0022 });
        shop.box(light, [px, py, 0.0175], [step * 0.42, step * 0.12, 0.0014], { bevel: 0.0004 });
      } else if (kind === 'k') { // knob on a skirt, with grip ribs
        const a = random() * 4 + 0.6;
        shop.rod('steel', [px, py, 0.008], [px, py, 0.0105], 0.0145, 18);
        shop.rod('trim', [px, py, 0.01], [px, py, 0.025], 0.0112, 16, 0.0098);
        for (let k = 0; k < 6; k++) shop.box('trim', [px + Math.cos(k * 1.047) * 0.0108, py + Math.sin(k * 1.047) * 0.0108, 0.0175], [0.003, 0.003, 0.012], { bevel: 0.0008, rz: k * 1.047 });
        shop.rod('steel', [px, py, 0.0255], [px + Math.cos(a) * 0.009, py + Math.sin(a) * 0.009, 0.0255], 0.0013, 5);
      } else if (kind === 'c') { // push-pull circuit breaker, a few of them out
        const out = random() < 0.12 ? 0.007 : 0;
        shop.rod('steel', [px, py, 0.008], [px, py, 0.012], 0.0082, 12);
        shop.rod('trim', [px, py, 0.012], [px, py, 0.02 + out], 0.0058, 10, 0.0066);
        if (out) shop.rod('accent', [px, py, 0.013], [px, py, 0.017], 0.0062, 10);
      } else {
        shop.rod('steel', [px, py, 0.008], [px, py, 0.0105], 0.0062, 10);
        shop.rod(light, [px, py, 0.0095], [px, py, 0.0135], 0.0042, 8, 0.003);
      }
    }
  };
  /** Bolts round the edge of a plate. */
  const screws = (w: number, h: number, z: number, nx = 2, ny = 2) => {
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      if (i > 0 && i < nx - 1 && j > 0 && j < ny - 1) continue;
      bolt((i / (nx - 1) - 0.5) * w, (j / (ny - 1) - 0.5) * h, z);
    }
  };
  /** A raised rim round a screen, stepped down to the glass. */
  const bezel = (x: number, y: number, w: number, h: number, rim: number, z = 0.012) => {
    for (const s of [-1, 1]) {
      shop.box('trim', [x + s * (w / 2 + rim / 2), y, z], [rim, h + rim * 2, 0.026], { bevel: rim * 0.42 });
      shop.box('trim', [x, y + s * (h / 2 + rim / 2), z], [w + rim, rim, 0.0255], { bevel: rim * 0.42 });
    }
  };
  /** An air vent: slats over a dark opening. */
  const vent = (x: number, y: number, w: number, h: number, slats: number) => {
    shop.box('panel', [x, y, 0.002], [w, h, 0.008], { bevel: 0.003 });
    shop.box('trim', [x, y, 0.0045], [w - 0.014, h - 0.014, 0.005], { bevel: 0.001 });
    for (let i = 0; i < slats; i++) shop.box('steel', [x, y + ((i + 0.5) / slats - 0.5) * (h - 0.018), 0.009], [w - 0.016, 0.0028, 0.011], { bevel: 0.0008, rx: 0.6 });
  };
  /** A slotted lever or slider with a coloured grip. */
  const slider = (x: number, y: number, length: number, at: number, finish: Finish = 'steel') => {
    shop.box('trim', [x, y, 0.003], [0.026, length, 0.008], { bevel: 0.002 });
    shop.box('dim', [x, y, 0.0072], [0.003, length - 0.016, 0.0008], { bevel: 0.0002 });
    for (let i = 0; i <= 6; i++) shop.box('steel', [x + 0.0095, y + (i / 6 - 0.5) * (length - 0.02), 0.0074], [i % 3 ? 0.004 : 0.007, 0.0014, 0.0008], { bevel: 0.0002 });
    shop.box(finish, [x, y + (at - 0.5) * (length - 0.024), 0.014], [0.02, 0.013, 0.018], { bevel: 0.003 });
  };
  /** A removable cover plate, with quarter-turn fasteners and a gap round it. */
  const hatch = (x: number, y: number, w: number, h: number, finish: Finish = 'panel', title?: Label) => {
    shop.box('trim', [x, y, 0.0005], [w + 0.008, h + 0.008, 0.004], { bevel: 0.001 });
    shop.box(finish, [x, y, 0.004], [w, h, 0.008], { bevel: 0.0028 });
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) bolt(x + sx * (w / 2 - 0.013), y + sy * (h / 2 - 0.013), 0.008, 0.0046);
    if (title) shop.label(title, x, y, Math.min(0.03, h * 0.5, (w * 0.62) / LABEL_GRID.aspect), 0.0092);
  };
  /** A folded grab handle, standing off a surface. */
  const handle = (x: number, y: number, w: number, finish: Finish = 'steel', stand = 0.03) => {
    shop.pipe(finish, [[x - w / 2, y, 0], [x - w / 2, y, stand * 0.8], [x - w / 2 + 0.012, y, stand], [x + w / 2 - 0.012, y, stand], [x + w / 2, y, stand * 0.8], [x + w / 2, y, 0]], 0.0055, 30);
    for (const s of [-1, 1]) shop.box('steel', [x + (s * w) / 2, y, 0.002], [0.024, 0.02, 0.005], { bevel: 0.0015 });
  };

  // --- Instrument panels -------------------------------------------------
  const half = PANELS.height / 2;
  const strips: THREE.BufferGeometry[] = [], keys: THREE.BufferGeometry[] = [];
  const total = KEY.groups.reduce((a, b) => a + b);
  let first = 0;
  const screens = {} as CockpitParts['screens'];
  (['left', 'centre', 'right'] as const).forEach((name, i) => {
    const frame = frames[name], w = name === 'centre' ? PANELS.centreWidth : PANELS.sideWidth;
    const sw = name === 'centre' ? SCREENS.centre : SCREENS.side;
    const [ky, kh] = ROWS.keys, count = KEY.groups[i], kw = sw / count;
    shop.in(frame, () => {
      shop.box('panel', [0, 0, -0.03], [w, PANELS.height + 0.02, 0.06], { bevel: 0.008 });
      bezel(0, ROWS.display[0], sw, ROWS.display[1], 0.011);
      bezel(0, ROWS.strip[0], sw, ROWS.strip[1], 0.006, 0.006);
      for (const s of [-1, 1]) for (const y of [0.09, -0.018, -0.13]) bolt(s * (w / 2 - 0.007), y, 0, 0.0036);
      // Push keys, proud of the panel. Their lit faces are part of one shared picture.
      shop.box('trim', [0, ky, 0.0005], [sw + 0.012, kh + 0.012, 0.004], { bevel: 0.001 });
      for (let k = 0; k < count; k++) shop.box('trim', [(k - (count - 1) / 2) * kw, ky, 0.008], [kw - 0.006, kh, 0.022], { bevel: 0.0045 });
      // Padded hood over the screens, with a welt along its edge and a thin metal strip under it.
      shop.box('trim', [0, half + 0.016, 0.045], [w + 0.034, 0.026, 0.15], { bevel: 0.0115, rx: 0.1 });
      shop.rod('trim', [-w / 2 - 0.012, half + 0.0215, 0.118], [w / 2 + 0.012, half + 0.0215, 0.118], 0.0042, 8);
      shop.box('steel', [0, half + 0.0015, 0.062], [w + 0.012, 0.0035, 0.1], { bevel: 0.001, rx: 0.1 });
      shop.box('frame', [0, half + 0.03, -0.01], [w + 0.03, 0.016, 0.09], { bevel: 0.005, rx: 0.1 });
    });
    screens[name] = face(frame, 0, ROWS.display[0], 0.006, sw, ROWS.display[1]);
    strips.push(face(frame, 0, ROWS.strip[0], 0.004, sw, ROWS.strip[1], STRIP[i] / STRIP[3], STRIP[i + 1] / STRIP[3]));
    for (let k = 0; k < count; k++) {
      keys.push(face(frame, (k - (count - 1) / 2) * kw, ky, 0.0195, kw - 0.012, kh - 0.006, (first + k + 0.02) / total, (first + k + 0.98) / total));
    }
    first += count;
  });
  screens.strip = mergeGeometries(strips)!;
  screens.keys = mergeGeometries(keys)!;

  const on = (frame: THREE.Matrix4, p: P3): P3 => { const q = v3(p).applyMatrix4(frame); return [q.x, q.y, q.z]; };
  for (const s of [-1, 1]) {
    const side = s < 0 ? frames.left : frames.right;
    const inner = -s * PANELS.sideWidth / 2, outer = s * PANELS.sideWidth / 2, c = s * PANELS.centreWidth / 2;
    // Posts that close the joints between the panels, each with a hinge and two dimmer knobs.
    const top = mix(on(frames.centre, [c, half + 0.03, -0.03]), on(side, [inner, half + 0.03, -0.03]), 0.5);
    const foot = mix(on(frames.centre, [c, -half - 0.02, -0.03]), on(side, [inner, -half - 0.02, -0.03]), 0.5);
    shop.beam('frame', top, foot, 0.05, 0.07, 0.01, [0, 0, 1]);
    const post = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-rad(PANELS.tilt), rad(PANELS.turn) * -s * 0.5, 0, 'YXZ')).setPosition(v3(mix(top, foot, 0.5)));
    shop.in(post, () => {
      shop.box('trim', [0, 0, 0.034], [0.018, 0.3, 0.006], { bevel: 0.002 });
      for (const y of [-0.105, 0.115]) shop.rod('steel', [0, y - 0.022, 0.039], [0, y + 0.022, 0.039], 0.006, 12);
      for (const y of [-0.05, -0.015]) {
        shop.rod('steel', [0, y, 0.036], [0, y, 0.0395], 0.0095, 16);
        shop.rod('trim', [0, y, 0.039], [0, y, 0.053], 0.0074, 12, 0.0066);
      }
      shop.rod(s < 0 ? 'cyan' : 'amber', [0, 0.02, 0.037], [0, 0.02, 0.0405], 0.0032, 10);
      bolt(0, 0.062, 0.037, 0.0036);
    });
    // Outer cheek and the body of the dashboard below each side panel.
    shop.beam('frame', on(side, [outer, half + 0.03, -0.03]), on(side, [outer, -half - 0.03, -0.02]), 0.05, 0.1, 0.012, [0, 0, 1]);
    shop.plate('panel', [on(side, [inner, -half, -0.01]), on(side, [outer, -half, -0.01]), [s * 1.14, -0.66, -0.55], [s * 0.36, -0.74, -0.7]], 0.04);
    shop.plate('trim', [on(side, [outer, half, -0.02]), on(side, [outer, -half, -0.02]), [s * 1.24, -0.66, -0.45], [s * 1.36, -0.42, -0.6]], 0.03);
    // Deck between the hood and the foot of the windshield, and the cable loom that crosses it.
    shop.plate('trim', [on(side, [inner, half + 0.026, -0.04]), on(side, [outer, half + 0.026, -0.04]), mirror(GLASS.sideLow, s), mirror(GLASS.frontLow, s)], 0.02, [0, 2, 0]);
    shop.loom(['trim', 'accent', 'trim', 'steel'], [[s * 0.34, -0.4, -1.5], [s * 0.6, -0.385, -1.42], [s * 0.95, -0.385, -1.12], [s * 1.2, -0.39, -0.8], [s * 1.33, -0.42, -0.62]], 0.008, [s * -0.6, 0, -0.7]);
    // Lower edge of the side panel down to the lower console.
    shop.plate('panel', [on(frames.centre, [c, -half, -0.02]), on(side, [inner, -half, -0.02]), [s * 0.4, -0.76, -0.62], on(frames.console, [s * CONSOLE.width / 2, CONSOLE.height / 2, -0.02])], 0.03);
    // Conduits from the back of the side panel down behind the console.
    shop.loom(['trim', 'steel', 'accent'], [on(side, [inner * 0.6, -half - 0.02, 0]), on(side, [inner * 0.62, -half - 0.09, 0.025]), [s * 0.47, -0.75, -0.6], [s * 0.45, -0.95, -0.56]], 0.0085, [1, 0, 0]);
  }
  shop.plate('trim', [on(frames.centre, [-0.3, half + 0.026, -0.04]), on(frames.centre, [0.3, half + 0.026, -0.04]), GLASS.frontLow, mirror(GLASS.frontLow, -1)], 0.02, [0, 2, 0]);
  // Things standing on the deck, seen against the window: a sun sensor, and vents that keep the glass clear.
  shop.box('panel', [0, -0.375, -1.32], [0.16, 0.028, 0.1], { bevel: 0.008 });
  shop.rod('steel', [0, -0.365, -1.32], [0, -0.345, -1.32], 0.012, 16, 0.009);
  for (const s of [-1, 1]) {
    shop.box('steel', [s * 0.4, -0.4, -1.5], [0.42, 0.012, 0.05], { bevel: 0.003 });
    for (let i = 0; i < 12; i++) shop.box('trim', [s * (0.22 + i * 0.033), -0.392, -1.5], [0.012, 0.006, 0.036], { bevel: 0.001 });
  }

  // --- Lower console -----------------------------------------------------
  const lower = frames.console, [cw, ch] = CONSOLE.screen;
  shop.in(lower, () => {
    shop.box('panel', [0, 0, -0.03], [CONSOLE.width, CONSOLE.height, 0.06], { bevel: 0.01 });
    bezel(0, 0, cw, ch, 0.014);
    screws(CONSOLE.width - 0.02, CONSOLE.height - 0.02, 0, 6, 3);
    // Side rails to steady a hand on.
    for (const s of [-1, 1]) {
      shop.box('steel', [s * (CONSOLE.width / 2 + 0.004), 0, -0.012], [0.007, CONSOLE.height - 0.05, 0.03], { bevel: 0.002 });
      shop.rod('trim', [s * (CONSOLE.width / 2 + 0.016), -0.17, 0.006], [s * (CONSOLE.width / 2 + 0.016), 0.17, 0.006], 0.0095, 10);
      for (const y of [-0.16, 0, 0.16]) shop.box('steel', [s * (CONSOLE.width / 2 + 0.011), y, 0], [0.018, 0.016, 0.02], { bevel: 0.003 });
    }
  });
  screens.console = face(lower, 0, 0, 0.006, cw, ch);
  shop.plate('panel', [on(frames.centre, [-0.3, -half - 0.005, 0]), on(frames.centre, [0.3, -half - 0.005, 0]), on(lower, [CONSOLE.width / 2, CONSOLE.height / 2 - 0.005, -0.005]), on(lower, [-CONSOLE.width / 2, CONSOLE.height / 2 - 0.005, -0.005])], 0.03);
  for (const s of [-1, 1]) shop.plate('frame', [on(lower, [s * CONSOLE.width / 2, CONSOLE.height / 2, -0.01]), on(lower, [s * CONSOLE.width / 2, -CONSOLE.height / 2, -0.01]), [s * 0.36, -1.15, -0.2], [s * 0.38, -1.15, -0.75]], 0.03);
  shop.plate('panel', [on(lower, [-0.33, -CONSOLE.height / 2, -0.02]), on(lower, [0.33, -CONSOLE.height / 2, -0.02]), [0.36, -1.15, -0.2], [-0.36, -1.15, -0.2]], 0.03, [0, 0, 1]);

  // --- Side consoles -----------------------------------------------------
  const flat = (s: number, x: number, z: number) => new THREE.Matrix4().makeRotationX(-Math.PI / 2).setPosition(s * x, -0.63, z);
  const needles = {} as CockpitParts['needles'];
  for (const s of [-1, 1]) {
    shop.box('panel', [s * 0.86, -0.72, -0.02], [0.56, 0.18, 1.3], { bevel: 0.014 });
    shop.box('frame', [s * 0.86, -0.98, -0.02], [0.5, 0.36, 1.25], { bevel: 0.01 });
    // Padded armrest along the inner edge, on a metal rail.
    shop.box('steel', [s * 0.584, -0.652, -0.02], [0.012, 0.03, 1.28], { bevel: 0.003 });
    shop.cushion('trim', [s * 0.602, -0.614, 0.22], [0.068, 0.034, 0.6], { round: 0.014 });
    // The front of the console: drawers with recessed pulls.
    for (const [z, w, title] of [[-0.42, 0.34, 'TOOLS'], [-0.02, 0.38, s < 0 ? 'RATIONS' : 'FIRST AID'], [0.38, 0.34, undefined]] as const) {
      shop.in(new THREE.Matrix4().makeRotationY(-s * Math.PI / 2).setPosition(s * 0.608, -0.95, z), () => {
        hatch(0, 0, w, 0.25, 'frame');
        shop.box('trim', [0, 0.075, 0.0075], [0.14, 0.036, 0.004], { bevel: 0.001 });
        handle(0, 0.075, 0.11, 'steel', 0.018);
        if (title) shop.label(title, 0, 0.01, 0.036, 0.0092);
      });
    }
    // Front bank, beside the throttle or the stick.
    shop.in(flat(s, 0.94, -0.46), () => bank(0, 0, 7, 3, 0.038, 'ttgbl', s < 0 ? 'THRUST' : 'ATT CTRL'));
    // Base plate of the throttle or stick, and trim sliders.
    shop.in(flat(s, s < 0 ? 0.7 : 0.7, s < 0 ? -0.2 : -0.16), () => {
      shop.box('trim', [0, 0, 0.001], [0.15, 0.21, 0.006], { bevel: 0.002 });
      shop.box('panel', [0, 0, 0.005], [0.138, 0.198, 0.006], { bevel: 0.002 });
      for (const a of [-1, 1]) for (const b of [-1, 1]) bolt(a * 0.058, b * 0.088, 0.008, 0.0036);
      if (s < 0) for (let i = 0; i <= 8; i++) shop.box(i === 4 ? 'amber' : 'steel', [-0.055, (i / 8 - 0.5) * 0.13, 0.0084], [i % 4 ? 0.008 : 0.014, 0.0018, 0.0008], { bevel: 0.0002 });
    });
    shop.in(flat(s, 0.9, -0.2), () => {
      hatch(0, 0, 0.19, 0.2, 'panel');
      if (s < 0) {
        // Two dials that show the fuel left and the drive's output.
        for (const [k, name] of ['FUEL', 'THRUST'].entries()) {
          const x = (k - 0.5) * 0.088;
          shop.rod('steel', [x, 0.018, 0.006], [x, 0.018, 0.0125], 0.039, 28, 0.0365);
          shop.rod('trim', [x, 0.018, 0.012], [x, 0.018, 0.0132], 0.0335, 28);
          for (let i = 0; i <= 10; i++) {
            const a = (1.25 - i * 0.15) * Math.PI, r = i % 5 ? 0.0285 : 0.0265;
            shop.rod(k === 0 && i < 2 ? 'amber' : 'steel', [x + Math.cos(a) * r, 0.018 + Math.sin(a) * r, 0.0134], [x + Math.cos(a) * 0.0315, 0.018 + Math.sin(a) * 0.0315, 0.0134], 0.0008, 4);
          }
          shop.label(name as Label, x, -0.045, 0.021, 0.0092);
        }
      } else for (const x of [-0.055, 0, 0.055]) slider(x, 0.005, 0.15, 0.25 + random() * 0.6, x ? 'steel' : 'accent');
    });
    shop.in(flat(s, 1.06, -0.2), () => { shop.box('trim', [0, 0, 0.002], [0.06, 0.2, 0.006], { bevel: 0.002 }); for (let i = 0; i < 5; i++) shop.rod(i === 1 ? 'amber' : i === 4 ? 'dim' : 'cyan', [0, (i - 2) * 0.036, 0.004], [0, (i - 2) * 0.036, 0.0085], 0.0055, 10, 0.004); });
    shop.in(flat(s, 0.94, 0.1), () => bank(0, 0, 8, 5, 0.036, 'cccccl', 'CIRCUIT BREAKERS'));
    if (s < 0) {
      // A clipboard with the flight plan, under a strap.
      shop.in(flat(s, 0.92, 0.42), () => {
        shop.box('steel', [0, 0, 0.004], [0.2, 0.27, 0.005], { bevel: 0.002, rz: 0.12 });
        shop.box('quilt', [0.002, -0.008, 0.008], [0.175, 0.235, 0.004], { bevel: 0.001, rz: 0.12 });
        shop.box('steel', [-0.016, 0.125, 0.012], [0.07, 0.03, 0.012], { bevel: 0.004, rz: 0.12 });
        shop.box('trim', [0, -0.03, 0.0112], [0.34, 0.022, 0.003], { bevel: 0.001 });
      });
    } else {
      // A cup holder with a lidded flask, and a stowed headset.
      shop.in(flat(s, 0.8, 0.44), () => {
        shop.rod('trim', [0, 0, 0], [0, 0, 0.02], 0.052, 24, 0.05);
        shop.rod('steel', [0, 0, 0.012], [0, 0, 0.135], 0.037, 24, 0.035);
        shop.rod('accent', [0, 0, 0.135], [0, 0, 0.158], 0.036, 24, 0.031);
        shop.rod('steel', [0, 0, 0.055], [0, 0, 0.062], 0.0385, 24);
      });
      shop.in(flat(s, 1.0, 0.44), () => {
        shop.pipe('trim', [[-0.07, -0.05, 0.03], [-0.075, 0.03, 0.05], [0, 0.085, 0.055], [0.075, 0.03, 0.05], [0.07, -0.05, 0.03]], 0.0095, 24);
        for (const e of [-1, 1]) { shop.rod('trim', [e * 0.085, -0.055, 0.032], [e * 0.052, -0.055, 0.032], 0.036, 20, 0.032); shop.rod('steel', [e * 0.085, -0.055, 0.032], [e * 0.09, -0.055, 0.032], 0.022, 16); }
        shop.pipe('steel', [[-0.08, -0.07, 0.03], [-0.06, -0.12, 0.03], [0, -0.135, 0.035]], 0.0025, 12);
      });
    }
    // Slanted switch panel beside the side display.
    shop.in(facing(s * 58, -25, 1.12), () => {
      shop.box('frame', [0, 0, -0.036], [0.36, 0.32, 0.06], { bevel: 0.014 });
      shop.box('panel', [0, 0, -0.004], [0.34, 0.3, 0.008], { bevel: 0.003 });
      bank(0, 0.068, 8, 3, 0.036, 'tbbgl', s < 0 ? 'BUS A' : 'COMMS');
      bank(-0.078, -0.082, 4, 3, 0.036, 'tkl');
      bank(0.085, -0.082, 3, 3, 0.04, 'bbk');
      screws(0.326, 0.286, 0, 2, 2);
    });
    // Wall below the windows: a skin with frames, a blanket between them, and a cable run.
    shop.plate('frame', [mirror(GLASS.sideLow, s), mirror(GLASS.rearLow, s), [s * 1.2, -1.15, 0.95], [s * 1.12, -1.15, -0.75]], 0.05);
    shop.plate('frame', [mirror(GLASS.rearLow, s), [s * 1.4, -0.44, 0.95], [s * 1.2, -1.15, 0.95], [s * 1.19, -1.15, 0.25]], 0.05);
    const wall = (z: number, y: number): P3 => [s * (1.41 - ((-0.44 - y) / 0.71) * 0.22 - Math.max(0, -z) * 0.05 - 0.004), y, z];
    for (const z of [-0.5, -0.14, 0.22, 0.58]) shop.beam('frame', wall(z, -0.47), wall(z, -0.66), 0.03, 0.05, 0.006, [0, 0, 1]);
    for (const z of [-0.32, 0.04, 0.4, 0.76]) shop.beam('quilt', wall(z, -0.485), wall(z, -0.635), 0.31, 0.034, 0.012, [s, 0.3, 0]);
    shop.loom(['trim', 'accent', 'trim'], [wall(-0.6, -0.5), wall(-0.5, -0.5), wall(-0.14, -0.5), wall(0.22, -0.505), wall(0.58, -0.53), wall(0.9, -0.58)].map(([x, y, z]) => [x - s * 0.045, y, z] as P3), 0.0095, [0, 1, 0]);
  }
  for (const [k, name] of (['fuel', 'thrust'] as const).entries()) {
    const g = new Workshop();
    g.box('accent', [0.0095, 0, 0], [0.037, 0.0022, 0.0016], { bevel: 0.0005 });
    g.rod('accent', [0, 0, -0.001], [0, 0, 0.003], 0.0042, 12);
    const [mesh] = g.meshes(materials);
    mesh.position.set(-0.9 + (k - 0.5) * 0.088, -0.63 + 0.0146, -0.218);
    mesh.rotation.x = -Math.PI / 2;
    needles[name] = mesh;
  }

  // --- Window frames -----------------------------------------------------
  const G = GLASS, floor = -1.15, back = 0.98;
  /** A frame member: the structure, a dark seal against the glass, a bolted retaining strip, and the hull's lip outside. */
  const edge = (a: P3, b: P3, w: number, h: number, up: P3 = [0, 0, 1]) => {
    const inward = v3(mix(a, b, 0.5)).negate().normalize();
    const shift = (p: P3, k: number): P3 => [p[0] + inward.x * k, p[1] + inward.y * k, p[2] + inward.z * k];
    shop.beam('frame', a, b, w, h, 0.02, up);
    shop.beam('trim', shift(a, -h * 0.1), shift(b, -h * 0.1), w * 1.16, h * 0.22, 0.006, up);
    shop.beam('trim', shift(mix(a, b, 0.02), h * 0.34), shift(mix(a, b, 0.98), h * 0.34), w * 0.68, h * 0.36, 0.006, up);
    shop.beam('panel', shift(mix(a, b, 0.03), h * 0.42), shift(mix(a, b, 0.97), h * 0.42), w * 0.44, h * 0.26, 0.004, up);
    const n = Math.max(2, Math.round(v3(a).distanceTo(v3(b)) / 0.13));
    for (let i = 0; i < n; i++) {
      const p = shift(mix(a, b, (i + 0.5) / n), h * 0.53), q = shift(p, 0.007);
      shop.rod('steel', p, q, 0.0062, 6, 0.0056);
    }
  };
  /** A plate that ties two frame members together at a corner. */
  const gusset = (at: P3, a: P3, b: P3, size: number) => {
    const o = v3(at), u = v3(a).sub(o).normalize().multiplyScalar(size), w = v3(b).sub(o).normalize().multiplyScalar(size);
    const pull = o.clone().negate().normalize().multiplyScalar(0.062);
    const c = [o.clone().add(pull), o.clone().add(u).add(pull), o.clone().addScaledVector(u, 0.62).addScaledVector(w, 0.62).add(pull), o.clone().add(w).add(pull)].map((p) => [p.x, p.y, p.z] as P3);
    shop.plate('panel', c, 0.012);
    for (const [k, t] of [[1, 0.8], [3, 0.8], [2, 0.75], [0, 0]] as const) {
      const p = v3(mix(c[0], c[k], t)), q = p.clone().addScaledVector(pull, 0.09);
      shop.rod('steel', [p.x, p.y, p.z], [q.x, q.y, q.z], 0.0075, 6, 0.0068);
    }
  };
  for (const s of [-1, 1]) {
    const m = (p: P3) => mirror(p, s);
    edge(m(G.frontLow), m(G.frontHigh), 0.066, 0.13, [0, 1, 0]);
    edge(m(G.sideLow), m(G.sideHigh), 0.07, 0.12, [0, 0, 1]);
    edge(m(G.rearLow), m(G.rearHigh), 0.1, 0.13);
    edge(m(G.frontHigh), m(G.sideHigh), 0.09, 0.1, [0, 1, 0]);
    edge(m(G.sideHigh), m(G.rearHigh), 0.09, 0.1, [0, 1, 0]);
    edge(m(G.frontLow), m(G.sideLow), 0.09, 0.07, [0, 1, 0]);
    edge(m(G.sideLow), m(G.rearLow), 0.09, 0.07, [0, 1, 0]);
    gusset(m(G.frontHigh), m(G.frontLow), [0, G.frontHigh[1], G.frontHigh[2]], 0.12);
    gusset(m(G.frontHigh), m(G.frontLow), m(G.sideHigh), 0.12);
    gusset(m(G.sideHigh), m(G.sideLow), m(G.frontHigh), 0.12);
    gusset(m(G.sideHigh), m(G.sideLow), m(G.rearHigh), 0.12);
    // Load struts across the side windows, on forged end fittings.
    const a = m(mix(G.sideHigh, G.rearHigh, 0.12)), b = m(mix(G.sideLow, G.rearLow, 0.62));
    shop.rod('steel', a, b, 0.011, 12);
    shop.rod('trim', mix(a, b, 0.3), mix(a, b, 0.7), 0.0165, 14);
    for (const t of [0.29, 0.71]) shop.rod('accent', mix(a, b, t - 0.008), mix(a, b, t + 0.008), 0.0185, 14);
    for (const p of [a, b]) shop.box('frame', p, [0.05, 0.05, 0.07], { bevel: 0.01 });
    // Grab handle on the pillar, and a cable clipped along its inner side.
    const g1 = m(mix(G.frontLow, G.frontHigh, 0.42)), g2 = m(mix(G.frontLow, G.frontHigh, 0.7)), out = (p: P3): P3 => [p[0] - s * 0.03, p[1], p[2] + 0.125];
    shop.pipe('accent', [g1, out(mix(g1, g2, 0.12)), out(mix(g1, g2, 0.88)), g2], 0.0105, 20);
    for (const t of [0.12, 0.88]) shop.rod('steel', mix(out(mix(g1, g2, t)), out(mix(g1, g2, 0.5)), -0.02), mix(out(mix(g1, g2, t)), out(mix(g1, g2, 0.5)), 0.1), 0.0128, 12);
    // Roof beside the overhead rail: skin, blankets and ribs.
    shop.plate('frame', [m(G.frontHigh), m(G.sideHigh), [s * 0.66, 0.66, -0.35], [s * 0.38, 0.6, -0.9]], 0.05);
    shop.plate('frame', [m(G.sideHigh), m(G.rearHigh), [s * 0.68, 0.7, 0.3], [s * 0.66, 0.66, -0.35]], 0.05);
    shop.plate('frame', [m(G.rearHigh), [s * 1.08, 0.52, back], [s * 0.68, 0.7, back], [s * 0.68, 0.7, 0.3]], 0.05);
    shop.plate('frame', [m(G.rearHigh), m(G.rearLow), [s * 1.4, -0.44, back], [s * 1.08, 0.52, back]], 0.05);
    for (const [z, d] of [[-0.12, 0.38], [0.6, 0.62]] as const) shop.cushion('quilt', [s * 0.875, 0.585, z], [0.27, 0.03, d], { round: 0.018, rz: -s * 0.43 });
    shop.beam('frame', [s * 0.7, 0.665, -0.34], [s * 1.03, 0.5, -0.36], 0.05, 0.05, 0.008);
    shop.beam('frame', [s * 0.7, 0.68, 0.24], [s * 1.06, 0.51, 0.24], 0.05, 0.05, 0.008);
    shop.beam('quilt', [s * 1.12, 0.36, 0.66], [s * 1.33, -0.32, 0.66], 0.5, 0.03, 0.012, [s, 0.3, 0]);
    // Longitudinal beams with lightening holes, pipes and bundled cables along the roof.
    shop.beam('frame', [s * 0.42, 0.52, -1.12], [s * 0.5, 0.62, back], 0.06, 0.09, 0.014);
    for (let i = 0; i < 9; i++) {
      const z = -0.62 + i * 0.17, x = s * (0.42 + ((z + 1.12) / 2.1) * 0.08), y = 0.52 + ((z + 1.12) / 2.1) * 0.1;
      shop.rod('steel', [x - 0.0305, y, z], [x + 0.0305, y, z], 0.026, 16);
      shop.rod('trim', [x - 0.0315, y, z], [x + 0.0315, y, z], 0.0205, 16);
    }
    shop.rod('steel', [s * 0.52, 0.55, -0.97], [s * 0.6, 0.62, back], 0.0115, 12);
    shop.loom(['trim', 'accent', 'trim', 'steel', 'trim'], [[s * 0.6, 0.5, -1.08], [s * 0.64, 0.535, -0.8], [s * 0.675, 0.555, -0.45], [s * 0.69, 0.575, -0.05], [s * 0.7, 0.6, 0.4], [s * 0.71, 0.62, 0.95]], 0.0095, [0.9, -s * 0.35, 0]);
  }
  // Brow over the windshield, the sill under it, and ribs across the roof.
  edge(mirror(G.frontHigh, -1), G.frontHigh, 0.13, 0.1, [0, 1, 0]);
  edge(mirror(G.frontLow, -1), G.frontLow, 0.09, 0.07, [0, 1, 0]);
  // Heating wires, just inside the glass along the sill.
  for (let i = 0; i < 4; i++) { const t = 0.055 + i * 0.014; shop.rod('accent', mix(mirror(G.frontLow, -1), mirror(G.frontHigh, -1), t), mix(G.frontLow, G.frontHigh, t), 0.0009, 4); }
  shop.plate('frame', [[-0.42, 0.59, -1.14], [0.42, 0.59, -1.14], [0.4, 0.72, back], [-0.4, 0.72, back]], 0.04);
  for (const [z, d] of [[-0.2, 0.42], [0.3, 0.42], [0.79, 0.38]] as const) shop.cushion('quilt', [0, 0.625 + (z + 0.45) * 0.058, z], [0.8, 0.03, d], { round: 0.018, rx: -0.06 });
  for (const z of [-0.45, 0.05, 0.55]) {
    shop.beam('frame', [-0.66, 0.6 + (z + 0.45) * 0.05, z], [0.66, 0.6 + (z + 0.45) * 0.05, z], 0.06, 0.06, 0.012);
    shop.box('steel', [0, 0.567 + (z + 0.45) * 0.05, z], [1.2, 0.006, 0.03], { bevel: 0.002 });
  }
  // Dome light and a folded stretcher net along the ceiling.
  shop.rod('steel', [0, 0.612, -0.2], [0, 0.592, -0.2], 0.075, 28, 0.068);
  shop.rod('quilt', [0, 0.594, -0.2], [0, 0.588, -0.2], 0.056, 28, 0.05);

  // Outer skin behind the frames, so that no joint lets the stars through.
  shop.box('trim', [0, 0.77, -0.1], [1.7, 0.03, 2.2]);
  shop.box('trim', [0, 0.65, -1.2], [1.5, 0.24, 0.03]);
  shop.box('trim', [0, -0.88, -0.86], [2.6, 0.56, 0.03]);
  for (const s of [-1, 1]) shop.box('trim', [s * 1.52, -0.15, 0.72], [0.03, 1.8, 0.62]);

  // --- Overhead console --------------------------------------------------
  shop.in(new THREE.Matrix4().makeRotationX(0.95).setPosition(0, 0.545, -0.86), () => {
    shop.box('frame', [0, 0, -0.05], [0.5, 0.4, 0.1], { bevel: 0.016 });
    shop.box('panel', [0, 0, 0], [0.46, 0.36, 0.012], { bevel: 0.004 });
    shop.in(new THREE.Matrix4().makeTranslation(0, 0, 0.004), () => {
      bank(-0.11, 0.075, 5, 4, 0.036, 'tttb', 'EXT LIGHTS');
      bank(0.11, 0.075, 5, 4, 0.036, 'bblk', 'CABIN PRESS');
      bank(0, -0.105, 11, 3, 0.034, 'tttlg', 'MAIN BUS');
    });
    screws(0.44, 0.34, 0.006, 4, 3);
    for (const s of [-1, 1]) shop.box('steel', [s * 0.236, 0, 0.012], [0.008, 0.34, 0.03], { bevel: 0.002 });
  });
  // Tell-tales along the brow, two dimmed reading lamps on jointed arms, and sun visors folded up out of the way.
  for (let i = -3; i <= 3; i++) if (i) shop.box(Math.abs(i) === 3 ? 'amber' : i === 1 ? 'cyan' : 'dim', [i * 0.036, 0.4475, -1.115], [0.022, 0.007, 0.006], { bevel: 0.001 });
  for (const s of [-1, 1]) {
    shop.rod('steel', [s * 0.36, 0.53, -1.0], [s * 0.342, 0.5, -1.0], 0.007, 10);
    shop.rod('trim', [s * 0.342, 0.498, -1.003], [s * 0.33, 0.452, -0.975], 0.031, 20, 0.025);
    shop.rod('steel', [s * 0.3308, 0.456, -0.9774], [s * 0.3297, 0.4505, -0.9742], 0.0262, 20);
    shop.rod('amber', [s * 0.33, 0.452, -0.975], [s * 0.3297, 0.4498, -0.9738], 0.0185, 18);
    shop.rod('steel', [s * 0.43, 0.505, -1.1], [s * 0.6, 0.505, -1.1], 0.005, 8);
    shop.box('panel', [s * 0.515, 0.498, -1.02], [0.17, 0.009, 0.15], { bevel: 0.003, rx: 0.12 });
  }

  // --- Seat ----------------------------------------------------------------
  shop.box('frame', [0, -1.0, 0.16], [0.44, 0.24, 0.42], { bevel: 0.02 });
  for (const s of [-1, 1]) shop.box('steel', [s * 0.17, floor + 0.02, 0.1], [0.035, 0.03, 0.9], { bevel: 0.006 });
  shop.cushion('trim', [0, -0.86, 0.1], [0.46, 0.09, 0.44], { round: 0.03 });
  shop.cushion('quilt', [0, -0.835, 0.09], [0.32, 0.075, 0.38], { round: 0.039 });
  shop.cushion('trim', [0, -0.5, 0.38], [0.46, 0.72, 0.1], { round: 0.035, rx: 0.12 });
  shop.cushion('quilt', [0, -0.5, 0.345], [0.32, 0.6, 0.07], { round: 0.036, rx: 0.12 });
  for (const s of [-1, 1]) {
    shop.cushion('trim', [s * 0.2, -0.8, 0.1], [0.07, 0.09, 0.4], { round: 0.025 });
    shop.box('accent', [s * 0.1, -0.45, 0.302], [0.042, 0.5, 0.006], { bevel: 0.002, rx: 0.12, rz: s * 0.09 });
    shop.box('accent', [s * 0.12, -0.795, 0.06], [0.17, 0.006, 0.044], { bevel: 0.002, ry: s * 0.35 });
    shop.box('steel', [s * 0.105, -0.36, 0.293], [0.054, 0.034, 0.012], { bevel: 0.004, rx: 0.12 });
  }
  shop.rod('steel', [0, -0.796, 0.02], [0, -0.776, 0.02], 0.03, 20, 0.027);

  // --- Floor, back wall and hatch ----------------------------------------
  shop.box('trim', [0, floor - 0.02, 0.1], [2.5, 0.04, 1.9]);
  for (let z = -0.6; z < 0.9; z += 0.06) shop.box('panel', [0, floor + 0.006, z], [0.9, 0.012, 0.022], { bevel: 0.003 });
  for (const s of [-1, 1]) shop.box('steel', [s * 0.45, floor + 0.008, 0.12], [0.025, 0.02, 1.55], { bevel: 0.004 });
  shop.box('frame', [0, -0.2, back + 0.03], [3.0, 2.0, 0.06], { bevel: 0.01 });
  // Everything on the back wall is built facing the pilot.
  shop.in(new THREE.Matrix4().makeRotationY(Math.PI).setPosition(0, 0, back), () => {
    // Hatch: frame, door, window, wheel and latches.
    shop.box('panel', [0, -0.3, 0.02], [0.8, 1.6, 0.06], { bevel: 0.03 });
    shop.box('trim', [0, -0.3, 0.052], [0.66, 1.44, 0.014], { bevel: 0.006 });
    shop.box('frame', [0, -0.3, 0.07], [0.6, 1.38, 0.05], { bevel: 0.03 });
    for (const y of [-0.8, -0.3, 0.2]) shop.box('panel', [0, y, 0.098], [0.5, 0.05, 0.02], { bevel: 0.008 });
    shop.rod('steel', [0, 0.05, 0.094], [0, 0.05, 0.108], 0.1, 32, 0.094);
    shop.rod('trim', [0, 0.05, 0.106], [0, 0.05, 0.1095], 0.078, 32);
    for (let i = 0; i < 10; i++) { const a = i * 0.628; bolt(Math.cos(a) * 0.087, 0.05 + Math.sin(a) * 0.087, 0.107, 0.0045); }
    shop.rod('steel', [0, -0.5, 0.09], [0, -0.5, 0.16], 0.018, 14);
    shop.add('accent', new THREE.TorusGeometry(0.095, 0.0105, 10, 36), new THREE.Matrix4().makeTranslation(0, -0.5, 0.15));
    for (let i = 0; i < 3; i++) shop.rod('steel', [0, -0.5, 0.15], [Math.cos(i * 2.094 + 0.52) * 0.095, -0.5 + Math.sin(i * 2.094 + 0.52) * 0.095, 0.15], 0.007, 8);
    for (const s of [-1, 1]) for (const y of [-0.75, 0.15]) { shop.box('steel', [s * 0.315, y, 0.085], [0.07, 0.05, 0.04], { bevel: 0.008 }); shop.box('accent', [s * 0.3, y, 0.112], [0.03, 0.075, 0.014], { bevel: 0.004 }); }
    shop.label('!LOCK BEFORE LAUNCH', 0, 0.29, 0.062, 0.0962);
    shop.label('!MIND YOUR HEAD', 0, 0.435, 0.06, 0.0512);
    for (let i = 0; i < 4; i++) shop.label('#', (i - 1.5) * 0.15, -1.045, 0.05, 0.0512);
    for (const s of [-1, 1]) {
      shop.box('amber', [s * 0.46, 0.42, 0.03], [0.012, 0.08, 0.012], { bevel: 0.002 });
      shop.box('steel', [s * 0.46, 0.42, 0.022], [0.026, 0.1, 0.012], { bevel: 0.003 });
      // Upper lockers and equipment.
      shop.box('frame', [s * 0.79, 0.16, 0.06], [0.5, 0.36, 0.13], { bevel: 0.016 });
      shop.in(new THREE.Matrix4().makeTranslation(s * 0.79, 0.16, 0.125), () => {
        if (s < 0) bank(0, 0, 10, 6, 0.042, 'ttbkcl', 'BUS B');
        else {
          hatch(-0.117, 0, 0.215, 0.31, 'panel', 'FIRST AID'); hatch(0.117, 0, 0.215, 0.31, 'panel', 'SURVEY CAM');
          for (const x of [-0.117, 0.117]) handle(x, -0.1, 0.09);
        }
      });
      shop.box('panel', [s * 0.79, -0.13, 0.05], [0.5, 0.17, 0.1], { bevel: 0.012 });
      shop.in(new THREE.Matrix4().makeTranslation(s * 0.79, -0.13, 0.1), () => { vent(-s * 0.12, 0, 0.22, 0.13, 7); hatch(s * 0.125, 0, 0.21, 0.13, 'frame', s < 0 ? 'AIR SCRUB' : 'WATER RECYC'); });
      // Bottles or soft bags in the racks below.
      if (s < 0) {
        for (const x of [-0.95, -0.8, -0.65]) {
          shop.rod(x === -0.65 ? 'accent' : 'steel', [x, -0.95, 0.1], [x, -0.42, 0.1], 0.062, 24);
          shop.rod(x === -0.65 ? 'accent' : 'steel', [x, -0.42, 0.1], [x, -0.375, 0.1], 0.062, 24, 0.022);
          shop.rod('steel', [x, -0.375, 0.1], [x, -0.33, 0.1], 0.016, 12);
          shop.rod('trim', [x - 0.026, -0.335, 0.1], [x + 0.026, -0.335, 0.1], 0.01, 10);
        }
        for (const y of [-0.52, -0.82]) { shop.box('trim', [-0.8, y, 0.166], [0.5, 0.034, 0.008], { bevel: 0.002 }); shop.box('steel', [-0.72, y, 0.172], [0.05, 0.044, 0.01], { bevel: 0.003 }); }
        shop.label('O2 RESERVE', -0.875, -0.67, 0.05, 0.1645); shop.label('FIRE', -0.65, -0.67, 0.036, 0.1645);
      } else {
        shop.cushion('quilt', [0.8, -0.8, 0.11], [0.46, 0.34, 0.18], { round: 0.075 });
        shop.cushion('quilt', [0.78, -0.47, 0.1], [0.42, 0.26, 0.16], { round: 0.068, rz: 0.03 });
        for (const x of [0.68, 0.92]) shop.box('accent', [x, -0.65, 0.206], [0.03, 0.66, 0.006], { bevel: 0.002, rx: 0.02 });
        for (const x of [0.68, 0.92]) shop.box('steel', [x, -0.62, 0.21], [0.046, 0.04, 0.012], { bevel: 0.004 });
      }
    }
  });

  // --- Windows -----------------------------------------------------------
  const panes: P3[][] = [[mirror(G.frontLow, -1), G.frontLow, G.frontHigh, mirror(G.frontHigh, -1)]];
  for (const s of [-1, 1]) {
    const m = (p: P3) => mirror(p, s);
    panes.push([m(G.frontLow), m(G.sideLow), m(G.sideHigh), m(G.frontHigh)], [m(G.sideLow), m(G.rearLow), m(G.rearHigh), m(G.sideHigh)]);
  }
  const glass = new THREE.Mesh(mergeGeometries(panes.map((p) => solidFrom(p.map(v3), [[0, 1, 2, 3]])))!, materials.glass);

  const solid = shop.meshes(materials), moving = { throttle: throttle(materials), stick: stick(materials) };
  const light = new CabinLight(solid.filter((m) => !FLAT.includes(m.name as Finish)).map((m) => m.geometry));
  for (const mesh of solid) if (mesh.name === 'label') light.bake(mesh.geometry);
  // Moving parts stand in the open, so one value does for all of each.
  for (const g of [moving.throttle, moving.stick, needles.fuel, needles.thrust]) g.traverse((o) => {
    if (o instanceof THREE.Mesh) openly(o.geometry);
  });
  return { solid, glass, screens, ...moving, needles, light };
}

/** Gives a part that moves the light of the open cabin. */
function openly(g: THREE.BufferGeometry): void {
  const n = g.attributes.position.count;
  g.setAttribute('shade', new THREE.BufferAttribute(new Float32Array(n).fill(0.85), 1));
  g.setAttribute('outlook', new THREE.BufferAttribute(Float32Array.from({ length: n * 4 }, (_, i) => [0, 0.1, -0.25, 0.2][i % 4]), 4));
}

export const radioFrame = (): THREE.Matrix4 => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rad(RADIO.tilt), rad(RADIO.turn), 0, 'YXZ')).setPosition(RADIO.x, RADIO.y, RADIO.z);

/** The radio in its place in the cabin, on a hinge along its upper edge. `fold` turns it up under the roof. */
export function radioSet(materials: CockpitMaterials): { group: THREE.Group; screen: THREE.BufferGeometry; fold: (share: number) => void } {
  const shop = new Workshop(), frame = radioFrame(), { width: w, height: h } = RADIO, top = h / 2 + 0.02;
  shop.in(frame, () => {
    shop.box('panel', [0, 0, -0.018], [w + 0.03, h + 0.03, 0.032], { bevel: 0.008 });
    for (const s of [-1, 1]) {
      shop.box('trim', [s * (w / 2 + 0.006), 0, 0.002], [0.012, h + 0.024, 0.016], { bevel: 0.004 });
      shop.box('trim', [0, s * (h / 2 + 0.006), 0.002], [w + 0.012, 0.012, 0.0155], { bevel: 0.004 });
      shop.box('steel', [s * w * 0.32, top + 0.006, -0.012], [0.05, 0.022, 0.022], { bevel: 0.004 });
      shop.box('accent', [s * (w / 2 + 0.02), 0, -0.012], [0.012, h * 0.5, 0.02], { bevel: 0.004 });
    }
    shop.rod('steel', [-w * 0.42, top + 0.014, -0.012], [w * 0.42, top + 0.014, -0.012], 0.006, 12);
  });
  const parts = shop.meshes(materials), inner = new THREE.Group(), group = new THREE.Group();
  for (const m of parts) openly(m.geometry);
  inner.add(...parts);
  group.add(inner);
  const hinge = new THREE.Vector3(0, top + 0.014, -0.012).applyMatrix4(frame), axis = new THREE.Vector3().setFromMatrixColumn(frame, 0).normalize();
  const fold = (share: number) => {
    // Turning about a point that is not the origin: put the hinge back where it was.
    group.quaternion.setFromAxisAngle(axis, -share * 1.75);
    group.position.copy(hinge).sub(hinge.clone().applyQuaternion(group.quaternion));
  };
  fold(1);
  return { group, screen: face(frame, 0, 0, 0.0005, w, h), fold };
}

/** The lever turns about its foot: forwards is more thrust. */
function throttle(materials: CockpitMaterials): THREE.Group {
  const shop = new Workshop();
  for (const x of [-0.028, 0.028]) {
    shop.beam('steel', [x, 0, 0], [x * 0.9, 0.13, 0], 0.012, 0.022, 0.003, [0, 0, 1]);
    shop.box('trim', [x, 0.155, 0], [0.046, 0.06, 0.075], { bevel: 0.013 });
    shop.box('cyan', [x, 0.187, -0.012], [0.02, 0.003, 0.008], { bevel: 0.0006 });
  }
  shop.box('accent', [0, 0.012, 0], [0.095, 0.02, 0.05], { bevel: 0.005 });
  const group = new THREE.Group();
  group.add(...shop.meshes(materials));
  group.position.set(-0.7, -0.63, -0.2);
  return group;
}

function stick(materials: CockpitMaterials): THREE.Group {
  const shop = new Workshop();
  shop.rod('trim', [0, 0, 0], [0, 0.035, 0], 0.042, 18, 0.02);
  shop.rod('steel', [0, 0.03, 0], [0, 0.075, 0], 0.012, 12);
  shop.rod('trim', [0, 0.07, 0.004], [0, 0.165, -0.012], 0.021, 14, 0.024);
  shop.box('trim', [0, 0.185, -0.018], [0.05, 0.045, 0.06], { bevel: 0.014, rx: -0.2 });
  shop.rod('accent', [-0.012, 0.204, -0.01], [-0.012, 0.213, -0.01], 0.006, 10);
  shop.rod('cyan', [0.012, 0.204, -0.01], [0.012, 0.21, -0.01], 0.004, 8);
  const group = new THREE.Group();
  group.add(...shop.meshes(materials));
  group.position.set(0.7, -0.63, -0.16);
  return group;
}
