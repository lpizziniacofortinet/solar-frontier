import * as THREE from 'three';
import { Kit, type Palette, TURN, chance } from './Kit';

/**
 * How one orbital station is built, in metres. The port faces +Y, which is also the spin axis.
 * Ships berth 210 m up that axis and arrive along it, so nothing but the berth arms may stand
 * there. The docking computer passes everything within 700 m of the centre at a safe distance.
 */
export interface StationDesign {
  palette: Palette;
  /** Seconds for one turn of the living quarters. */
  turn: number;
  /** `counter` turns the other way. */
  draw(still: Kit, spin: Kit, counter: Kit): void;
}

/** The collar and the berth arms, which are the same everywhere so that every ship fits. */
function berth(k: Kit): void {
  k.tube('hull', 58, 38, 40, 0, 90, 0, 8);
  k.tube('trim', 59.5, 58.5, 5, 0, 107, 0, 8);
  k.tube('dark', 46, 46, 4, 0, 111, 0, 8);
  k.round(8, () => k.box('guide', 7, 2, 7, 50, 112, 0), 0.39);
  k.round(2, () => {
    k.box('hull', 8, 88, 14, 34, 152, 0);
    for (const z of [-8, 8]) { k.box('steel', 2, 88, 2, 31, 152, z); k.box('trim', 1, 80, 1.6, 29.8, 152, z * 0.72); }
    for (let i = 0; i < 9; i++) k.box(i % 2 ? 'steel' : 'dark', 2.4, 2.2, 18, 30, 114 + i * 9.5, 0);
    k.box('dark', 16, 10, 10, 25, 192, 0);
    k.box('trim', 3, 11, 11, 18, 192, 0);
    for (let i = 0; i < 6; i++) k.box('guide', 2, 5, 2, 29, 118 + i * 14, 0);
    // A lift shaft up the back of each arm: braced on three sides, with gratings where it stops.
    for (const z of [-5, 5]) k.beam('steel', [47, 110, z], [47, 196, z], 0.9);
    k.sheet('web', 86, 9, 11, 47, 153, 0, 0, 0, Math.PI / 2);
    for (let i = 0; i < 5; i++) k.sheet('grate', 9, 13, 3, 42.5, 122 + i * 17, 0);
  });
}

/** Rows of windows round an upright drum. */
function portholes(k: Kit, r: number, y: number, count: number, seed: number): void {
  k.round(count, (i) => { if (chance(i + seed * 17 + y) > 0.3) k.box('light', 1.4, 2.2, Math.min(6, (r * 4) / count), r, y, 0); });
}

/** A shaft from the hub to the rim, with an open truss on each side. */
function spoke(k: Kit, from: number, to: number, r: number, y = 0): void {
  const l = to - from, bays = Math.round(l / 19);
  k.add('hull', new THREE.CylinderGeometry(r * 0.8, r, l, 12), new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition((from + to) / 2, y, 0));
  for (let i = 0; i < l / 36; i++) k.add(i % 2 ? 'steel' : 'dark', new THREE.CylinderGeometry(r * 1.15, r * 1.15, 3, 12), new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(from + 12 + i * 34, y, 0));
  for (const s of [-1, 1]) {
    const h = y + s * r * 1.6;
    for (const z of [-7, 7]) k.beam('steel', [from, h, z], [to, h, z], 1.1);
    for (let i = 0; i < bays; i++) {
      const x = from + (i / bays) * l, next = from + ((i + 1) / bays) * l;
      k.beam('steel', [x, h, i % 2 ? 7 : -7], [next, h, i % 2 ? -7 : 7], 0.9);
    }
  }
  // Walkways in the trusses.
  for (const s of [-1, 1]) k.sheet('grate', l, 7, 3.5, (from + to) / 2, y + s * r * 1.6 - 0.8, 0);
  for (let i = 0; i < l / 20; i++) if (chance(i + r) > 0.3) k.box('light', 3, 1.2, 0.8, from + 14 + i * 20, y + 3, r * 0.94);
}

/** A wheel of modules, each a block with decks of windows on its outer wall. */
function wheel(k: Kit, radius: number, sides: number, w: number, h: number, y: number, gardens: boolean): void {
  const length = 2 * radius * Math.tan(Math.PI / sides);
  k.round(sides, (i) => k.at(radius, y, 0, 0, () => {
    const deep = i % 4 === 0, green = gardens && i % 2 === 1;
    const mw = deep ? w * 1.35 : w, mh = deep ? h * 1.4 : h, l = length * 0.93, wall = mw / 2;
    k.box('hull', mw, mh, l);
    k.box('dark', w * 0.7, h * 0.7, length * 1.08);
    for (const s of [-1, 1]) {
      k.box(deep ? 'trim' : 'hull', mw + 4, mh + 4, 5, 0, 0, s * (l / 2 - 3));
      k.box('steel', mw + 2.4, mh + 2.4, 1.6, 0, 0, s * (l / 2 - 11));
      k.box('steel', 2.4, 2.4, l - 14, wall, s * (mh / 2 - 5));
      if (!green) k.box('dark', mw * 0.62, 3, l * 0.7, 0, s * (mh / 2 + 0.6));
      for (const x of [-10, 8]) k.beam('steel', [x, s * h * 0.4, -length * 0.55], [x, s * h * 0.4, length * 0.55], 2.2, 6);
    }
    if (green) {
      // A garden under glass, on the side that faces the hub and over the top.
      k.box('garden', mw * 0.8, 9, l * 0.82, 0, mh / 2 + 3);
      for (let j = 0; j <= 6; j++) k.box('steel', mw * 0.84, 10.4, 1, 0, mh / 2 + 3, (j / 6 - 0.5) * l * 0.82);
    }
    const decks = Math.max(1, Math.floor(mh / 18)), rooms = Math.floor((l - 24) / 5.9);
    for (let d = 0; d < decks; d++) {
      const at = (d - (decks - 1) / 2) * 12;
      k.box('dark', 1, 5.4, l - 22, wall + 0.1, at);
      for (let j = 0; j < rooms; j++) if (chance(i * 71 + j * 3 + d * 13) > 0.27) k.box('light', 1.5, 2.6, 3.2, wall + 0.3, at, (j - (rooms - 1) / 2) * 5.9);
    }
    for (const s of [-1, 1]) for (let j = 0; j < 6; j++) if (chance(i * 5 + j + s) > 0.4) k.box('light', 1.6, 1, 6, wall - 6, s * (mh / 2 + 0.2), (j - 2.5) * 12);
    if (!green && i % 4 === 2) for (let j = 0; j < 6; j++) k.box('steel', w * 0.55, 9, 0.8, -4, mh / 2 + 4, (j - 2.5) * 7);
    k.box('hull', 5, h * 0.5, l * 0.33, -wall - 2);
  }));
}

/** Meridian: the big port of a rich world. Two wheels that turn against each other, one with gardens, and wide solar wings. */
const meridian: StationDesign = {
  palette: { hull: 0xf4f2ea, trim: 0x2f6fa8, accent: 0xd8702c, light: 0xffd79a },
  turn: 70,
  draw(still, spin, counter) {
    berth(still);
    wheel(spin, 270, 16, 46, 56, 0, false);
    spin.round(4, () => spoke(spin, 42, 250, 12));
    spin.tube('dark', 48, 48, 44, 0, 0, 0, 24);
    for (const y of [-19, 0, 19]) spin.tube('steel', 50, 50, 3, 0, y, 0, 24);
    wheel(counter, 185, 12, 36, 38, -118, true);
    counter.round(3, () => spoke(counter, 38, 170, 9, -118));
    counter.tube('dark', 44, 44, 34, 0, -118, 0, 24);
    still.tube('hull', 36, 36, 250, 0, -52, 0, 24);
    for (const y of [-172, -88, -60, -30, 34, 58]) still.tube('steel', 38, 38, 3, 0, y, 0, 24);
    for (const y of [46, 64, -44, -74]) portholes(still, 36, y, 20, 3);
    still.tube('hull', 13, 30, 60, 0, -205);
    still.tube('hull', 12, 13, 110, 0, -285);
    still.lattice('steel', 40, 40, 100, 6, 1.6, 0, -330);
    still.round(2, () => {
      still.beam('steel', [0, -285, 0], [285, -285, 0], 3.4);
      for (let j = 0; j < 4; j++) for (const z of [-1, 1]) still.cells(48, 100, 68 + j * 56, -285, z * 56);
    });
    still.round(2, () => { still.beam('steel', [0, -285, 0], [70, -285, 0], 3); for (let j = 0; j < 4; j++) still.box('white', 40, 26, 1, 52, -285, (j - 1.5) * 9); }, Math.PI / 2);
    still.ball('foil', 22, 0, -345);
    still.ring('steel', 23, 1.6, 0, -345);
    for (const s of [-1, 1]) still.at(s * 20, -225, 0, 0, () => { still.beam('steel', [0, 0, 0], [s * 26, 0, 26], 2); still.wireDish(19, s * 26, 2, 26); });
    // Braces behind the solar wings.
    still.round(2, () => { for (const z of [-1, 1]) still.sheet('web', 224, 12, 14, 152, -287.5, z * 13); });
    still.washer('grate', 38, 50, 4, 0, 34.6, 0, 32);
  },
};

/** Tranquility: a freight yard. A long square truss stacked with containers, cranes, ore barges, and two crew pods on a bar. */
const tranquility: StationDesign = {
  palette: { hull: 0xb9bcb8, trim: 0xe0ac22, accent: 0x9c4a2e, light: 0xffe2b0, dark: 0x4d5559 },
  turn: 46,
  draw(still, spin) {
    berth(still);
    still.box('hull', 74, 46, 74, 0, 56);
    still.box('dark', 78, 6, 78, 0, 36);
    still.box('trim', 76, 3, 76, 0, 77);
    still.round(4, (i) => { for (const y of [48, 58, 68]) still.windows(10, 6.4, 3.4, 2.4, 0, y, 37.2, i + y); });
    // Crew quarters: a tumbling bar, the cheapest way to have weight.
    spin.tube('dark', 44, 44, 22, 0, 12);
    spin.tube('steel', 46, 46, 3, 0, 12);
    spin.round(2, () => {
      spoke(spin, 40, 176, 8, 12);
      spin.at(204, 12, 0, 0, () => {
        spin.box('hull', 52, 34, 92);
        spin.box('trim', 54, 36, 6, 0, 0, -30); spin.box('trim', 54, 36, 6, 0, 0, 30);
        spin.box('dark', 30, 7, 70, 0, 19); spin.box('dark', 30, 7, 70, 0, -19);
        for (const y of [-8, 2, 11]) for (let j = 0; j < 12; j++) if (chance(j + y) > 0.25) spin.box('light', 1.4, 3, 3.6, 26.2, y, (j - 5.5) * 6.6);
        spin.beam('steel', [0, 22, -34], [0, 52, -34], 1.2);
        spin.box('guide', 2.4, 2.4, 2.4, 0, 53, -34);
      });
    });
    // The spine, and the freight on it.
    still.tube('hull', 14, 14, 360, 0, -160, 0, 12);
    still.lattice('steel', 46, 46, 350, 16, 2.4, 0, -340);
    // Platforms inside the spine, for the crews who sort the freight.
    for (let i = 0; i < 7; i++) still.washer('grate', 14.5, 31, 4, 0, -52 - i * 45, 0, 4);
    still.round(4, (side) => {
      for (let row = 0; row < 15; row++) for (const col of [-1, 0, 1]) for (let deep = 0; deep < 3; deep++) {
        const pick = chance(side * 211 + row * 17 + col * 5 + 3);
        if (row === 4 || row === 5 || deep > pick * 4.2 - 0.6) continue;
        const paint = chance(side * 31 + row * 7 + col * 3 + deep);
        still.box(paint < 0.3 ? 'accent' : paint < 0.5 ? 'trim' : paint < 0.8 ? 'hull' : 'dark', 13, 12, 28, 33 + deep * 14.5, -58 - row * 18, col * 31);
      }
      for (const z of [-46, -15.5, 15.5, 46]) still.beam('steel', [26, -48, z], [26, -330, z], 1.6);
    });
    // Two cranes, each with a barge full of ore under it.
    still.round(2, () => {
      still.at(0, -139, 0, 0, () => {
        for (const y of [-9, 9]) for (const z of [-9, 9]) still.beam('trim', [20, y, z], [270, y, z], 2);
        for (let i = 0; i < 13; i++) {
          const x = 24 + i * 19;
          for (const z of [-9, 9]) still.beam('steel', [x, i % 2 ? 9 : -9, z], [x + 19, i % 2 ? -9 : 9, z], 1.3);
          still.beam('steel', [x, 9, -9], [x, 9, 9], 1.2);
        }
        still.sheet('grate', 247, 9, 4, 147, 9.8, 0);
        for (const y of [-6.6]) still.sheet('mesh', 110, 44, 4, 214, -44 + y + 7, 0);
        still.box('dark', 20, 14, 26, 214, 16);
        still.box('light', 10, 4, 0.8, 214, 18, 13.4);
        for (const x of [176, 252]) still.beam('steel', [x, -9, 0], [x, -44, 0], 1.4);
        still.box('dark', 112, 34, 46, 214, -62);
        still.box('accent', 114, 6, 48, 214, -47);
        still.box('steel', 6, 36, 50, 172, -62); still.box('steel', 6, 36, 50, 256, -62);
        for (let i = 0; i < 9; i++) still.add('rock', new THREE.IcosahedronGeometry(13 + chance(i) * 6, 1).scale(1.2, 0.6, 1), new THREE.Matrix4().makeRotationY(i).setPosition(170 + i * 11, -43, (chance(i + 40) - 0.5) * 18));
        still.tube('hull', 8, 15, 18, 278, -62, 0, 10);
        still.box('guide', 3, 3, 3, 272, 14);
      });
    });
    // Ore hoppers, and radiators, at the foot.
    still.round(4, () => { still.tube('hull', 22, 22, 30, 46, -352, 0, 12); still.tube('dark', 22, 6, 26, 46, -380, 0, 12); still.tube('trim', 23, 23, 3, 46, -340, 0, 12); }, 0.79);
    still.round(2, () => { for (let i = 0; i < 5; i++) still.box('steel', 60, 34, 1, 68, -352, (i - 2) * 9); });
  },
};

/** The rock at Tharsis: a lump with craters, wider than it is high. */
function asteroid(x: number, y: number, z: number): number {
  const wave = (f: number, p: number) => Math.sin(x * f + p) * Math.sin(y * f * 1.13 + p * 2.1) * Math.sin(z * f * 0.91 + p * 1.7);
  let r = 1 + wave(1.9, 0.7) * 0.22 + wave(3.7, 2.2) * 0.12 + wave(8.1, 4.4) * 0.05 + wave(17, 1.3) * 0.022 + wave(33, 3) * 0.01;
  for (let i = 0; i < 16; i++) {
    const a = chance(i) * TURN, h = chance(i + 50) * 1.7 - 1, s = Math.sqrt(Math.max(0, 1 - h * h)), size = 0.14 + chance(i + 90) * 0.28;
    const d = Math.hypot(x - Math.cos(a) * s, y - h, z - Math.sin(a) * s) / size;
    if (d < 1.3) r -= size * (d < 1 ? 0.3 * (1 - d * d) - 0.07 * d ** 6 : -0.07 * (1.3 - d) / 0.3);
  }
  return r;
}

/** Tharsis High: tunnels, smelters and hangars dug into a captured asteroid, under a crown of living quarters. */
const tharsis: StationDesign = {
  palette: { hull: 0xe6d9c6, trim: 0xb2431f, accent: 0xd89a3a, light: 0xffc27a, rock: 0x7c5847 },
  turn: 58,
  draw(still, spin) {
    berth(still);
    still.tube('hull', 32, 32, 110, 0, 20, 0, 24);
    for (const y of [-6, 14, 58, 70]) still.tube('steel', 34, 34, 3, 0, y, 0, 24);
    for (const y of [2, 64]) portholes(still, 32, y, 20, 5);
    // The crown.
    const r = 142;
    spin.ring('hull', r, 17, 0, 36, 0, 48, 10);
    for (const y of [23, 49]) spin.ring('trim', r, 5, 0, y, 0, 48, 5);
    spin.round(48, (i) => {
      spin.box(i % 6 ? 'steel' : 'accent', i % 6 ? 36 : 40, i % 6 ? 35 : 39, i % 6 ? 1.2 : 4, r, 36);
      for (const y of [31, 38]) if (chance(i * 3 + y) > 0.25) spin.box('light', 1.6, 2.8, 8, r + 16.6, y, 9);
    });
    spin.round(6, () => { spin.beam('hull', [30, 36, 0], [r - 12, 36, 0], 6, 8); spin.beam('steel', [32, 50, 0], [r - 14, 44, 0], 1.6); });
    spin.tube('dark', 38, 38, 24, 0, 36, 0, 24);
    // The rock.
    const g = new THREE.IcosahedronGeometry(1, 30), p = g.attributes.position;
    const size: [number, number, number] = [205, 142, 176], middle = -158;
    for (let i = 0; i < p.count; i++) {
      const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)], a = asteroid(x, y, z);
      p.setXYZ(i, x * a * size[0], y * a * size[1], z * a * size[2]);
    }
    still.add('rock', g, new THREE.Matrix4().makeTranslation(0, middle, 0));
    /** Stand on the rock, looking out from it, at an angle round the axis and a height from -1 to 1. */
    const on = (angle: number, h: number, sunk: number, draw: () => void) => {
      const s = Math.sqrt(1 - h * h), d: [number, number, number] = [Math.sin(angle) * s, h, Math.cos(angle) * s], a = asteroid(...d);
      const out = Math.hypot(d[0] * a * size[0], d[2] * a * size[2]);
      still.at(0, middle + h * a * size[1], 0, Math.atan2(d[0] * size[0], d[2] * size[2]), () => still.at(0, 0, out - sunk, 0, draw));
    };
    // Hangars, framed in the rock face.
    for (const [a, h] of [[0.2, 0.05], [2.3, -0.1], [4.3, 0.1]]) on(a, h, 26, () => {
      still.box('hull', 84, 46, 60); still.box('trim', 88, 5, 62, 0, 23); still.box('trim', 88, 5, 62, 0, -23);
      still.box('dark', 70, 34, 1, 0, 0, 30.4);
      for (let i = 0; i < 6; i++) still.box('steel', 1.6, 34, 1.6, (i - 2.5) * 13, 0, 31);
      // A landing in front, and a screen against stray grit over it.
      still.sheet('grate', 84, 22, 4, 0, -24, 41); still.sheet('mesh', 84, 16, 4, 0, 27.6, 38);
      for (const x of [-41, 41]) { still.beam('steel', [x, -24, 30], [x, -24, 52], 1); still.beam('steel', [x, 25, 30], [x, 27.6, 46], 0.8); }
      still.box('light', 66, 1.6, 1.4, 0, 18, 31); still.box('light', 66, 1.6, 1.4, 0, -18, 31);
      for (const s of [-1, 1]) for (let i = 0; i < 4; i++) still.box('guide', 2, 2, 2, s * 39, (i - 1.5) * 10, 31);
    });
    // Galleries: rows of windows cut into the rock.
    for (const [a, h, n] of [[1.2, 0.25, 9], [1.25, 0.02, 11], [3.3, 0.2, 10], [5.3, 0.22, 9], [5.35, 0, 12], [3.25, -0.3, 8], [0.9, -0.4, 8]]) on(a, h, 13, () => {
      still.box('dark', n * 9 + 8, 12, 30); still.box('hull', n * 9 + 12, 2.4, 33, 0, 7); still.box('hull', n * 9 + 12, 2.4, 33, 0, -7);
      still.windows(n, 9, 5.4, 5, 0, 0, 15.2, a * 10);
    });
    // Smelters, with hot chimneys, and storage tanks.
    for (const a of [0.75, 2.85, 4.9]) on(a, 0.45, 20, () => {
      still.box('dark', 40, 40, 40, 0, 4);
      for (const x of [-11, 11]) { still.tube('steel', 5, 7, 50, x, 44, 0, 10); still.tube('hot', 4, 4, 1.4, x, 69.4, 0, 10); still.tube('accent', 6.6, 6.6, 3, x, 56, 0, 10); }
      still.box('hot', 22, 5, 0.8, 0, 0, 20.4);
    });
    for (const [a, h] of [[1.7, 0.5], [3.8, -0.15], [5.9, -0.35]]) on(a, h, 12, () => { for (const x of [-22, 0, 22]) { still.tube('hull', 10, 10, 40, x, 0, 6); still.dome('trim', 10, x, 20, 6, 0.6); still.dome('trim', 10, x, 20, 6, 0.6); } });
    // Radiators below, where they are in shade.
    still.round(3, () => { still.beam('steel', [0, -250, 0], [0, -385, 0], 5, 8); for (let i = 0; i < 4; i++) still.box('panel', 88, 20, 1.4, 54, -312 - i * 22); still.beam('steel', [98, -300, 0], [98, -390, 0], 1.6); });
  },
};

/** Galileo: a fuel depot. Two tiers of round tanks in cages, pipes between them, and skimmers at the pumps. */
const galileo: StationDesign = {
  palette: { hull: 0xeee3cc, trim: 0xc9551c, accent: 0xe6c79a, light: 0xffcf8a },
  turn: 52,
  draw(still, spin) {
    berth(still);
    still.tube('hull', 30, 30, 120, 0, 14, 0, 20);
    for (const y of [-40, -12, 48, 62]) still.tube('steel', 32, 32, 3, 0, y, 0, 20);
    portholes(still, 30, 55, 18, 2);
    // Three drums of living quarters.
    spin.tube('dark', 40, 40, 26, 0, 18, 0, 20);
    spin.round(3, (n) => {
      spoke(spin, 36, 160, 8, 18);
      spin.at(186, 18, 0, 0, () => {
        spin.add('hull', new THREE.CapsuleGeometry(25, 62, 6, 18), new THREE.Matrix4().makeRotationX(Math.PI / 2));
        for (const z of [-30, 0, 30]) spin.add('trim', new THREE.CylinderGeometry(26, 26, 4, 18), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 0, z));
        for (const y of [-7, 0, 7]) for (let j = 0; j < 10; j++) if (chance(j + y + n * 9) > 0.25) spin.box('light', 1.6, 2.6, 3.4, Math.sqrt(625 - y * y), y, (j - 4.5) * 6);
        spin.box('steel', 30, 12, 20, -6, 25);
      });
    });
    // The tanks.
    still.tube('dark', 16, 16, 300, 0, -190, 0, 12);
    for (const [tier, y] of [-108, -246].entries()) {
      still.round(4, (i) => {
        const x = 100, r = 61;
        still.ball(i % 2 ? 'hull' : 'accent', r, x, y, 0, 1, 30);
        still.ring('trim', r + 0.6, 2.6, x, y, 0, 40);
        for (const s of [-1, 1]) still.ring('steel', r * 0.87, 1.4, x, y + s * r * 0.5, 0, 32);
        for (let j = 0; j < 8; j++) {
          const a = (j / 8) * TURN;
          for (let q = 0; q < 6; q++) {
            const at = (u: number): [number, number, number] => { const t = (u / 6 - 0.5) * 2.6; return [x + Math.cos(a) * Math.cos(t) * (r + 1), y + Math.sin(t) * (r + 1), Math.sin(a) * Math.cos(t) * (r + 1)]; };
            still.beam('steel', at(q), at(q + 1), 1.3);
          }
        }
        still.tube('dark', 8, 14, 9, x, y + r + 1, 0, 12);
        // Walkways round the waist of the tank.
        still.washer('grate', r + 1, r + 9, 3, x, y + 3.4, 0, 48); still.ring('steel', r + 9, 0.5, x, y + 3.4, 0, 48, 4); still.ring('steel', r + 9, 0.4, x, y + 7.6, 0, 48, 4);
        still.beam('hull', [12, y + r + 3, 0], [x, y + r + 3, 0], 4, 8);
        still.beam('steel', [14, y, 0], [x - r, y, 0], 7, 8);
        still.box('guide', 2.4, 2.4, 2.4, x + r + 2, y, 0);
      }, tier * 0.785);
      still.tube('trim', 22, 22, 12, 0, y);
    }
    // Pumps on long arms, with a skimmer at each.
    still.round(2, () => {
      still.beam('steel', [10, -177, 0], [250, -177, 0], 5);
      still.beam('hull', [10, -171, 0], [240, -171, 0], 3, 8);
      for (let i = 0; i < 8; i++) still.beam('steel', [196, -177, 0], [244, -177 + (i % 2 ? 16 : -16), 0], 1);
      still.at(262, -190, 0, 0, () => {
        still.add('hull', new THREE.ConeGeometry(17, 74, 4).rotateY(Math.PI / 4).rotateX(-Math.PI / 2).scale(1, 0.42, 1));
        still.add('trim', new THREE.ConeGeometry(38, 40, 3).rotateX(-Math.PI / 2).scale(1, 0.09, 1), new THREE.Matrix4().makeTranslation(0, 0, 22));
        still.box('dark', 20, 9, 16, 0, 0, 34);
        for (const x of [-6, 6]) still.add('steel', new THREE.CylinderGeometry(3, 4, 8, 10).rotateX(Math.PI / 2), new THREE.Matrix4().makeTranslation(x, 0, 45));
        still.box('glass', 6, 3, 10, 0, 5, -10);
      });
    }, 0.4);
    // Cracking plant and its hot radiators at the foot.
    still.box('dark', 62, 34, 62, 0, -345);
    still.box('trim', 64, 4, 64, 0, -330);
    still.round(4, (i) => { still.box('steel', 1.4, 30, 96, 80 + (i % 2) * 6, -345); still.box('hot', 1.8, 3, 90, 80 + (i % 2) * 6, -345); still.beam('steel', [30, -345, 0], [80, -345, 0], 3); still.windows(6, 8, 4, 3, 0, -348, 31.4, i); });
    for (const [x, z] of [[-14, -10], [10, 14], [16, -14]]) { still.tube('steel', 5, 5, 46, x, -380, z, 10); still.tube('accent', 5.6, 5.6, 4, x, -392, z, 10); }
  },
};

/** Huygens: a quiet place for science. A thin ring on wires, a great dish aimed away from the Sun, and long booms of instruments. */
const huygens: StationDesign = {
  palette: { hull: 0xf5f7f6, trim: 0x2f9a93, accent: 0xb9c6cc, light: 0xcfeaff, dark: 0x55636b },
  turn: 88,
  draw(still, spin) {
    berth(still);
    still.tube('hull', 38, 24, 40, 0, 50, 0, 20);
    still.tube('hull', 24, 24, 150, 0, -45, 0, 20);
    for (const y of [-116, -80, -44, 30]) still.tube('trim', 25.4, 25.4, 3, 0, y, 0, 20);
    for (const y of [-66, -96, 48]) portholes(still, y > 0 ? 32 : 24, y, 16, 4);
    // The ring, hung on wires like a bicycle wheel.
    const r = 246;
    spin.ring('hull', r, 12, 0, 0, 0, 84, 10);
    spin.ring('accent', r - 11, 4, 0, 8, 0, 84, 5);
    spin.round(84, (i) => {
      if (i % 7 === 0) spin.box('trim', 27, 27, 5, r, 0);
      else if (chance(i * 5) > 0.2) { spin.box('light', 1, 3, 9, r + 11.8, 1); if (i % 2) spin.box('light', 7, 0.8, 8, r, 12); }
    });
    spin.round(12, (i) => { for (const s of [-1, 1]) spin.beam('steel', [25, s * 26, 0], [r - 10, 0, i % 2 ? 9 : -9], 0.9); });
    spin.round(3, () => {
      spin.beam('hull', [22, 0, 0], [r - 10, 0, 0], 5, 10);
      // Laboratories where a spoke meets the ring, with a glass roof.
      spin.at(r, 0, 0, 0, () => { spin.box('hull', 38, 30, 46); spin.dome('glass', 16, -4, 15, 0, 0.8); spin.box('trim', 40, 3, 48, 0, 15); for (let j = 0; j < 6; j++) spin.box('light', 1, 4, 4.4, 19.4, 0, (j - 2.5) * 7); });
    });
    spin.tube('dark', 30, 30, 20, 0, 0, 0, 20);
    for (const y of [-26, 26]) spin.tube('steel', 27, 27, 4, 0, y, 0, 20);
    // Radiators like petals.
    still.round(6, () => still.at(24, -104, 0, 0, () => { still.box('accent', 1.4, 56, 24, 30, -24); still.beam('steel', [0, 0, 0], [30, 2, 0], 2); still.box('steel', 2, 58, 1.6, 30, -24); }));
    // The great dish.
    still.tube('hull', 24, 9, 40, 0, -140, 0, 20);
    still.lattice('steel', 22, 22, 80, 5, 1.4, 0, -240);
    still.at(0, -236, 0, 0, () => still.dish(124, 0, 0, 0), Math.PI);
    still.round(12, () => still.beam('steel', [11, -200, 0], [104, -264, 0], 1.5));
    // Wire dishes that listen to what is far below.
    still.round(2, () => still.at(62, -66, 0, 0, () => { still.beam('steel', [-38, 0, 0], [0, 0, 0], 2); still.at(0, 0, 0, 0, () => still.wireDish(30, 0, 1, 0), 1.1); }), 0.9);
    // Booms, with an instrument at each end.
    still.round(4, (i) => {
      const l = i % 2 ? 190 : 330;
      still.beam('steel', [20, -152, 0], [l, -152, 0], 2.2);
      still.beam('steel', [20, -132, 0], [l * 0.7, -152, 0], 0.7);
      for (let j = 1; j < 6; j++) still.box('trim', 4, 5, 5, (l / 6) * j, -152);
      if (i % 2) still.at(l, -152, 0, 0, () => { still.add('hull', new THREE.CylinderGeometry(11, 11, 46, 16, 1).rotateX(1), new THREE.Matrix4()); still.add('glass', new THREE.CylinderGeometry(9.4, 9.4, 1, 16).rotateX(1), new THREE.Matrix4().makeTranslation(0, 12.8, 19.9)); still.add('trim', new THREE.CylinderGeometry(12, 12, 4, 16).rotateX(1), new THREE.Matrix4().makeTranslation(0, 10.8, 16.8)); });
      else { still.box('foil', 12, 9, 9, l, -152); still.box('guide', 2, 2, 2, l + 8, -152); }
    }, 0.3);
    // Solar cells are of little use this far out: two small reactors light the place.
    still.round(2, () => { still.beam('steel', [10, -188, 0], [74, -188, 0], 2.6); still.tube('dark', 9, 9, 24, 82, -188, 0, 12); still.tube('trim', 10, 10, 3, 82, -178, 0, 12); }, 1.2);
  },
};

export const STATION_DESIGNS: Record<string, StationDesign> = { meridian, tranquility, tharsis, galileo, huygens };
