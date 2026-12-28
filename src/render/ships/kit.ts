import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Builds flat-shaded geometry from quads given as four corners, anticlockwise from outside. */
export class Hull {
  private readonly points: number[] = [];
  quad(a: number[], b: number[], c: number[], d: number[]): this {
    this.points.push(...a, ...b, ...c, ...a, ...c, ...d);
    return this;
  }
  /** Skin a series of cross-sections, each a list of points in the same order. */
  loft(sections: number[][][]): this {
    for (let s = 0; s < sections.length - 1; s++) {
      const p = sections[s], q = sections[s + 1];
      for (let i = 0; i < p.length; i++) {
        const j = (i + 1) % p.length;
        this.quad(p[i], q[i], q[j], p[j]);
      }
    }
    for (const [ring, flip] of [[sections[0], false], [sections.at(-1)!, true]] as const) {
      const centre = [0, 1, 2].map((k) => ring.reduce((sum, v) => sum + v[k], 0) / ring.length);
      for (let i = 0; i < ring.length; i++) {
        const j = (i + 1) % ring.length;
        this.points.push(...centre, ...(flip ? ring[j] : ring[i]), ...(flip ? ring[i] : ring[j]));
      }
    }
    return this;
  }
  build(): THREE.BufferGeometry {
    // Sections may be listed either way round. Shadows need to know which side is out, so turn a skin that is inside out.
    const { points: p } = this;
    let volume = 0;
    for (let i = 0; i < p.length; i += 9) {
      volume += p[i] * (p[i + 4] * p[i + 8] - p[i + 5] * p[i + 7]) + p[i + 1] * (p[i + 5] * p[i + 6] - p[i + 3] * p[i + 8]) + p[i + 2] * (p[i + 3] * p[i + 7] - p[i + 4] * p[i + 6]);
    }
    if (volume < 0) for (let i = 0; i < p.length; i += 9) for (let k = 3; k < 6; k++) [p[i + k], p[i + k + 3]] = [p[i + k + 3], p[i + k]];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.points, 3));
    g.computeVertexNormals();
    return g;
  }
}

/** Join the group's own still parts that share a material into one mesh each, to save draw calls. */
export function mergeParts(group: THREE.Group, keep: THREE.Object3D[] = []): void {
  const byMaterial = new Map<THREE.Material, THREE.Mesh[]>();
  for (const part of group.children) {
    if (!(part instanceof THREE.Mesh) || keep.includes(part) || part.material instanceof THREE.ShaderMaterial) continue;
    byMaterial.set(part.material, [...(byMaterial.get(part.material) ?? []), part]);
  }
  for (const [material, parts] of byMaterial) {
    if (parts.length < 2) continue;
    const joined = mergeGeometries(parts.map((part) => {
      part.updateMatrix();
      const g = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
      return g.applyMatrix4(part.matrix);
    }));
    const mesh = new THREE.Mesh(joined, material);
    mesh.castShadow = parts[0].castShadow;
    mesh.receiveShadow = parts[0].receiveShadow;
    for (const part of parts) { part.removeFromParent(); part.geometry.dispose(); }
    group.add(mesh);
  }
}

/** Eight-sided fuselage section: a box with cut corners. */
export const section = (w: number, h: number, z: number, y = 0, cut = 0.42): number[][] => {
  const cx = w * (1 - cut), cy = h * (1 - cut);
  return [[w, y - cy, z], [w, y + cy, z], [cx, y + h, z], [-cx, y + h, z], [-w, y + cy, z], [-w, y - cy, z], [-cx, y - h, z], [cx, y - h, z]];
};

/** What a shipbuilder has to hand: materials, and quick ways to add parts made of them. */
export interface Yard {
  paint: THREE.Material; dark: THREE.Material; trim: THREE.Material; steel: THREE.Material; black: THREE.Material; glass: THREE.Material;
  /** Gold foil, for tanks and instruments that must keep their temperature. */
  foil: THREE.Material;
  /** Open metal grating, for thin sheets. */
  grating: THREE.Material;
  /** Glows with the engines. */
  radiator: THREE.Material;
  add(geometry: THREE.BufferGeometry, m: THREE.Material): THREE.Mesh;
  box(w: number, h: number, l: number, x: number, y: number, z: number, m: THREE.Material): THREE.Mesh;
  loft(sections: number[][][], m: THREE.Material): THREE.Mesh;
  /** A cylinder along the ship from `z1` to `z2`, with a radius for each end. */
  tube(x: number, y: number, z1: number, z2: number, r1: number, r2: number, m: THREE.Material, sides?: number): THREE.Mesh;
}

/** How a kind of ship looks from outside, in metres with the nose towards -Z. */
export interface Blueprint {
  paint: number;
  trim: number;
  /** Half the length of the ship, for the camera and the shadow. */
  reach: number;
  /** x, y, z of the mouth, radius, and whether a trail of flame shows how hard it works. */
  engines: [number, number, number, number][];
  /** Front thrusters, which fire forwards: x, y, z, radius. */
  retros: [number, number, number, number][];
  /** Containers. As many show as the hold is full. */
  crates: { at: [number, number, number]; size: [number, number, number] }[];
  /** Port light, with its twin to starboard; lamps at the nose; and strobes. */
  lights: { side: [number, number, number]; nose: [number, number, number]; strobes: [number, number, number][]; windows: [number, number, number][] };
  /** Attitude jets: height and place of those at the nose and the tail, and of those at the sides that roll the ship. */
  jets: { nose: [number, number, number]; tail: [number, number, number]; side: [number, number, number] };
  /** Where the landing legs come out of the hull, on the right-hand side or the middle. */
  legs: [number, number, number][];
  build(yard: Yard): void;
}
