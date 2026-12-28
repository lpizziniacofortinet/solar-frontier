import * as THREE from 'three';
import { PAD } from '../../sim/Surface';
import { Kit, type Palette, type Point, TURN, chance } from './Kit';

/**
 * How one port on the ground is built, in metres: +Y up, -Z north. Ships land at the origin
 * facing north, on a pad 62 m in radius, so everything tall stands well clear of it. The game
 * keeps the ground level for 750 m round it.
 */
export interface PortDesign {
  palette: Palette;
  /** The red light at the highest point, seen from far off. */
  beacon: Point;
  draw(k: Kit): void;
}

/** Where the lamps stand round the main pad. */
export const LAMPS: [number, number][] = [[-70, -70], [70, -70], [-70, 70], [70, 70]];

const TOP = PAD * 1000;

/** A box that stands on the ground, or on something `y` high. */
const block = (k: Kit, part: Parameters<Kit['box']>[0], w: number, h: number, d: number, x: number, y: number, z: number, turn = 0): void => k.box(part, w, h, d, x, y + h / 2, z, turn);

function pad(k: Kit, x: number, z: number, r: number): void {
  k.at(x, 0, z, 0, () => {
    // The foot goes well below ground, as level ground is only level to the eye.
    k.add('dark', new THREE.CylinderGeometry(r, r + 5, 14, 8).rotateY(Math.PI / 8), new THREE.Matrix4().makeTranslation(0, TOP - 7.2, 0));
    k.add('roof', new THREE.CylinderGeometry(r - 3, r - 3, 0.4, 8).rotateY(Math.PI / 8), new THREE.Matrix4().makeTranslation(0, TOP - 0.2, 0));
    k.add('trim', new THREE.RingGeometry(r * 0.52, r * 0.57, 40).rotateX(-Math.PI / 2), new THREE.Matrix4().makeTranslation(0, TOP + 0.08, 0));
    for (const s of [-1, 1]) block(k, 'trim', r * 0.07, 0.06, r * 0.5, s * r * 0.17, TOP + 0.03, 0);
    block(k, 'trim', r * 0.34, 0.06, r * 0.07, 0, TOP + 0.03, 0);
    k.round(16, (i) => {
      block(k, 'guide', 1.6, 0.9, 1.6, r * 0.9, TOP, 0);
      if (i % 2) block(k, 'trim', 1.6, 0.3, r * 0.2, r * 0.82, TOP - 0.1, 0);
    }, 0.2);
    k.round(8, () => block(k, 'steel', 5, 9, 3, r * 0.93 + 3, TOP - 9.6, 0));
    // A net round the edge, for whoever or whatever is blown off it.
    k.washer('mesh', r * 0.96, r + 7, 3, 0, TOP - 0.9, 0, 48); k.ring('steel', r + 7, 0.25, 0, TOP - 0.9, 0, 48, 4);
    k.round(16, () => k.beam('steel', [r * 0.95, TOP - 3, 0], [r + 7, TOP - 1, 0], 0.4));
    for (let i = 0; i < 5; i++) block(k, 'steel', 7, 0.5, 1.4, r * 0.38, TOP - 0.8 - i * 0.55, r + 0.6 + i * 1.3);
    k.add('soot', new THREE.CircleGeometry(r * 0.5, 40).rotateX(-Math.PI / 2), new THREE.Matrix4().makeTranslation(0, TOP + 0.13, 0));
  });
}

/** What every port has: pads, lamps on masts, and lights along the way in from the south. */
function field(k: Kit, pads: [number, number][]): void {
  pad(k, 0, 0, 62);
  for (const [x, z] of pads) pad(k, x, z, 40);
  for (const [x, z] of LAMPS) { block(k, 'steel', 0.7, 16, 0.7, x, -0.5, z); block(k, 'dark', 4, 0.7, 1.4, x, 15.4, z); }
  for (let i = 0; i < 9; i++) for (const s of [-1, 1]) block(k, 'guide', 2, 2.4, 2, s * 34, 0, 95 + i * 45);
}

/** A road or a low causeway between two points on the ground. */
function road(k: Kit, a: [number, number], b: [number, number], w: number): void {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  k.box('dark', w, 5, Math.hypot(dx, dz), (a[0] + b[0]) / 2, -2.1, (a[1] + b[1]) / 2, Math.atan2(dx, dz));
}

/** A round passage lying on the ground, with ribs and small windows. */
function tunnel(k: Kit, a: [number, number], b: [number, number], r: number, part: 'hull' | 'garden' | 'dark' | 'roof' = 'hull'): void {
  const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz), ribs = Math.max(2, Math.round(l / 11));
  k.at((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2, Math.atan2(dx, dz), () => {
    k.add(part, new THREE.CylinderGeometry(r, r, l, 14, 1, false, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2));
    for (let i = 0; i <= ribs; i++) k.hoop('steel', r + 0.2, 0.5, 0, 0, (i / ribs - 0.5) * l);
    if (part !== 'garden') for (let i = 0; i < ribs; i++) for (const s of [-1, 1]) if (chance(i * 3 + s + l) > 0.3) k.box('light', 0.6, 1.6, 4, s * r * 0.95, r * 0.36, ((i + 0.5) / ribs - 0.5) * l);
  });
}

/** A dome on a drum, with ribs, a vent and a row of windows. */
function habitat(k: Kit, x: number, z: number, r: number, part: 'roof' | 'hull' | 'garden' | 'glass' = 'roof', squash = 0.72): void {
  k.at(x, 0, z, r, () => {
    k.dome(part, r, 0, 4, 0, squash, 26);
    k.tube('dark', r + 1.5, r + 2.5, 9, 0, 1, 0, 26);
    k.tube('trim', r + 1.8, r + 1.8, 1.2, 0, 5.4, 0, 26);
    for (let i = 0; i < 6; i++) k.add('steel', new THREE.TorusGeometry(r + 0.3, 0.7, 5, 22, Math.PI).scale(1, squash, 1).rotateY((i * Math.PI) / 6), new THREE.Matrix4().makeTranslation(0, 4, 0));
    if (part === 'garden' || part === 'glass') for (const h of [0.35, 0.68]) k.ring('steel', r * Math.sqrt(1 - h * h) + 0.3, 0.6, 0, 4 + r * h * squash, 0, 26, 5);
    k.tube('steel', 3.6, 4.6, 3, 0, r * squash + 4.6, 0, 12);
    k.round(Math.round(r / 2.8), (i) => { if (chance(i + r) > 0.2) k.box('light', 1.2, 2.2, 4, r + 2, 2.6, 0); });
  });
}

/** The glazed room at the top of a control tower. */
function cab(k: Kit, x: number, y: number, z: number, r: number, sides = 8): void {
  k.tube('dark', r, r * 0.66, r * 0.5, x, y, z, sides);
  k.tube('light', r * 0.97, r * 0.97, r * 0.2, x, y + r * 0.33, z, sides);
  for (let i = 0; i < sides; i++) { const a = ((i + 0.5) / sides) * TURN; k.box('dark', 0.7, r * 0.24, 0.7, x + Math.cos(a) * r, y + r * 0.33, z + Math.sin(a) * r); }
  k.tube('hull', r * 0.72, r * 1.02, r * 0.24, x, y + r * 0.55, z, sides);
}

function mast(k: Kit, x: number, y: number, z: number, h: number): void {
  k.beam('steel', [x, y, z], [x, y + h, z], 1);
  for (const [at, w] of [[0.3, 9], [0.55, 6], [0.8, 4]]) { k.box('steel', w, 0.6, 0.6, x, y + h * at, z); k.sheet('mesh', w * 0.9, 3, 1.5, x, y + h * at + 1.8, z, 0, Math.PI / 2); }
}

/** A barrel-roofed shed with its door to the south. */
function hangar(k: Kit, x: number, z: number, r: number, l: number, turn = 0): void {
  k.at(x, 0, z, turn, () => {
    k.add('hull', new THREE.CylinderGeometry(r, r, l, 16, 1, false, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2), new THREE.Matrix4().makeTranslation(0, -1, 0));
    for (let i = 0; i < 6; i++) k.hoop('steel', r + 0.3, 0.7, 0, -1, (i / 5 - 0.5) * (l - 2));
    block(k, 'dark', r * 1.4, r * 0.66, 1, 0, 0, l / 2 + 0.3);
    for (let i = 0; i < 5; i++) block(k, 'steel', 0.8, r * 0.66, 1.6, (i - 2) * r * 0.28, 0, l / 2 + 0.4);
    block(k, 'trim', r * 1.4, 1.4, 1.6, 0, 0, l / 2 + 0.4);
    block(k, 'light', r * 1.1, 1.2, 1.4, 0, r * 0.7, l / 2 + 0.4);
  });
}

/** Containers in rows, stacked up to `high`. */
function stacks(k: Kit, x: number, z: number, columns: number, rows: number, high: number, seed: number): void {
  for (let c = 0; c < columns; c++) for (let r = 0; r < rows; r++) for (let h = 0; h < Math.floor(chance(c * 13 + r * 7 + seed) * (high + 0.9)); h++) {
    const paint = chance(c * 5 + r * 3 + h * 11 + seed);
    block(k, paint < 0.22 ? 'accent' : paint < 0.42 ? 'trim' : paint < 0.75 ? 'hull' : 'dark', 12, 5.4, 5.4, x + c * 15, h * 5.6, z + r * 7.4);
  }
}

/** An upright tank with a cone roof, a ladder and a band of colour. */
function tank(k: Kit, x: number, z: number, r: number, h: number): void {
  k.tube('roof', r, r, h, x, h / 2 - 0.5, z, 20);
  k.tube('trim', r + 0.3, r + 0.3, 2, x, h * 0.74, z, 20);
  k.tube('steel', r * 0.6, r * 0.98, 2.4, x, h + 0.6, z, 20);
  k.washer('grate', r, r + 2.2, 1.5, x, h * 0.86, z, 28); k.ring('steel', r + 2.2, 0.14, x, h * 0.86 + 1.4, z, 28, 4);
  block(k, 'steel', 1.2, h + 2, 0.6, x, 0, z + r + 0.3);
}

/** A round pressure tank on legs. */
function sphere(k: Kit, x: number, z: number, r: number): void {
  k.at(x, 0, z, 0, () => {
    k.ball('hull', r, 0, r + 6, 0, 1, 22);
    k.ring('trim', r + 0.3, 0.9, 0, r + 6, 0, 30);
    k.round(7, () => k.beam('steel', [r * 0.96, 0, 0], [r * 0.96, r + 6, 0], 1.5, 6));
    k.tube('steel', 3, 3, 2, 0, r * 2 + 6.4, 0, 10);
  });
}

function car(k: Kit, x: number, z: number, turn: number): void {
  block(k, 'hull', 5.4, 2, 2.6, x, 1.2, z, turn); block(k, 'dark', 4.8, 1, 3, x, 0.5, z, turn); block(k, 'light', 5.6, 0.4, 1.6, x, 1.9, z, turn);
}

/** Pipes side by side on low trestles. */
function pipes(k: Kit, a: [number, number], b: [number, number], count = 3, part: 'steel' | 'hull' = 'steel'): void {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / l, nz = (b[0] - a[0]) / l;
  for (let i = 0; i < count; i++) { const s = (i - (count - 1) / 2) * 2.6; k.beam(part, [a[0] + nx * s, 3.6, a[1] + nz * s], [b[0] + nx * s, 3.6, b[1] + nz * s], 1.3, 6); }
  for (let i = 0; i <= l / 16; i++) { const t = (i * 16) / l; k.box('dark', count * 3, 5, 1.2, a[0] + (b[0] - a[0]) * t, 0.6, a[1] + (b[1] - a[1]) * t, Math.atan2(b[0] - a[0], b[1] - a[1])); }
}

/** Woomera: a busy spaceport on a living world. A curved glass terminal, a runway, a rocket at its gantry, silos and crops. */
const woomera: PortDesign = {
  palette: { hull: 0xf2efe6, trim: 0x2f6fa8, accent: 0xd8702c, light: 0xffe0ab },
  beacon: [52, 128, -200],
  draw(k) {
    field(k, [[-178, -30], [170, -40]]);
    // The terminal: an arc of glass under a sweeping roof, open towards the pads.
    k.at(0, 0, 20, 0, () => {
      for (let i = 0; i < 13; i++) k.at(0, 0, 0, (i - 7.4) * 0.105, () => k.at(0, 0, -205, 0, () => {
        const h = 26 + 9 * Math.sin((i / 12) * Math.PI);
        block(k, 'hull', 21.8, 5, 34, 0, -1, 0);
        block(k, 'glass', 21.4, h - 6, 28, 0, 4, 0);
        for (const x of [-7, 0, 7]) block(k, 'steel', 0.9, h - 6, 1.6, x, 4, 14);
        for (let f = 1; f < 4; f++) { block(k, 'hull', 21.6, 0.9, 29.4, 0, 4 + (f * (h - 6)) / 4, 0); k.windows(4, 5, 3.4, 1.6, 0, 6 + (f * (h - 6)) / 4, 14.2, i + f * 9); }
        k.at(0, h, 3, 0, () => { k.box('white', 22.4, 1.6, 48); k.box('trim', 22.4, 2, 1.4, 0, 0, 24); }, -0.1);
      }));
    });
    road(k, [0, -60], [0, -170], 14); road(k, [-140, -30], [-60, 0], 10); road(k, [130, -40], [60, 0], 10);
    // The tower: a slim white stem.
    k.tube('white', 6, 11, 96, 52, 46, -200, 16);
    for (const y of [30, 60]) k.tube('trim', 9.4 - y * 0.04, 9.8 - y * 0.04, 2.4, 52, y, -200, 16);
    cab(k, 52, 97, -200, 17, 12);
    mast(k, 52, 106, -200, 21);
    // The runway, east of everything.
    block(k, 'dark', 46, 5, 690, 285, -4.5, 0);
    for (let i = 0; i < 17; i++) { block(k, 'white', 1.6, 0.1, 18, 285, 0.5, -320 + i * 40); for (const s of [-1, 1]) block(k, 'guide', 1, 0.8, 1, 285 + s * 21, 0.5, -320 + i * 40); }
    for (const z of [-326, 326]) for (let i = 0; i < 8; i++) block(k, 'white', 2.2, 0.1, 22, 269 + i * 4.6, 0.5, z);
    road(k, [210, -40], [264, -40], 14);
    // A rocket at its gantry.
    k.at(-262, 0, -205, 0.4, () => {
      k.tube('dark', 40, 44, 12, 0, 1, 0, 8);
      k.lattice('accent', 16, 13, 104, 9, 1.5, -27, 6, 0);
      for (const y of [44, 68, 88]) { k.box('steel', 22, 2.4, 4, -12, y); k.box('accent', 3, 5, 6, -4, y); }
      k.tube('white', 8, 8, 62, 4, 42, 0, 20); k.tube('dark', 8.2, 8.2, 3, 4, 52, 0, 20); k.tube('trim', 8.2, 8.2, 8, 4, 28, 0, 20);
      // Cold propellant boils off through the side of the tanks.
      k.vent('steam', 12, 56, 2, [3.4, -1.2, 1], 5, 9); k.vent('steam', 4, 24, 9, [1.4, -1.6, 2.4], 6, 8); k.vent('steam', -4, 8, -6, [-3, 0.8, -2.4], 8, 10);
      k.add('white', new THREE.ConeGeometry(8, 24, 20), new THREE.Matrix4().makeTranslation(4, 85, 0));
      k.tube('dark', 5, 8.6, 6, 4, 9.6, 0, 16);
      k.at(4, 0, 0, 0, () => k.round(4, () => { k.tube('white', 3, 3, 34, 11, 27, 0, 12); k.add('trim', new THREE.ConeGeometry(3, 9, 12), new THREE.Matrix4().makeTranslation(11, 48.5, 0)); k.box('trim', 9, 12, 0.8, 13, 13); }, 0.5));
      k.tube('dark', 1, 1, 118, -27, 56, 0, 6);
    });
    road(k, [-262, -205], [-120, -165], 12);
    // Hangars, silos and the fields that fill them.
    for (let i = 0; i < 3; i++) hangar(k, 150 + i * 46, -190, 20, 62);
    for (let i = 0; i < 8; i++) { const x = -214 + (i % 4) * 22, z = 60 + Math.floor(i / 4) * 24; k.tube('steel', 9.4, 9.4, 34, x, 16, z, 16); k.dome('white', 9.6, x, 33, z, 0.55, 16); }
    k.beam('accent', [-226, 46, 72], [-136, 46, 72], 3); k.lattice('steel', 9, 9, 52, 5, 0.9, -132, 0, 72);
    for (const [x, z, r] of [[-262, 180, 72], [-128, 236, 64], [150, 200, 70], [132, 62, 30]]) {
      k.tube('field', r, r, 1.2, x, 0, z, 40);
      for (let i = 1; i < 5; i++) k.ring('rock', (r * i) / 5, 0.7, x, 0.3, z, 40, 4);
      k.beam('steel', [x, 4, z], [x + r * 0.9, 4, z + r * 0.3], 0.8);
      for (const t of [0, 0.45, 0.95]) k.beam('steel', [x + r * 0.9 * t, 0, z + r * 0.3 * t], [x + r * 0.9 * t, 4, z + r * 0.3 * t], 0.8);
    }
    stacks(k, 92, 92, 2, 7, 2, 4);
    for (const [x, z, a] of [[10, -112, 1.5], [-90, -12, 0.4], [100, -26, 2.7]]) car(k, x, z, a);
  },
};

/** Littrow: a mine on an airless moon. Homes under banks of soil, a winding tower, a smelter, and a long launch rail for ingots. */
const littrow: PortDesign = {
  palette: { hull: 0xc3c3bd, trim: 0xe0ac22, accent: 0x9c4a2e, light: 0xffe2b0, rock: 0x7c7a76, dark: 0x4d5357 },
  beacon: [44, 86, -150],
  draw(k) {
    field(k, [[-176, 20]]);
    // Homes, buried against radiation: only the fronts show.
    for (const [x, z, turn] of [[-60, -140, 0.15], [-108, -128, 0.35], [-12, -148, 0]]) k.at(x, 0, z, turn, () => {
      k.add('rock', new THREE.SphereGeometry(1, 22, 10, 0, TURN, 0, Math.PI / 2).scale(25, 17, 36), new THREE.Matrix4().makeTranslation(0, -1, -22));
      k.add('hull', new THREE.CylinderGeometry(13, 13, 16, 16, 1, false, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2), new THREE.Matrix4().makeTranslation(0, 0, 7));
      k.hoop('trim', 13.2, 1, 0, 0, 14.6);
      block(k, 'dark', 9, 8, 1, 0, 0, 15.2); block(k, 'light', 7, 1, 1.2, 0, 8.6, 15.2);
      for (const s of [-1, 1]) block(k, 'light', 2.6, 2.6, 1, s * 8, 4, 15);
      k.tube('steel', 1.4, 1.4, 12, 8, 18, -24, 8);
    });
    // The control tower is a lattice with a cabin on top.
    k.lattice('steel', 17, 10, 56, 6, 1.4, 44, -1, -150);
    cab(k, 44, 58, -150, 13);
    mast(k, 44, 65, -150, 20);
    // The winding tower over the shaft, with its wheel and back legs.
    k.at(-206, 0, -190, 0.5, () => {
      block(k, 'dark', 44, 14, 36, 0, -1, 0);
      k.lattice('trim', 20, 14, 74, 7, 2, 0, 10, 0);
      for (const s of [-1, 1]) k.beam('trim', [s * 9, 78, 0], [s * 16, 0, 58], 3);
      for (const s of [-4, 4]) { k.add('steel', new THREE.TorusGeometry(9, 0.9, 6, 24).rotateY(Math.PI / 2), new THREE.Matrix4().makeTranslation(s, 90, 0)); for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI; k.beam('steel', [s, 90 - Math.cos(a) * 9, -Math.sin(a) * 9], [s, 90 + Math.cos(a) * 9, Math.sin(a) * 9], 0.6); } }
      k.box('steel', 18, 2, 18, 0, 84);
      k.beam('dark', [4, 99, 2], [4, 12, 46], 0.4);
      block(k, 'hull', 22, 16, 18, 0, 0, 50); k.windows(4, 4.6, 3, 2.4, 0, 10, 59.2, 3);
    });
    // Conveyors carry the ore over to the smelter.
    const belt = (a: Point, b: Point): void => {
      k.beam('steel', a, b, 5); k.beam('trim', [a[0], a[1] + 3.4, a[2]], [b[0], b[1] + 3.4, b[2]], 2.4);
      for (let i = 1; i < 6; i++) { const t = i / 6, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t, z = a[2] + (b[2] - a[2]) * t; if (y > 5) k.beam('steel', [x, -1, z], [x, y, z], 1.6); }
    };
    belt([-190, 20, -214], [96, 46, -236]); belt([-226, 16, -178], [-262, 30, -96]);
    k.at(140, 0, -222, 0, () => {
      block(k, 'dark', 84, 34, 52, 0, -1, 0); block(k, 'hull', 48, 20, 44, -14, 33, 0); block(k, 'trim', 86, 2, 54, 0, 32, 0);
      for (let i = 0; i < 6; i++) block(k, 'steel', 1.6, 34, 1.8, (i - 2.5) * 15, 0, 26);
      block(k, 'hot', 26, 9, 0.8, 18, 3, 26.4); block(k, 'dark', 28, 2, 3, 18, 12, 27);
      for (const x of [22, 34]) { k.tube('hull', 4.6, 6.4, 62, x, 60, -8, 14); k.tube('trim', 5.6, 5.6, 4, x, 78, -8, 14); k.tube('hot', 4, 4, 1.4, x, 91, -8, 14); }
      k.windows(6, 6, 3.4, 2.4, -14, 44, 22.3, 7);
      for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) block(k, 'white', 7, 2, 3, -38 + i * 9, j * 2.1, 34 + (i % 2) * 4);
    });
    // The launch rail: hoops along a beam that climbs to the east.
    const rail = (t: number): Point => [92 + t * 232, 9 + 62 * t ** 2.2, 96 + t * 70];
    for (let i = 0; i < 24; i++) {
      const a = rail(i / 24), b = rail((i + 1) / 24);
      k.beam('steel', a, b, 3.4); k.beam('hull', [a[0], a[1] + 3, a[2]], [b[0], b[1] + 3, b[2]], 1.6);
      k.add(i % 4 ? 'steel' : 'trim', new THREE.TorusGeometry(6.4, i % 4 ? 0.9 : 1.6, 6, 18).rotateY(Math.PI / 2 - 0.3), new THREE.Matrix4().makeTranslation(a[0], a[1] + 3, a[2]));
      if (i % 2 === 0) for (const s of [-1, 1]) k.beam('steel', [a[0] - s * 1.4, a[1], a[2] + s * 1.4], [a[0] - s * a[1] * 0.12, -1, a[2] + s * (3 + a[1] * 0.28)], 1.6);
      if (i % 4 === 0) k.box('guide', 1.4, 1.4, 1.4, a[0], a[1] + 11, a[2]);
    }
    block(k, 'hull', 34, 18, 24, 76, -1, 91, 0.3); block(k, 'dark', 26, 10, 26, 76, 0, 91, 0.3);
    // Heaps of spoil, and machines among them.
    for (const [x, z, r] of [[-282, -60, 46], [-318, -122, 34], [-250, -28, 26], [226, -160, 30], [252, -216, 38]]) k.add('rock', new THREE.ConeGeometry(r, r * 0.62, 22, 3), new THREE.Matrix4().makeTranslation(x, r * 0.3 - 1, z));
    stacks(k, 120, -120, 4, 5, 2, 9);
    for (let i = 0; i < 3; i++) tank(k, 170 + i * 26, -20, 10, 18);
    pipes(k, [160, -36], [150, -190]);
    road(k, [0, -60], [0, -140], 12); road(k, [-60, 0], [-140, 20], 10); road(k, [60, 0], [170, 0], 10); road(k, [-110, -106], [0, -100], 10);
    for (const [x, z, a] of [[10, -88, 1.5], [-226, -70, 0.7], [104, -150, 0.2]]) car(k, x, z, a);
  },
};

/** Chryse: the oldest town on Mars. Domes grown together over the years, long greenhouses, and the lander that came first. */
const chryse: PortDesign = {
  palette: { hull: 0xe2c9a6, trim: 0xb2431f, accent: 0x3f8f7a, light: 0xffc98a, roof: 0xd9bf9d, rock: 0x8a4a2e, dark: 0x5f4a40 },
  beacon: [30, 84, -146],
  draw(k) {
    field(k, [[166, 10]]);
    const domes: [number, number, number, 'roof' | 'hull' | 'garden' | 'glass'][] = [
      [-70, -200, 44, 'garden'], [-140, -158, 28, 'roof'], [-16, -262, 30, 'roof'], [-142, -246, 34, 'hull'], [44, -226, 24, 'hull'],
      [-206, -196, 24, 'roof'], [-198, -122, 20, 'hull'], [-86, -290, 26, 'roof'], [92, -262, 28, 'roof'], [-246, -250, 22, 'hull'], [-90, -124, 16, 'glass'],
    ];
    for (const [x, z, r, part] of domes) habitat(k, x, z, r, part, 0.68);
    for (const [a, b] of [[0, 1], [0, 2], [0, 3], [1, 6], [1, 5], [2, 4], [3, 7], [2, 7], [4, 8], [5, 9], [3, 5], [0, 10], [3, 9]]) tunnel(k, [domes[a][0], domes[a][1]], [domes[b][0], domes[b][1]], 5);
    tunnel(k, [-90, -124], [-44, -60], 5);
    // Greenhouses in a row, joined at the end.
    for (let i = 0; i < 5; i++) tunnel(k, [150 + i * 30, -210], [150 + i * 30, -96], 11, 'garden');
    tunnel(k, [92, -262], [150, -216], 5); block(k, 'hull', 146, 13, 12, 210, -1, -214); block(k, 'trim', 148, 1.4, 14, 210, 12, -214);
    k.windows(16, 8.4, 4, 2.6, 210, 7, -207.6, 5);
    // A tower of brick made from the soil, wider at the foot.
    k.tube('hull', 8, 17, 56, 30, 26, -146, 12);
    for (const y of [12, 26, 40]) k.tube('trim', 16.4 - y * 0.165, 16.8 - y * 0.165, 1.8, 30, y, -146, 12);
    for (let i = 0; i < 4; i++) k.box('light', 2.6, 3.4, 1, 30 + (i % 2) * 3 - 1.5, 9 + i * 10, -146 + 15.2 - i * 1.7);
    cab(k, 30, 56, -146, 13, 12);
    mast(k, 30, 63, -146, 20);
    // Water towers.
    for (const [x, z] of [[-240, -70], [-272, -92]]) { k.lattice('steel', 15, 11, 30, 4, 1.1, x, -1, z); k.tube('accent', 11, 11, 15, x, 36, z, 18); k.add('roof', new THREE.ConeGeometry(12, 6, 18), new THREE.Matrix4().makeTranslation(x, 46.5, z)); k.tube('dark', 11, 4, 5, x, 26.6, z, 18); }
    k.vent('steam', 210, 14, -214, [1.8, 2.6, 0.6], 4, 11); k.vent('steam', 150, 12, -98, [1.8, 2.4, 0.6], 3, 9);
    // The Viking lander, on a plinth of its own with a ring of lights.
    k.at(-104, 0, 18, 0.3, () => {
      k.tube('rock', 17, 19, 3, 0, 0.4, 0, 24); k.ring('trim', 17, 0.6, 0, 2, 0, 32); k.round(8, () => block(k, 'light', 0.8, 1.2, 0.8, 15, 1.8, 0));
      k.tube('white', 3.2, 3.2, 1.6, 0, 5.4, 0, 6);
      k.round(3, () => { k.beam('steel', [2.6, 5, 0], [5.4, 2, 0], 0.4); k.tube('steel', 0.9, 0.9, 0.3, 5.4, 2.1, 0, 10); });
      k.tube('dark', 0.5, 0.6, 2, -1, 7, 1, 8); k.tube('dark', 0.5, 0.6, 2, 1.2, 7, 1, 8);
      k.at(0.6, 7.6, -1.4, 0, () => k.dish(1.6), 0.9); k.beam('steel', [2, 5.6, 1], [6.4, 4.4, 3], 0.25);
    });
    for (let i = 0; i < 4; i++) tank(k, -230 + i * 30, 60 + (i % 2) * 20, 11, 18);
    pipes(k, [-230, 44], [-130, 44]); stacks(k, 96, 70, 3, 9, 3, 2);
    hangar(k, -236, 160, 22, 60, 0.6); hangar(k, -186, 190, 22, 60, 0.6);
    // Walls against the dust.
    for (let i = 0; i < 11; i++) { const a = -2.75 + i * 0.12; block(k, 'rock', 40, 5, 7, Math.cos(a) * 318, -2, Math.sin(a) * 318, -a - Math.PI / 2); }
    road(k, [0, -60], [30, -132], 12); road(k, [60, 0], [128, 10], 10); road(k, [-60, 10], [-90, 18], 8); road(k, [-150, 40], [-60, 20], 9);
    for (const [x, z, a] of [[14, -104, 1.8], [-76, 44, 0.2], [108, 32, 0.9]]) car(k, x, z, a);
  },
};

/** Caloris: a mine in the glare of Mercury. Everything works in the shade of one great awning, beside a field of mirrors. */
const caloris: PortDesign = {
  palette: { hull: 0xf0ead8, trim: 0xc99a2e, accent: 0x9c3f2a, light: 0xfff0d0, rock: 0x6d635a, dark: 0x50504e },
  beacon: [-32, 88, -196],
  draw(k) {
    field(k, [[-172, 34]]);
    // The awning: white cloth in panels on tall masts, tipped towards the Sun.
    k.at(-62, 0, -196, 0, () => {
      const height = (z: number): number => 56 - z * 0.16;
      for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) k.at((i - 2.5) * 38, height((j - 1.5) * 36), (j - 1.5) * 36, 0, () => { k.box((i + j) % 5 === 2 ? 'trim' : 'white', 36.6, 0.8, 34.6); k.box('steel', 37.6, 0.7, 1, 0, -0.8, 17); k.box('steel', 1, 0.7, 35, 18.4, -0.8, 0); }, 0.158);
      for (let i = 0; i < 4; i++) for (const z of [-66, 0, 66]) { const x = (i - 1.5) * 72; k.beam('steel', [x, -1, z], [x, height(z) + 9, z], 2.6, 8); for (const [dx, dz] of [[24, 0], [-24, 0], [0, 24], [0, -24]]) k.beam('steel', [x, height(z) + 9, z], [x + dx, height(z + dz), z + dz], 0.5); }
      // The buildings under it.
      block(k, 'hull', 130, 18, 30, -20, -1, 26); block(k, 'trim', 132, 1.6, 32, -20, 17, 26);
      for (const y of [5, 12]) k.windows(18, 7, 4.4, 2.4, -20, y, 41.3, y);
      block(k, 'dark', 60, 26, 44, -62, -1, -32); block(k, 'hull', 50, 30, 40, 24, -1, -34);
      for (let i = 0; i < 4; i++) k.tube('roof', 9, 9, 24, 66 + (i % 2) * 22, 11, -40 + Math.floor(i / 2) * 24, 18);
      block(k, 'hot', 20, 7, 0.8, -62, 3, -9.6);
      for (const s of [-1, 1]) for (let i = 0; i < 8; i++) block(k, 'white', 1, 22, 20, s * 118, 2, -52 + i * 15);
    });
    cab(k, -32, 62, -196, 14, 8); k.tube('steel', 6, 8, 66, -32, 30, -196, 12); mast(k, -32, 70, -196, 18);
    // Mirrors in arcs, all turned to one bright point on a tower.
    const cx = 168, cz = -150;
    k.lattice('steel', 16, 8, 78, 7, 1.4, cx, -1, cz);
    k.tube('dark', 8, 8, 13, cx, 83, cz, 16); k.tube('hot', 8.3, 8.3, 7, cx, 83, cz, 16); k.tube('white', 9, 8, 4, cx, 91.5, cz, 16);
    for (let ring = 0; ring < 5; ring++) for (let i = 0; i < 9 + ring * 3; i++) {
      const r = 42 + ring * 19, a = (i / (9 + ring * 3)) * TURN + ring * 0.2, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      if (x < 74 || (Math.hypot(x, z) < 82)) continue;
      k.beam('steel', [x, -1, z], [x, 6, z], 0.9);
      k.at(x, 7, z, Math.atan2(cx - x, cz - z), () => { k.box('white', 11, 0.6, 8, 0, -0.5); k.box('panel', 10.4, 0.7, 7.4); }, 0.72);
    }
    // The digger: a wheel of buckets on a long arm.
    k.at(-248, 0, -62, -0.5, () => {
      for (const s of [-1, 1]) { block(k, 'dark', 9, 7, 40, s * 14, -1, 0); block(k, 'steel', 10, 3, 34, s * 14, 1, 0); }
      block(k, 'trim', 30, 14, 26, 0, 6, 0); block(k, 'hull', 14, 12, 12, 8, 20, 6); k.windows(2, 5, 3.6, 4, 8, 27, 12.2, 1);
      for (const s of [-1, 1]) { k.beam('trim', [s * 4, 18, -8], [s * 4, 22, -78], 2.6); k.beam('steel', [s * 4, 46, 4], [s * 4, 24, -70], 0.8); k.beam('trim', [s * 4, 18, 0], [s * 4, 46, 4], 2.2); k.beam('steel', [s * 4, 46, 4], [s * 4, 20, 40], 0.8); }
      block(k, 'dark', 16, 10, 12, 0, 14, 38);
      k.add('steel', new THREE.TorusGeometry(15, 1.6, 6, 26).rotateY(Math.PI / 2), new THREE.Matrix4().makeTranslation(0, 21, -84));
      for (let i = 0; i < 12; i++) { const a = (i / 12) * TURN; k.beam('steel', [0, 21, -84], [0, 21 + Math.cos(a) * 15, -84 + Math.sin(a) * 15], 0.8); k.box('accent', 7, 4.6, 4.6, 0, 21 + Math.cos(a) * 17, -84 + Math.sin(a) * 17); }
      k.beam('dark', [0, 16, 10], [40, 10, 70], 3.6);
    });
    for (const [x, z, r] of [[-196, 118, 40], [-262, 96, 30], [-314, -20, 34], [-300, -150, 28]]) k.add('rock', new THREE.ConeGeometry(r, r * 0.6, 20, 3), new THREE.Matrix4().makeTranslation(x, r * 0.28 - 1, z));
    stacks(k, 104, 64, 4, 7, 2, 5);
    for (let i = 0; i < 3; i++) sphere(k, -110 + i * 26, 130, 9);
    road(k, [0, -60], [0, -152], 12); road(k, [-60, 0], [-136, 34], 10); road(k, [60, 20], [120, 70], 10);
    for (const [x, z, a] of [[8, -104, 1.5], [-100, 6, 0.4], [-206, -20, 0.6]]) car(k, x, z, a);
  },
};

/** Conamara: a drilling station on ice. A tall derrick, quarters on stilts to keep the ice cold, and tanks of clean water. */
const conamara: PortDesign = {
  palette: { hull: 0xe9eef0, trim: 0xd24a2a, accent: 0x2f7fa8, light: 0xd6f0ff, dark: 0x4c5b64 },
  beacon: [72, 158, -206],
  draw(k) {
    field(k, [[-174, -8]]);
    // The derrick, over a heated shaft.
    k.at(72, 0, -206, 0.25, () => {
      block(k, 'dark', 58, 10, 50, 0, 6, 0); block(k, 'trim', 60, 1.6, 52, 0, 15, 0);
      for (const x of [-24, 24]) for (const z of [-20, 20]) k.tube('steel', 3, 3.6, 12, x, 1, z, 10);
      k.lattice('trim', 26, 7, 118, 11, 1.8, 0, 16, 0);
      k.box('steel', 12, 5, 12, 0, 136); k.beam('steel', [0, 138, 0], [0, 156, 0], 0.9);
      k.box('accent', 7, 9, 7, 0, 76); k.beam('dark', [0, 134, 0], [0, 8, 0], 1.1);
      k.vent('jet', 0, 8, 26, [2, 13, 5], 4, 7); k.vent('jet', 24, 22, -22, [5, 11, -2], 3, 6);
      block(k, 'hull', 16, 11, 14, -20, 16, 14); k.windows(3, 4.4, 3, 3, -20, 23, 21.2, 2);
      for (let i = 0; i < 9; i++) k.beam('steel', [18, 17, -14 + i * 2.2], [10, 62, -14 + i * 2.2], 1);
      for (const y of [48, 90]) k.box('steel', 26 - y * 0.12, 1.2, 26 - y * 0.12, 0, y);
      k.ring('ice', 32, 6, 0, -1, 0, 26, 7);
    });
    // Quarters: rounded cabins on stilts, joined by bridges.
    const cabin = (x: number, z: number, l: number, turn: number): void => k.at(x, 0, z, turn, () => {
      k.add('hull', new THREE.CapsuleGeometry(10, l, 6, 18).rotateZ(Math.PI / 2), new THREE.Matrix4().makeTranslation(0, 19, 0));
      for (let i = 0; i <= 4; i++) { const at = (i / 4 - 0.5) * l; k.add(i % 2 ? 'accent' : 'trim', new THREE.CylinderGeometry(10.4, 10.4, 2.4, 18).rotateZ(Math.PI / 2), new THREE.Matrix4().makeTranslation(at, 19, 0)); for (const s of [-1, 1]) { k.beam('steel', [at, 12, s * 5], [at, -1, s * 9], 1.3); block(k, 'dark', 4, 1.4, 4, at, -0.6, s * 9); } }
      k.windows(Math.floor(l / 6), 6, 3.4, 3, 0, 21, 10, x); k.windows(Math.floor(l / 6), 6, 3.4, 3, 0, 21, -10, z);
      block(k, 'steel', 6, 3, 5, l * 0.2, 28, 0); k.beam('steel', [-l * 0.3, 28, 0], [-l * 0.3, 42, 0], 0.6);
    });
    cabin(-54, -150, 74, 0); cabin(-54, -186, 74, 0); cabin(-128, -166, 52, Math.PI / 2); cabin(-66, -224, 54, 0.12);
    for (const [a, b] of [[[-54, 19, -150], [-54, 19, -224]], [[-128, 19, -168], [-90, 19, -168]]] as [Point, Point][]) k.beam('dark', a, b, 6, 8);
    k.beam('hull', [-20, 14, -142], [-20, 1, -80], 5, 8);
    // The tower stands on three legs.
    for (let i = 0; i < 3; i++) { const a = (i / 3) * TURN + 0.5; k.beam('steel', [8 + Math.cos(a) * 15, -1, -156 + Math.sin(a) * 15], [8 + Math.cos(a) * 4, 54, -156 + Math.sin(a) * 4], 2.4, 6); }
    k.tube('hull', 4, 4, 56, 8, 27, -156, 10); cab(k, 8, 57, -156, 13, 10); k.at(8, 66, -156, 0.7, () => k.dish(7, 0, 0, 0), 0.7);
    // Water, some of it frozen on the pipes, and blocks of ice waiting to be shipped.
    for (let i = 0; i < 6; i++) k.at(150 + (i % 3) * 34, 0, -120 + Math.floor(i / 3) * 74, 0, () => {
      k.add(i % 2 ? 'ice' : 'white', new THREE.CapsuleGeometry(13, 36, 6, 18).rotateX(Math.PI / 2), new THREE.Matrix4().makeTranslation(0, 17, 0));
      for (const z of [-14, 14]) { k.add('accent', new THREE.CylinderGeometry(13.5, 13.5, 2, 18).rotateX(Math.PI / 2), new THREE.Matrix4().makeTranslation(0, 17, z)); block(k, 'steel', 22, 9, 3, 0, -1, z); }
    });
    pipes(k, [92, -180], [150, -84], 4, 'hull'); pipes(k, [150, -84], [240, -84], 4, 'hull');
    for (let i = 0; i < 34; i++) { const c = i % 9, r = Math.floor(i / 9); if (chance(i) > 0.2) for (let h = 0; h < 1 + Math.floor(chance(i + 7) * 2.6); h++) k.box('ice', 9, 6, 6, 108 + c * 11, 3 + h * 6.2, 62 + r * 9, (chance(i + h) - 0.5) * 0.12); }
    k.at(150, 0, 48, 0, () => { for (const x of [-52, 62]) { k.beam('trim', [x, 0, -8], [x, 30, 12], 2); k.beam('trim', [x, 0, 58], [x, 30, 38], 2); k.beam('trim', [x, 30, 12], [x, 30, 38], 2); } k.beam('trim', [-52, 31, 25], [62, 31, 25], 4); k.box('dark', 10, 6, 10, 8, 27, 25); });
    // Ice pushed up in ridges.
    for (let i = 0; i < 46; i++) { const a = chance(i) * 2.4 - 2.8, r = 300 + chance(i + 60) * 60, s = 9 + chance(i + 20) * 20; k.add('ice', new THREE.IcosahedronGeometry(s * 0.7, 0).scale(1, 0.75, 1.9).rotateX(chance(i + 3) - 0.5).rotateY(-a), new THREE.Matrix4().makeTranslation(Math.cos(a) * r, s * 0.1, Math.sin(a) * r)); }
    road(k, [0, -60], [8, -142], 11); road(k, [-60, 0], [-136, -8], 10); road(k, [60, 10], [120, 50], 10);
    for (const [x, z, a] of [[14, -100, 1.5], [84, 24, 0.5], [-104, 8, 0.1]]) car(k, x, z, a);
  },
};

/** Asgard: where crews rest. Terraces of rooms in half rings, like the crater it is named after, round a garden under glass. */
const asgard: PortDesign = {
  palette: { hull: 0xdcd6c8, trim: 0x4f7f5a, accent: 0xb98b4a, light: 0xffcf94, dark: 0x4a4f4c, rock: 0x5f574e },
  beacon: [0, 142, -262],
  draw(k) {
    field(k, [[-196, 20], [196, 20]]);
    k.at(0, 0, -262, 0, () => {
      habitat(k, 0, 0, 40, 'garden', 0.9);
      // The needle, rising out of the garden.
      k.tube('white', 2.4, 5, 104, 0, 72, 0, 14); k.tube('hull', 15, 6, 6, 0, 112, 0, 20); k.tube('light', 14.6, 14.6, 3, 0, 116.4, 0, 20); k.tube('trim', 6, 15.4, 4, 0, 120, 0, 20); k.beam('steel', [0, 122, 0], [0, 141, 0], 0.9);
      // Three terraces, each lower than the one outside it, open to the south.
      for (const [n, r, h] of [[0, 72, 14], [1, 106, 22], [2, 142, 31]]) {
        const count = 15 + n * 6, span = 4.5, w = ((span * r) / count) * 1.05;
        for (let i = 0; i < count; i++) k.at(0, 0, 0, Math.PI + ((i + 0.5) / count - 0.5) * span, () => {
          block(k, 'hull', w, h, 17, 0, -1, r);
          block(k, 'trim', w, 1.4, 19, 0, h - 1, r);
          if (i % 3 === 1) block(k, 'garden', w * 0.8, 3, 11, 0, h + 0.4, r); else if (i % 5 === 0) block(k, 'steel', w * 0.5, 3.4, 7, 0, h + 0.4, r);
          for (let f = 0; f < Math.floor(h / 7); f++) for (const s of [-1, 1]) {
            block(k, 'accent', w * 0.98, 0.7, 1.8, 0, 6.2 + f * 7, r + s * 9);
            for (const x of [-0.28, 0.28]) if (chance(i * 7 + f * 3 + n + s + x) > 0.25) block(k, 'light', w * 0.36, 3.2, 0.5, x * w, 1.6 + f * 7, r + s * 8.6);
          }
        });
        k.round(1, () => { for (const s of [-1, 1]) { const a = s * (span / 2); k.at(0, 0, 0, Math.PI + a, () => { k.tube('hull', 10, 11, h + 5, 0, (h + 5) / 2 - 1, r, 14); k.dome('glass', 10, 0, h + 4, r, 0.7, 14); }); } });
      }
      // Covered walks out from the garden.
      for (const a of [0, 1.2, -1.2, 2.3, -2.3]) k.at(0, 0, 0, Math.PI + a, () => tunnel(k, [0, 40], [0, 134], 4.4));
      tunnel(k, [0, 40], [0, 184], 5);
    });
    // Sports ground and pools, south of the terraces.
    for (const s of [-1, 1]) { k.tube('field', 26, 26, 1.4, s * 118, 0, -112, 30); k.ring('white', 26, 0.8, s * 118, 0.8, -112, 32, 5); k.dome('glass', 27, s * 118, 0.4, -112, 0.5, 26); for (let i = 0; i < 4; i++) k.add('steel', new THREE.TorusGeometry(27.3, 0.6, 5, 20, Math.PI).scale(1, 0.5, 1).rotateY((i * Math.PI) / 4), new THREE.Matrix4().makeTranslation(s * 118, 0.4, -112)); }
    // The working side is small and kept out of the way.
    hangar(k, 236, 130, 20, 56, -0.5); for (let i = 0; i < 3; i++) tank(k, -250 + i * 26, 130, 9, 15); stacks(k, 150, 110, 2, 6, 2, 1);
    for (const [x, z, r] of [[-300, -140, 36], [-330, -60, 24], [310, -170, 34], [330, -90, 26]]) k.add('rock', new THREE.IcosahedronGeometry(r, 3).scale(1.3, 0.5, 1), new THREE.Matrix4().makeTranslation(x, 0, z));
    road(k, [0, -60], [0, -84], 12); road(k, [-60, 0], [-158, 20], 10); road(k, [60, 0], [158, 20], 10);
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) { const x = s * (78 + i * 14), z = 1 + i * 3.4 - 8; k.beam('steel', [x, 0, z], [x, 5, z], 0.5); k.ball('light', 0.9, x, 5.4, z, 1, 8); }
    for (const [x, z, a] of [[-110, 18, 0.2], [112, 4, 2.9]]) car(k, x, z, a);
  },
};

/** Kraken: a harbour on a lake of methane. Piers, a moored tanker, a banded light, round tanks and a flare that never goes out. */
const kraken: PortDesign = {
  palette: { hull: 0xe4d6bd, trim: 0xb8451e, accent: 0x37606e, light: 0xffc98a, dark: 0x45484a },
  beacon: [-92, 98, -118],
  draw(k) {
    field(k, [[178, 26]]);
    // The lake, inside a quay wall.
    const west = -346, east = -104, north = -250, south = 262;
    k.box('liquid', east - west, 2, south - north, (west + east) / 2, -0.2, (north + south) / 2);
    for (const x of [west, east]) k.box('dark', 7, 9, south - north + 7, x, -1.4, (north + south) / 2);
    for (const z of [north, south]) k.box('dark', east - west, 9, 7, (west + east) / 2, -1.4, z);
    for (let i = 0; i < 26; i++) { const z = north + 12 + i * 19.4; k.box(i % 2 ? 'trim' : 'white', 1.2, 2.4, 9, east + 3.4, 1.6, z); block(k, 'steel', 1.6, 2.4, 1.6, east - 1, 3, z); }
    // Piers on piles, with loading arms and lamps.
    for (const z of [-62, 104]) {
      k.box('dark', 152, 2.6, 15, east - 74, 4.6, z);
      for (let i = 0; i < 9; i++) for (const s of [-1, 1]) k.tube('steel', 1.2, 1.2, 8, east - 8 - i * 17, 0.4, z + s * 6, 8);
      for (let i = 0; i < 6; i++) { const x = east - 14 - i * 26; k.beam('steel', [x, 5, z + 6], [x, 13, z + 6], 0.6); k.ball('light', 1, x, 13.4, z + 6, 1, 8); }
      for (const s of [-1, 0, 1]) k.beam('hull', [east, 7.4, z - 4 + s * 2], [east - 140, 7.4, z - 4 + s * 2], 1.2, 6);
      for (const x of [east - 62, east - 104]) { k.lattice('trim', 6, 5, 20, 3, 0.9, x, 5, z); k.beam('steel', [x, 24, z], [x, 32, z - 14], 1.8); k.beam('steel', [x, 32, z - 14], [x, 17, z - 24], 1.4); k.box('dark', 5, 5, 5, x, 26, z + 2); }
    }
    // The tanker, moored at the first pier.
    k.at(east - 86, 0, -98, Math.PI / 2, () => {
      const hull = new THREE.CylinderGeometry(1, 0.72, 1, 24, 1).scale(16, 15, 66);
      k.add('accent', hull, new THREE.Matrix4().makeTranslation(0, 4.6, 0));
      k.add('trim', new THREE.CylinderGeometry(1, 1, 1, 24, 1).scale(16.3, 1.6, 66.4), new THREE.Matrix4().makeTranslation(0, 11.4, 0));
      for (const z of [-32, -4, 24]) { k.ball('hull', 12, 0, 16, z, 1, 20); k.ring('steel', 12.2, 0.7, 0, 16, z, 22); }
      block(k, 'hull', 20, 17, 13, 0, 11, 46); k.windows(4, 4.4, 3, 2.4, 0, 23, 52.7, 6); block(k, 'light', 18, 2.4, 0.6, 0, 23, 39.3); k.tube('trim', 3, 3.4, 10, 0, 32, 49, 12); k.beam('steel', [0, 28, 42], [0, 44, 42], 0.7);
      k.box('guide', 1.4, 1.4, 1.4, 15, 14, -20); k.box('hot', 1.4, 1.4, 1.4, -15, 14, -20);
    });
    // The harbour light, which is the control tower too.
    k.tube('white', 6.4, 11, 72, -92, 34, -118, 20);
    for (let i = 0; i < 3; i++) k.tube('trim', 9.7 - i * 1.32, 10.4 - i * 1.32, 11, -92, 12 + i * 22, -118, 20);
    cab(k, -92, 72, -118, 13, 14); k.dome('trim', 9, -92, 80.6, -118, 0.6, 18); k.beam('steel', [-92, 85, -118], [-92, 97, -118], 0.7);
    // Offices of the port, in rounded sheds against the wind.
    for (let i = 0; i < 4; i++) k.at(-28 + i * 36, 0, -152 - (i % 2) * 8, 0, () => { k.add(i % 2 ? 'accent' : 'hull', new THREE.CylinderGeometry(17, 17, 58, 18, 1, false, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2)); for (let j = 0; j < 5; j++) k.hoop('steel', 17.3, 0.7, 0, 0, (j - 2) * 14); k.hoop('trim', 16.6, 1.4, 0, 0, 29); block(k, 'dark', 7, 6, 1, 0, 0, 29.2); for (const y of [4, 9.4]) k.windows(y > 5 ? 3 : 4, 7, 3.6, 2.6, 0, y + 2, 29.2, i + y); });
    // The refinery: round tanks, columns and pipes, with the flare beyond.
    for (let i = 0; i < 5; i++) sphere(k, 142 + (i % 3) * 58, -118 - Math.floor(i / 3) * 62, 22);
    for (const [x, z, h, r] of [[116, -232, 62, 6], [134, -240, 48, 5], [152, -230, 74, 7], [170, -242, 40, 8]]) { k.tube('hull', r, r, h, x, h / 2, z, 14); k.dome('steel', r, x, h, z, 0.8, 14); for (let y = 12; y < h; y += 14) { k.ring('steel', r + 2, 0.5, x, y, z, 16, 5); k.tube('trim', r + 0.3, r + 0.3, 1, x, y + 4, z, 14); } k.beam('steel', [x + r + 1, 0, z], [x + r + 1, h + 3, z], 0.9); }
    k.beam('steel', [116, 50, -232], [152, 58, -230], 1.4, 6); k.beam('steel', [134, 40, -240], [170, 34, -242], 1.4, 6);
    k.lattice('steel', 10, 4, 96, 9, 0.9, 262, -1, -262); k.tube('dark', 1.6, 1.6, 104, 262, 51, -262, 8);
    k.tube('hot', 2.4, 1.8, 3, 262, 104.5, -262, 10); k.vent('fire', 262, 106, -262, [4.5, 13, 0], 6.5, 1.9);
    k.vent('steam', 152, 78, -230, [3, 2.6, 0], 4.5, 12);
    pipes(k, [-98, 30], [-66, 74], 4, 'hull'); pipes(k, [-66, 74], [120, 74], 4, 'hull'); pipes(k, [120, 74], [120, -96], 4, 'hull'); pipes(k, [140, -220], [140, -140], 3);
    stacks(k, 96, 104, 5, 6, 2, 3); hangar(k, 250, 120, 21, 60, -0.3);
    road(k, [0, -60], [0, -122], 12); road(k, [60, 6], [140, 26], 10); road(k, [-60, -10], [-98, -40], 10);
    for (const [x, z, a] of [[14, -96, 1.5], [-88, 30, 1.6], [104, 40, 0.6]]) car(k, x, z, a);
  },
};

/** Occator Works, on Ceres: an asteroid held in a ring of cutting arms, salt pans, and a long rail that throws ingots into orbit. */
const occator: PortDesign = {
  palette: { hull: 0xd9d4c8, trim: 0xe07a24, accent: 0x3f6f74, light: 0xffc884, rock: 0x57504a, dark: 0x43444a },
  beacon: [-190, 128, -170],
  draw(k) {
    field(k, [[160, 60]]);
    // The catch: a boulder the size of a house block, half eaten, over a pit of rubble.
    k.at(-190, 0, -170, 0.3, () => {
      const rock = new THREE.IcosahedronGeometry(46, 3), p = rock.attributes.position, v = new THREE.Vector3();
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i);
        v.multiplyScalar(1 + 0.16 * Math.sin(v.x * 0.07 + 1) * Math.sin(v.y * 0.09 + 2) + 0.06 * Math.sin(v.z * 0.21 + v.x * 0.13));
        // Terraces, where the saws have been.
        if (v.x > 6) v.x = 6 + Math.floor((v.x - 6) / 11) * 4;
        p.setXYZ(i, v.x, v.y * 0.86, v.z);
      }
      k.add('rock', rock, new THREE.Matrix4().makeTranslation(0, 62, 0));
      k.ring('steel', 66, 3.4, 0, 24, 0, 30, 6); k.ring('trim', 66, 1.5, 0, 29, 0, 30, 5);
      k.round(6, (i) => {
        block(k, 'dark', 16, 10, 18, 70, -1, 0); k.beam('trim', [70, 6, 0], [72, 74, 0], 5, 6); k.beam('steel', [72, 74, 0], [44, 66, 0], 3.4, 6);
        k.box('hull', 9, 9, 9, 71, 74, 0); if (i % 2) k.tube('hot', 1.5, 2.6, 5, 41, 65, 0, 8);
        k.beam('steel', [66, 24, 0], [30, 36, 0], 2.6, 6);
      });
      for (let i = 0; i < 12; i++) { const a = i * 2.4, r = 14 + chance(i) * 26; k.add('rock', new THREE.IcosahedronGeometry(4 + chance(i + 5) * 6, 0), new THREE.Matrix4().makeTranslation(Math.cos(a) * r, 1, Math.sin(a) * r)); }
      k.lattice('steel', 12, 6, 118, 9, 1.1, -92, -1, 0); k.beam('trim', [-92, 117, 0], [-10, 117, 0], 3); k.beam('steel', [-10, 117, 0], [-10, 104, 0], 0.8);
    });
    // Rubble goes up a covered belt to the smelter.
    k.beam('hull', [-124, 6, -150], [-34, 40, -190], 8, 6); for (const [x, z, h] of [[-100, -161, 14], [-70, -174, 25]]) k.beam('steel', [x, -1, z], [x, h, z], 1.8);
    block(k, 'dark', 74, 44, 46, 4, -1, -196); block(k, 'accent', 76, 3, 48, 4, 30, -196); block(k, 'hull', 40, 14, 30, 4, 43, -196);
    for (let i = 0; i < 3; i++) { k.tube('hull', 5, 7, 54, 54 + i * 17, 26, -206, 16); k.tube('trim', 5.6, 5.8, 4, 54 + i * 17, 44, -206, 16); k.vent('steam', 54 + i * 17, 55, -206, [1.6, 3.4, 0], 5, 9); }
    for (let i = 0; i < 5; i++) block(k, 'hot', 8, 5, 0.8, -22 + i * 13, 3, -172.7);
    for (const y of [12, 20]) k.windows(9, 7, 4, 2.4, 4, y, -172.7, y);
    // Salt pans, raked white, with their pumps.
    for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) {
      const x = 170 + i * 66, z = -170 + j * 44;
      block(k, 'hull', 60, 1.6, 38, x, -0.4, z); k.box('ice', 56, 0.6, 34, x, 1.1, z);
      for (let n = 0; n < 3; n++) k.add('white', new THREE.ConeGeometry(4 + chance(i * 7 + j * 3 + n) * 3, 5, 9), new THREE.Matrix4().makeTranslation(x - 16 + n * 16, 3.4, z + (chance(n + i + j) - 0.5) * 18));
    }
    // The rail, on trestles that climb away to the south-west.
    for (const s of [-1, 1]) k.beam('steel', [-110 + s * 4, 5, 70], [-400 + s * 4, 78, 330], 2.2);
    for (let i = 0; i <= 10; i++) { const t = i / 10, x = -110 - 290 * t, z = 70 + 260 * t, h = 5 + 73 * t; k.ring('trim', 9, 0.9, x, h, z, 14, 5); k.beam('steel', [x - 6, -1, z - 6], [x, h, z], 1.5); k.beam('steel', [x + 6, -1, z + 6], [x, h, z], 1.5); }
    block(k, 'accent', 30, 16, 24, -104, -1, 62); k.windows(3, 8, 4, 2.6, -104, 9, 74.3, 3);
    // Quarters, dug in and heaped over against the cold.
    for (const [x, z, r] of [[96, 176, 24], [150, 204, 18], [56, 214, 16]]) { habitat(k, x, z, r, 'hull', 0.55); k.add('rock', new THREE.TorusGeometry(r + 5, 5, 6, 22).rotateX(Math.PI / 2), new THREE.Matrix4().makeTranslation(x, 0, z)); }
    tunnel(k, [96, 176], [150, 204], 5); tunnel(k, [96, 176], [56, 214], 5);
    k.tube('hull', 7, 10, 40, -92, 19, -84, 14); cab(k, -92, 42, -84, 11, 10); mast(k, -92, 50, -84, 16);
    for (let i = 0; i < 4; i++) sphere(k, 118 + i * 24, 128, 8);
    stacks(k, -230, -40, 5, 6, 3, 9); hangar(k, -150, 10, 16, 44, 1.2);
    road(k, [0, -60], [4, -172], 12); road(k, [60, 20], [122, 50], 10); road(k, [-60, 10], [-134, 14], 10); road(k, [40, 60], [90, 152], 9);
    for (const [x, z, a] of [[12, -112, 1.5], [-90, 26, 0.1], [84, 120, 1]]) car(k, x, z, a);
  },
};

export const PORT_DESIGNS: Record<string, PortDesign> = { woomera, littrow, chryse, caloris, occator, conamara, asgard, kraken };
