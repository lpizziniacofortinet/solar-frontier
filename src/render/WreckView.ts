import * as THREE from 'three';
import { TessellateModifier } from 'three/addons/modifiers/TessellateModifier.js';
import { hash } from '../sim/random';
import { cutout, cutsOut } from './cutouts';
import { shades } from './ContactShade';
import { ShipView } from './ShipView';

/** Metres: the longest edge left before a hull is torn, so that the tears look ragged, and how far soot spreads from them. */
const GRAIN = 1.3, SOOT = 5;
/** Loose plates round a wreck. */
const PLATES = 46;

interface Piece { group: THREE.Group; way: THREE.Vector3; axis: THREE.Vector3; turn: number }

/** Noise for the edges of tears: smooth, repeatable, from -1 to 1. */
const jag = (x: number, y: number, z: number): number => Math.sin(x * 1.9 + z * 0.7) * 0.5 + Math.sin(y * 2.7 - z * 1.3 + 1) * 0.3 + Math.sin(x * 5.3 + y * 4.1) * 0.2;

/**
 * A ship in pieces, made out of the very hull that flew: cut in a few places, bitten into, blackened along the
 * tears, with plates adrift round it. Scenery only, so nothing collides with it.
 */
export class WreckView {
  readonly group = new THREE.Group();
  private readonly hull: ShipView;
  private readonly pieces: Piece[] = [];
  private plates: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial> | null = null;
  private work: Generator<void, void> | null;
  private readonly specks: { at: THREE.Vector3; way: THREE.Vector3; axis: THREE.Vector3; turn: number; size: THREE.Vector3 }[] = [];

  /** `pieces` is how many it broke into. The same `id` always breaks the same way. */
  constructor(readonly id: string, specId: string, livery: { paint: number; trim: number }, pieces: number) {
    this.hull = new ShipView(specId, livery);
    this.group.scale.setScalar(0.001);
    this.work = this.tear(id, livery, pieces);
  }

  /** Tearing takes longer than a frame, so it is done a few milliseconds at a time. True when it is finished. */
  step(milliseconds: number): boolean {
    for (const until = performance.now() + milliseconds; this.work && performance.now() < until;) if (this.work.next().done) this.work = null;
    return !this.work;
  }

  private *tear(id: string, livery: { paint: number; trim: number }, pieces: number): Generator<void, void> {
    const n = (k: string | number): number => hash(`${id}.${k}`), side = (k: string) => new THREE.Vector3(n(k + 'x') - 0.5, n(k + 'y') - 0.5, n(k + 'z') - 0.5).normalize();
    // Legs folded, and half its freight on board.
    this.hull.update(0, new THREE.Vector3(), 0.5, false, 0, 0);
    const { reach } = this.hull.plan, { group: ship } = this.hull;
    const cuts = Array.from({ length: pieces - 1 }, (_, i) => ({ at: ((i + 1) / pieces - 0.5) * 1.7 * reach + (n(`c${i}`) - 0.5) * 4, a: n(`a${i}`) - 0.5, b: n(`b${i}`) - 0.5 }));
    const bites = Array.from({ length: 5 }, (_, i) => ({ at: side(`h${i}`).multiply(new THREE.Vector3(9, 6, 0)).setZ((n(`l${i}`) - 0.5) * 1.6 * reach), r: 1.4 + 2 * n(`r${i}`) }));

    // Sort the triangles of every part by the piece they end up in, and leave out those along the tears.
    const heaps = new Map<THREE.Material, { position: number[]; normal: number[]; uv: number[]; color: number[] }[]>();
    const cutter = new TessellateModifier(GRAIN, 4);
    ship.updateMatrixWorld(true);
    const parts: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[] = [];
    ship.traverseVisible((o) => { if (o instanceof THREE.Mesh && o.castShadow && o.material instanceof THREE.MeshStandardMaterial) parts.push(o); });
    for (const o of parts) {
      const plain = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      const g = cutter.modify(plain.applyMatrix4(o.matrixWorld)) as THREE.BufferGeometry, { position: p, normal, uv } = g.attributes;
      const heap = heaps.get(o.material) ?? Array.from({ length: pieces }, () => ({ position: [], normal: [], uv: [], color: [] }));
      heaps.set(o.material, heap);
      /** Metres to the nearest tear, and which piece it is. */
      const fate = (x: number, y: number, z: number): [number, number] => {
        let far = Infinity, piece = 0;
        for (const c of cuts) { const d = z + c.a * x * 1.2 + c.b * y * 1.6 + jag(x, y, z) * 1.5 - c.at; far = Math.min(far, Math.abs(d)); if (d > 0) piece++; }
        for (const b of bites) far = Math.min(far, Math.max(0, Math.hypot(x - b.at.x, y - b.at.y, z - b.at.z) - b.r + jag(z, x, y) * 0.8));
        return [far, piece];
      };
      for (let i = 0; i < p.count; i += 3) {
        if (i % 900 === 0) yield;
        const mid = [0, 1, 2].map((k) => (p.getComponent(i, k) + p.getComponent(i + 1, k) + p.getComponent(i + 2, k)) / 3), [far, piece] = fate(mid[0], mid[1], mid[2]);
        if (far < 0.35) continue;
        const to = heap[piece];
        for (let k = i; k < i + 3; k++) {
          const x = p.getX(k), y = p.getY(k), z = p.getZ(k), [d] = fate(x, y, z), black = 0.16 + 0.76 * Math.min(1, d / SOOT) ** 0.8;
          // Metal near a tear is bent out of true.
          const bend = 0.5 * Math.max(0, 1 - d / 2.2);
          to.position.push(x + bend * jag(y * 2, z * 2, x), y + bend * jag(z * 2, x * 2, y), z + bend * jag(x * 2, y * 2, z));
          to.normal.push(normal.getX(k), normal.getY(k), normal.getZ(k));
          to.uv.push(uv.getX(k), uv.getY(k));
          to.color.push(black, black * 0.97, black * 0.93);
        }
      }
      g.dispose();
    }
    for (let i = 0; i < pieces; i++) {
      const group = new THREE.Group(), way = side(`w${i}`).multiplyScalar(0.5).setZ((i - (pieces - 1) / 2) * 1.1);
      for (const [material, heap] of heaps) {
        const { position, normal, uv, color } = heap[i];
        if (!position.length) continue;
        const g = new THREE.BufferGeometry();
        for (const [name, list, size] of [['position', position, 3], ['normal', normal, 3], ['uv', uv, 2], ['color', color, 3]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(list, size));
        const mesh = new THREE.Mesh(g, material);
        mesh.castShadow = mesh.receiveShadow = true;
        group.add(mesh);
      }
      this.pieces.push({ group, way, axis: side(`t${i}`), turn: 0.03 + 0.05 * n(`s${i}`) });
      this.group.add(group);
    }
    for (const m of heaps.keys()) { (m as THREE.MeshStandardMaterial).vertexColors = true; (m as THREE.MeshStandardMaterial).emissiveIntensity = 0; }

    const skin = cutout('torn', new THREE.Color(livery.paint).multiplyScalar(0.55).getHex());
    skin.onBeforeCompile = cutsOut;
    const plates = this.plates = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), skin, PLATES);
    plates.frustumCulled = false;
    plates.castShadow = plates.receiveShadow = true;
    for (let i = 0; i < PLATES; i++) {
      const cut = cuts[i % cuts.length], size = 0.35 + 2.1 * n(`p${i}`) ** 3;
      this.specks.push({ at: side(`q${i}`).multiplyScalar(2 + 9 * n(`o${i}`)).add(new THREE.Vector3(0, 0, cut.at)), way: side(`v${i}`).multiplyScalar(0.3 + 1.2 * n(`u${i}`)), axis: side(`k${i}`), turn: 0.1 + 0.8 * n(`m${i}`), size: new THREE.Vector3(size, size * (0.5 + 0.5 * n(`f${i}`)), 1) });
    }
    this.group.add(plates);
    shades(this.group);
  }

  get around() { return this.hull.around; }

  /** `spread` is how far its pieces have come apart, in metres; `seconds` turns them. */
  update(spread: number, seconds: number): void {
    for (const { group, way, axis, turn } of this.pieces) {
      group.position.copy(way).multiplyScalar(spread);
      group.quaternion.setFromAxisAngle(axis, 0.12 + turn * seconds);
    }
    const { plates } = this;
    if (!plates) return;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), at = new THREE.Vector3();
    this.specks.forEach((s, i) => plates.setMatrixAt(i, m.compose(at.copy(s.at).addScaledVector(s.way, spread * 1.6), q.setFromAxisAngle(s.axis, i + s.turn * seconds), s.size)));
    plates.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    this.work = null;
    this.plates?.material.dispose();
    this.plates?.dispose();
    this.hull.dispose();
  }
}
