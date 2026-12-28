import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { plated, wrapPanels } from '../plating';
import { shades } from '../ContactShade';
import { CUT_PARTS, cutout } from '../cutouts';
import { type Finish, type Surroundings, lit, weathered } from '../weather';

/** The finishes a structure is made of. Each becomes one mesh. */
export type Part =
  | 'hull' | 'dark' | 'trim' | 'accent' | 'steel' | 'roof' | 'panel' | 'glass' | 'garden' | 'field' | 'rock' | 'ice' | 'liquid' | 'white'
  | 'foil' | 'deck' | 'grate' | 'web' | 'mesh'
  | 'light' | 'guide' | 'hot' | 'soot';

export type Point = [number, number, number];
export type Geometry = Partial<Record<Part, THREE.BufferGeometry>>;

/** Something that gives off steam, a jet of gas or a flame. `rise` is in metres a second, `size` in metres, `life` in seconds. */
export interface Vent { at: Point; kind: 'steam' | 'jet' | 'fire'; rise: Point; size: number; life: number }

const UP = new THREE.Vector3(0, 1, 0);
export const TURN = Math.PI * 2;

/** A repeatable random number from 0 to 1 for a whole number. */
export const chance = (n: number): number => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };

/** Collects simple shapes, in metres, and joins them by finish. Boxes and tubes are placed by their centre. */
export class Kit {
  private readonly parts: Partial<Record<Part, THREE.BufferGeometry[]>> = {};
  private frame = new THREE.Matrix4();
  private count = 0;
  readonly vents: Vent[] = [];

  /** `plate` is how many metres one sheet of hull plates covers. */
  constructor(private readonly plate: number) {}

  /** Plates are laid on before a piece is turned into place, so that they follow its walls. */
  add(part: Part, g: THREE.BufferGeometry, at?: THREE.Matrix4): void {
    const own = part === 'soot' || CUT_PARTS.has(part), laid = own ? g.toNonIndexed() : wrapPanels(g, this.plate);
    if (!own) (laid.attributes.uv as THREE.BufferAttribute).applyMatrix3(new THREE.Matrix3().makeTranslation((this.count * 0.37) % 1, (this.count * 0.61) % 1));
    // Every window has a number of its own, by which it is bright or dim.
    if (part === 'light') laid.setAttribute('seed', new THREE.BufferAttribute(new Float32Array(laid.attributes.position.count).fill(chance(this.count)), 1));
    this.count++;
    if (at) laid.applyMatrix4(at);
    (this.parts[part] ??= []).push(laid.applyMatrix4(this.frame));
  }

  /** Draw with the origin moved to a place, turned about the vertical and tipped about the side axis. */
  at(x: number, y: number, z: number, turn: number, draw: () => void, tip = 0): void {
    const before = this.frame;
    this.frame = before.clone().multiply(new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(tip, turn, 0, 'YXZ')), new THREE.Vector3(1, 1, 1)));
    draw();
    this.frame = before;
  }

  /** Steam, a jet or a flame that starts at a point. */
  vent(kind: Vent['kind'], x: number, y: number, z: number, rise: Point, size: number, life: number): void {
    const at = new THREE.Vector3(x, y, z).applyMatrix4(this.frame), along = new THREE.Vector3(...rise).transformDirection(this.frame).multiplyScalar(Math.hypot(...rise));
    this.vents.push({ at: at.toArray(), kind, rise: along.toArray(), size, life });
  }

  /** The same thing several times round the vertical axis. */
  round(times: number, draw: (i: number) => void, start = 0): void {
    for (let i = 0; i < times; i++) this.at(0, 0, 0, start + (i / times) * TURN, () => draw(i));
  }

  box(part: Part, w: number, h: number, d: number, x = 0, y = 0, z = 0, turn = 0): void {
    this.add(part, new THREE.BoxGeometry(w, h, d), new THREE.Matrix4().makeRotationY(turn).setPosition(x, y, z));
  }

  tube(part: Part, top: number, bottom: number, h: number, x = 0, y = 0, z = 0, sides = 16): void {
    this.add(part, new THREE.CylinderGeometry(top, bottom, h, sides), new THREE.Matrix4().makeTranslation(x, y, z));
  }

  ball(part: Part, r: number, x = 0, y = 0, z = 0, squash = 1, sides = 20): void {
    this.add(part, new THREE.SphereGeometry(r, sides, Math.round(sides * 0.6)).scale(1, squash, 1), new THREE.Matrix4().makeTranslation(x, y, z));
  }

  /** The upper half of a ball, for domes. */
  dome(part: Part, r: number, x = 0, y = 0, z = 0, squash = 1, sides = 20): void {
    this.add(part, new THREE.SphereGeometry(r, sides, Math.round(sides * 0.4), 0, TURN, 0, Math.PI / 2).scale(1, squash, 1), new THREE.Matrix4().makeTranslation(x, y, z));
  }

  /** A ring lying flat, or the part of one that `arc` covers. */
  ring(part: Part, r: number, thick: number, x = 0, y = 0, z = 0, sides = 24, around = 6, arc = TURN): void {
    this.add(part, new THREE.TorusGeometry(r, thick, around, sides, arc).rotateX(Math.PI / 2), new THREE.Matrix4().makeTranslation(x, y, z));
  }

  /** A half hoop standing across the x axis, for ribs over tunnels. */
  hoop(part: Part, r: number, thick: number, x = 0, y = 0, z = 0): void {
    this.add(part, new THREE.TorusGeometry(r, thick, 5, 14, Math.PI), new THREE.Matrix4().makeTranslation(x, y, z));
  }

  /** A straight bar from one point to another: square, or round when it has more sides. */
  beam(part: Part, a: Point, b: Point, thick: number, sides = 4): void {
    const from = new THREE.Vector3(...a), along = new THREE.Vector3(...b).sub(from), l = along.length();
    this.add(part, new THREE.CylinderGeometry(thick * 0.7, thick * 0.7, l, sides, 1),
      new THREE.Matrix4().compose(from.addScaledVector(along, 0.5), new THREE.Quaternion().setFromUnitVectors(UP, along.normalize()), new THREE.Vector3(1, 1, 1)));
  }

  /** An upright lattice, from `base` wide at the foot to `top` wide at the head. */
  lattice(part: Part, base: number, top: number, h: number, bays: number, thick: number, x = 0, y = 0, z = 0): void {
    const wide = (k: number) => (base + ((top - base) * k) / bays) / 2;
    const corner = (i: number, k: number): Point => {
      const [sx, sz] = [[-1, -1], [1, -1], [1, 1], [-1, 1]][i % 4];
      return [x + sx * wide(k), y + (h * k) / bays, z + sz * wide(k)];
    };
    for (let i = 0; i < 4; i++) {
      this.beam(part, corner(i, 0), corner(i, bays), thick);
      for (let k = 0; k < bays; k++) {
        this.beam(part, corner(i, k + 1), corner(i + 1, k + 1), thick * 0.7);
        this.beam(part, k % 2 ? corner(i, k) : corner(i + 1, k), k % 2 ? corner(i + 1, k + 1) : corner(i, k + 1), thick * 0.6);
      }
    }
  }

  /**
   * A flat sheet with holes in it, `tile` metres to one repeat of its pattern. It faces up, or +z when `tip` is a quarter turn; a quarter turn of `roll` stands its length upright.
   * Patterns that must end cleanly at an edge get a whole number of repeats.
   */
  sheet(part: 'grate' | 'web' | 'mesh', w: number, h: number, tile: number, x = 0, y = 0, z = 0, turn = 0, tip = 0, roll = 0): void {
    const g = new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2).rotateX(tip).rotateZ(roll), uv = g.attributes.uv, across = Math.max(1, Math.round(w / tile)), along = part === 'web' ? 1 : Math.max(1, Math.round(h / tile));
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * across, uv.getY(i) * along);
    this.add(part, g, new THREE.Matrix4().makeRotationY(turn).setPosition(x, y, z));
  }

  /** A flat ring of the same. */
  washer(part: 'grate' | 'mesh', inner: number, outer: number, tile: number, x = 0, y = 0, z = 0, sides = 40): void {
    const g = new THREE.RingGeometry(inner, outer, sides).rotateX(-Math.PI / 2), uv = g.attributes.uv, p = g.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / tile, p.getZ(i) / tile);
    this.add(part, g, new THREE.Matrix4().makeTranslation(x, y, z));
  }

  /** A dish that looks up, with its horn on three legs. */
  dish(r: number, x = 0, y = 0, z = 0, part: Part = 'white'): void {
    const curve: THREE.Vector2[] = [];
    for (let i = 0; i <= 8; i++) curve.push(new THREE.Vector2(Math.max(0.01, (r * i) / 8), 0.32 * r * (i / 8) ** 2));
    for (let i = 8; i >= 0; i--) curve.push(new THREE.Vector2(Math.max(0.01, (r * i) / 8), 0.32 * r * (i / 8) ** 2 - r * 0.04 - (1 - i / 8) * r * 0.1));
    // The lathe turns clockwise, so the curve runs from the back to the front to face outwards.
    this.add(part, new THREE.LatheGeometry(curve.reverse(), Math.max(16, Math.min(40, Math.round(r)))), new THREE.Matrix4().makeTranslation(x, y, z));
    const horn: Point = [x, y + r * 0.72, z];
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TURN;
      this.beam('steel', [x + Math.cos(a) * r * 0.7, y + r * 0.16, z + Math.sin(a) * r * 0.7], horn, Math.max(0.3, r * 0.018));
    }
    this.tube('dark', r * 0.05, r * 0.09, r * 0.12, ...horn, 8);
  }

  /** A light dish of wire mesh on ribs, for long waves. */
  wireDish(r: number, x = 0, y = 0, z = 0, ribs = 12): void {
    const depth = 0.3 * r, curve = Array.from({ length: 9 }, (_, i) => new THREE.Vector2(Math.max(0.01, (r * i) / 8), depth * (i / 8) ** 2));
    const g = new THREE.LatheGeometry(curve, 36), uv = g.attributes.uv, p = g.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / 5, p.getZ(i) / 5);
    this.add('mesh', g, new THREE.Matrix4().makeTranslation(x, y, z));
    for (let i = 0; i < ribs; i++) for (let k = 0; k < 4; k++) {
      const a = (i / ribs) * TURN, at = (t: number): Point => [x + Math.cos(a) * r * t, y + depth * t * t - r * 0.012, z + Math.sin(a) * r * t];
      this.beam('steel', at(k / 4), at((k + 1) / 4), Math.max(0.25, r * 0.012));
    }
    this.ring('steel', r, Math.max(0.2, r * 0.012), x, y + depth, z, 36, 5);
    for (let i = 0; i < 3; i++) { const a = (i / 3) * TURN; this.beam('steel', [x + Math.cos(a) * r * 0.6, y + depth * 0.36, z + Math.sin(a) * r * 0.6], [x, y + r * 0.7, z], Math.max(0.25, r * 0.014)); }
    this.tube('dark', r * 0.05, r * 0.08, r * 0.1, x, y + r * 0.7, z, 8);
  }

  /** A frame of solar cells lying flat, `l` long on the z axis. */
  cells(w: number, l: number, x = 0, y = 0, z = 0, rows = 5): void {
    const rim = Math.min(w, l) * 0.03;
    this.box('panel', w, rim * 0.9, l, x, y, z);
    for (const s of [-1, 1]) this.box('steel', rim, rim * 1.8, l + rim, x + (s * w) / 2, y, z);
    for (let k = 0; k <= rows; k++) this.box('steel', w, rim * 1.5, rim * 0.6, x, y, z + (k / rows - 0.5) * l);
  }

  /** A row of windows on a wall that faces +z, some of them dark. */
  windows(count: number, step: number, w: number, h: number, x: number, y: number, z: number, seed = 1): void {
    for (let i = 0; i < count; i++) if (chance(i * 7.3 + seed * 31 + y) > 0.24) this.box('light', w, h, 0.5, x + (i - (count - 1) / 2) * step, y, z);
  }

  merge(): Geometry {
    return Object.fromEntries(Object.entries(this.parts).map(([name, list]) => [name, mergeGeometries(list)!]));
  }
}

/** The colours that set one place apart from the next. */
export interface Palette { hull: number; trim: number; accent: number; light: number; dark?: number; roof?: number; rock?: number; /** It was grown by others, not built by people. */ grown?: boolean }

/** A soft round spot, for soot. */
function spot(): THREE.CanvasTexture {
  const c = document.createElement('canvas').getContext('2d')!;
  c.canvas.width = c.canvas.height = 128;
  const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [at, v] of [[0, 255], [0.35, 150], [0.7, 45], [1, 0]]) g.addColorStop(at, `rgb(${v},${v},${v})`);
  c.fillStyle = g;
  c.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c.canvas);
}

let stone: THREE.CanvasTexture | null = null;
/** Blotches and pits, so that rock has some grain in shade too. */
function stoneTexture(): THREE.CanvasTexture {
  const n = 256, c = document.createElement('canvas').getContext('2d')!;
  c.canvas.width = c.canvas.height = n;
  c.fillStyle = '#c8c8c8';
  c.fillRect(0, 0, n, n);
  for (let i = 0; i < 1500; i++) {
    const r = 1 + chance(i) ** 4 * 26, x = chance(i + 0.3) * n, y = chance(i + 0.6) * n, v = chance(i + 0.9) > 0.5 ? 255 : 40;
    c.fillStyle = `rgba(${v},${v},${v},${0.05 + 0.12 / Math.sqrt(r)})`;
    // Drawn again across each edge, so that the pattern repeats without a seam.
    for (const dx of [-n, 0, n]) for (const dy of [-n, 0, n]) { c.beginPath(); c.arc(x + dx, y + dy, r, 0, TURN); c.fill(); }
  }
  const t = new THREE.CanvasTexture(c.canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const plain = (color: number, roughness: number, metalness: number, more: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, flatShading: true, ...more });

/** How each finish takes dirt and reflects. */
const WEAR: Partial<Record<Part, Finish>> = {
  hull: { grime: 0.6, chips: 0.45 }, dark: { grime: 0.7 }, roof: { grime: 0.75, chips: 0.4 }, trim: { grime: 0.5, chips: 0.6 }, accent: { grime: 0.5, chips: 0.6 }, foil: { grime: 0.1, mirror: 0.04, rough: 1, foil: true }, white: { grime: 0.35 },
  steel: { grime: 0.45, mirror: 0.1 }, deck: { grime: 0.3, mirror: 0.08, dusty: false }, grate: { grime: 0.5 }, web: { grime: 0.45 }, mesh: { grime: 0.2 }, panel: { grime: 0.12, mirror: 0.08 }, glass: { grime: 0.08, mirror: 0.16 }, liquid: { grime: 0, mirror: 0.05, dusty: false },
  garden: { grime: 0, mirror: 0.03 }, field: { grime: 0, rough: 0.5, dusty: false }, rock: { grime: 0.2, rough: 0.9 }, ice: { grime: 0.1, rough: 0.55, mirror: 0.02 },
};

/** What a grown station is grown of. */
const GROWN = ['hull', 'dark', 'roof', 'trim', 'accent', 'white'] as const;

let sooty: THREE.Texture | null = null;

/** The finishes for one place, in the light of what is round it. */
export function finishes(p: Palette, around: Surroundings): Record<Part, THREE.Material> {
  const leaves = (stone ??= stoneTexture());
  const made: Record<Part, THREE.Material> = {
    steel: plain(0x8a949a, 0.45, 0.42),
    foil: plain(0xe0a860, 0.42, 0.85),
    // Bare plates, polished by all that was ever dragged over them.
    deck: plated(0xa9afb3, 0.26, 0.85),
    grate: cutout('grate', 0x7c868c), web: cutout('web', 0x8f999f), mesh: cutout('mesh', 0xb4bcc0),
    panel: plain(0x1b3560, 0.24, 0.35),
    glass: plain(0x1d4657, 0.12, 0.3, { emissive: 0x12313c, emissiveIntensity: 0.9 }),
    garden: plain(0x3d5f38, 0.22, 0.05, { map: leaves, emissive: 0x5c8a3c, emissiveIntensity: 0.2, emissiveMap: leaves }),
    field: plain(0x5f7a34, 0.95, 0, { map: leaves }),
    ice: plain(0xcfe3ec, 0.35, 0, { emissive: 0x163240, emissiveIntensity: 0.4 }),
    liquid: new THREE.MeshStandardMaterial({ color: 0x0c0a08, roughness: 0.12, metalness: 0.1 }),
    white: plain(0xe6eaea, 0.55, 0.05),
    soot: new THREE.MeshBasicMaterial({ color: 0x0d0c0b, alphaMap: (sooty ??= spot()), transparent: true, opacity: 0.4, depthWrite: false }),
    hull: plated(p.hull, 0.58, 0.12), dark: plated(p.dark ?? 0x616c73, 0.74, 0.18), roof: plated(p.roof ?? 0xa7afb0, 0.62, 0.15),
    trim: plated(p.trim, 0.55, 0.05), accent: plated(p.accent, 0.55, 0.05), rock: plain(p.rock ?? 0x6f6a64, 0.95, 0, { map: leaves }),
    light: lit(p.light, 2.4, true), guide: lit(0x74f0a4, 2.6), hot: lit(0xff7a2c, 3.4),
  };
  if (p.grown) for (const part of GROWN) {
    made[part].dispose();
    made[part] = plain({ hull: p.hull, dark: 0x4a5a5c, roof: p.roof ?? p.hull, trim: p.trim, accent: p.accent, white: p.hull }[part], 0.42, 0.1);
    weathered(made[part] as THREE.MeshStandardMaterial, around, { grime: 0.15, mirror: 0.05, rough: 0.35, grown: true });
  }
  for (const [part, wear] of Object.entries(WEAR)) if (!(p.grown && (GROWN as readonly string[]).includes(part))) weathered(made[part as Part] as THREE.MeshStandardMaterial, around, wear);
  return made;
}

/** The colours that lamps and hot parts throw on what is near them. */
export const glowOf = (p: Palette): Record<string, THREE.Color> =>
  ({ light: new THREE.Color(p.light), guide: new THREE.Color(0x74f0a4), hot: new THREE.Color(0xff7a2c) });

/** Turn joined shapes into meshes. */
export function furnish(group: THREE.Group, geometry: Geometry, materials: Record<Part, THREE.Material>): void {
  for (const [name, g] of Object.entries(geometry)) {
    const material = materials[name as Part];
    const mesh = new THREE.Mesh(g, material);
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = !(material instanceof THREE.MeshBasicMaterial);
    group.add(mesh);
    shades(mesh);
  }
}
