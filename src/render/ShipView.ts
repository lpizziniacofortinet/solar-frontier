import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { type Finish, Surroundings, lit, weathered } from './weather';
import { plating, wrapPanels } from './plating';

/** Builds flat-shaded geometry from quads given as four corners, anticlockwise from outside. */
class Hull {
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
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.points, 3));
    g.computeVertexNormals();
    return g;
  }
}

/** Join the group's own still parts that share a material into one mesh each, to save draw calls. */
function mergeParts(group: THREE.Group, keep: THREE.Object3D[] = []): void {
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
const section = (w: number, h: number, z: number, y = 0, cut = 0.42): number[][] => {
  const cx = w * (1 - cut), cy = h * (1 - cut);
  return [[w, y - cy, z], [w, y + cy, z], [cx, y + h, z], [-cx, y + h, z], [-w, y + cy, z], [-w, y - cy, z], [-cx, y - h, z], [cx, y - h, z]];
};

/** x, y, radius and strength of each engine. */
const ENGINES: [number, number, number, number][] = [[-1.75, 0.1, 1.15, 1], [1.75, 0.1, 1.15, 1], [-8.2, 0.5, 0.8, 0.75], [8.2, 0.5, 0.8, 0.75]];
const NOZZLE_Z = 14.2;
/** Front thrusters: beside the cabin and on the noses of the outrigger engines. They fire forwards. */
const RETROS: [number, number, number, number][] = [[-8.2, 0.5, 0.62, 0.3], [8.2, 0.5, 0.62, 0.3], [-3.1, -0.35, 0.42, -12.7], [3.1, -0.35, 0.42, -12.7]];

const CONTAINERS = 6;

/**
 * The HX-4 Wayfarer, modelled in metres with the nose towards -Z: 32 m of light freighter.
 * A glazed command module, an open cargo spine with real containers, a broad engine block, outrigger
 * engines and raked radiators.
 */
export class ShipView {
  readonly group = new THREE.Group();
  private readonly plumes: { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; strength: number }[] = [];
  private readonly flares: THREE.Sprite[] = [];
  private readonly retroPlumes: { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; strength: number }[] = [];
  private readonly retroFlares: THREE.Sprite[] = [];
  private readonly retroNozzles = new THREE.MeshBasicMaterial({ color: 0x112027 });
  private retro = 0;
  private readonly jets: { sprite: THREE.Sprite; fires: (w: THREE.Vector3) => number }[] = [];
  private readonly containers: THREE.Object3D[] = [];
  private readonly nozzles: THREE.MeshBasicMaterial;
  private readonly strobes: THREE.Object3D[] = [];
  private readonly radiators: THREE.MeshStandardMaterial;
  private readonly engineLight = new THREE.PointLight(0x7fb8ff, 0, 40, 1.6);
  private level = 0;
  /** What the hull reflects. */
  readonly around = new Surroundings();

  constructor() {
    const { map, bump } = plating();
    const material = (color: number, roughness: number, metalness: number, panels = true, finish: Finish = { grime: 0.45, mirror: 0.03 }) => weathered(new THREE.MeshStandardMaterial({
      color, roughness, metalness, side: THREE.DoubleSide, flatShading: true,
      ...(panels && { map, bumpMap: bump, bumpScale: 1.2 }),
    }), this.around, finish);
    const paint = material(0xfaf6ec, 0.55, 0.05), dark = material(0x86919a, 0.62, 0.3), trim = material(0xd8702c, 0.6, 0.05);
    const steel = material(0x8d979d, 0.42, 0.6, false), black = material(0x20262a, 0.8, 0.2, false);
    const glass = weathered(new THREE.MeshStandardMaterial({ color: 0x1f5063, roughness: 0.12, metalness: 0.25, emissive: 0x0b2a36, emissiveIntensity: 0.7, side: THREE.DoubleSide, flatShading: true }), this.around, { grime: 0.05, mirror: 0.16 });
    this.radiators = new THREE.MeshStandardMaterial({ color: 0x3a434a, roughness: 0.5, metalness: 0.3, emissive: 0xc8481c, emissiveIntensity: 0, side: THREE.DoubleSide });
    const add = (geometry: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = this.group) => {
      const mesh = new THREE.Mesh(wrapPanels(geometry), m);
      mesh.castShadow = mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const box = (w: number, h: number, l: number, x: number, y: number, z: number, m: THREE.Material) =>
      add(new THREE.BoxGeometry(w, h, l).translate(x, y, z), m);
    const loft = (sections: number[][][], m: THREE.Material) => add(new Hull().loft(sections).build(), m);

    // Command module: blunt nose, wrap-round glazing with frames, and a brow over it.
    loft([section(0.9, 0.35, -17.6, -0.55), section(2.0, 0.75, -16, -0.5), section(2.75, 1.05, -12.4, -0.35), section(2.75, 1.2, -8.6, -0.2), section(1.9, 1.1, -7, -0.1)], paint);
    loft([section(1.15, 0.12, -15.7, 0.25), section(1.75, 0.62, -13.9, 0.75), section(1.95, 0.8, -11.8, 0.95)], glass);
    loft([section(2.05, 0.86, -11.8, 0.95), section(2.1, 0.95, -9, 0.95), section(1.4, 0.55, -7.2, 0.9)], paint);
    // Window frames follow the glass: sloping up from the nose, then more gently to the brow.
    for (const x of [-1, -0.36, 0.36, 1]) {
      const edge = [[0.67 * x, 0.39, -15.7], [1.02 * x, 1.39, -13.9], [1.13 * x, 1.77, -11.8]].map((v) => new THREE.Vector3(...v));
      for (const i of [0, 1]) {
        const bar = add(new THREE.BoxGeometry(0.1, 0.1, edge[i].distanceTo(edge[i + 1])), dark);
        bar.position.copy(edge[i]).lerp(edge[i + 1], 0.5);
        bar.lookAt(edge[i + 1]);
      }
    }
    box(2.06, 0.1, 0.12, 0, 1.4, -13.9, dark);
    box(1.0, 0.5, 0.05, 0, -0.62, -17.66, black); // sensor window
    for (const s of [-1, 1]) {
      box(0.5, 0.55, 3.2, s * 2.85, -0.35, -10.8, trim);
      box(0.24, 0.24, 2.4, s * 1.55, -1.25, -15.2, steel); // sensor booms
    }

    // Spine: a truss with tanks and conduits, open so that the cargo shows.
    box(1.5, 1.3, 14.5, 0, 0.35, -0.2, dark);
    box(0.7, 0.5, 13, 0, 1.25, 0, paint);
    for (let i = 0; i < 7; i++) {
      box(2.5, 0.16, 0.22, 0, 1.0, -6 + i * 2, steel);
      box(0.3, 0.34, 0.8, i % 2 ? 0.55 : -0.55, 1.45, -5.4 + i * 1.9, i % 3 ? dark : trim);
    }
    for (const s of [-1, 1]) {
      add(new THREE.CylinderGeometry(0.13, 0.13, 13.4, 6).rotateX(Math.PI / 2).translate(s * 0.95, 0.85, -0.2), steel);
      add(new THREE.CylinderGeometry(0.13, 0.13, 13.4, 6).rotateX(Math.PI / 2).translate(s * 0.95, -0.35, -0.2), steel);
    }
    // One container for every sixth of the hold in use. Empty cradles stay visible.
    const liveries = [0xe07a45, 0x62a9b5, 0xdcc56c, 0x86ab7a, 0xb87870, 0x8296c0];
    for (let i = 0; i < CONTAINERS; i++) {
      const side = i % 2 ? 1 : -1, z = -4.6 + Math.floor(i / 2) * 4.3;
      box(1.9, 0.14, 0.2, side * 1.75, -0.95, z - 1.4, steel);
      box(1.9, 0.14, 0.2, side * 1.75, -0.95, z + 1.4, steel);
      const crate = new THREE.Group();
      const m = material(liveries[i], 0.7, 0.1);
      add(new THREE.BoxGeometry(2.1, 2.1, 3.9), m, crate);
      for (const e of [-1.85, 0, 1.85]) add(new THREE.BoxGeometry(2.22, 2.22, 0.18).translate(0, 0, e), dark, crate);
      mergeParts(crate);
      crate.position.set(side * 2.05, 0.2, z);
      this.group.add(crate);
      this.containers.push(crate);
    }

    // Engine block, with intakes, main nozzles and outriggers on raked pylons.
    loft([section(2.0, 1.2, 7, 0.2), section(3.7, 1.75, 8.6, 0.2), section(3.9, 1.85, 11.6, 0.2), section(3.3, 1.5, 13, 0.15)], paint);
    box(3.4, 0.3, 3.2, 0, 2.1, 10, dark);
    box(1.1, 0.5, 1.8, 0, 2.4, 10.2, trim);
    for (const s of [-1, 1]) {
      box(1.0, 1.1, 0.4, s * 2.7, 0.45, 8.0, black);
      const pylon = add(new Hull().loft([
        [[s * 3.5, 0.75, 8], [s * 3.5, 0.75, 12], [s * 3.5, 0.15, 12], [s * 3.5, 0.15, 7.6]],
        [[s * 7.6, 0.75, 6.4], [s * 7.6, 0.75, 9.4], [s * 7.6, 0.35, 9.4], [s * 7.6, 0.35, 6.2]],
      ]).build(), paint);
      pylon.castShadow = true;
      add(new THREE.BoxGeometry(2.6, 0.08, 0.5).translate(s * 5.6, 0.8, 8.2), trim);
      // Outrigger engine: long, thin and unmistakable in outline.
      add(new THREE.CylinderGeometry(0.62, 1.05, 2.2, 10).rotateX(-Math.PI / 2).translate(s * 8.2, 0.5, 1.6), dark);
      add(new THREE.CylinderGeometry(1.08, 1.08, 7.6, 10).rotateX(-Math.PI / 2).translate(s * 8.2, 0.5, 6.5), paint);
      add(new THREE.CylinderGeometry(1.16, 1.16, 0.5, 10).rotateX(-Math.PI / 2).translate(s * 8.2, 0.5, 4.2), trim);
      add(new THREE.CylinderGeometry(1.0, 0.8, 2.4, 10).rotateX(Math.PI / 2).translate(s * 8.2, 0.5, 11.4), dark);
      // Radiators rake up and back from the engine block.
      const radiator = add(new Hull().loft([
        [[s * 2.3, 1.9, 8.4], [s * 2.42, 1.9, 8.4], [s * 2.42, 1.9, 12.6], [s * 2.3, 1.9, 12.6]],
        [[s * 5.2, 6.6, 11.6], [s * 5.27, 6.6, 11.6], [s * 5.27, 6.6, 15.4], [s * 5.2, 6.6, 15.4]],
      ]).build(), this.radiators);
      radiator.castShadow = true;
      for (let i = 0; i < 5; i++) {
        const t = 0.12 + i * 0.19;
        box(0.26, 0.1, 4.1, s * (2.36 + 2.88 * t), 1.9 + 4.7 * t, 10.5 + 3.0 * t, steel);
      }
    }
    // Dish and masts.
    add(new THREE.SphereGeometry(0.85, 14, 6, 0, Math.PI * 2, 0, 0.9).rotateX(-0.7).translate(0, 1.9, -7.6), steel);
    box(0.07, 2.2, 0.07, 1.2, 2.7, -9.4, steel);
    box(0.07, 1.5, 0.07, 0.9, 2.4, -9.0, steel);

    // Lights: cabin windows, navigation lights, strobes and landing lamps.
    const lamp = (color: number, x: number, y: number, z: number, size: number, glow: number) => {
      const holder = new THREE.Group();
      holder.add(new THREE.Mesh(new THREE.SphereGeometry(size, 8, 6), lit(color, 3)));
      const halo = glowSprite(color, 0.55);
      halo.scale.setScalar(glow);
      holder.add(halo);
      holder.position.set(x, y, z);
      this.group.add(holder);
      return holder;
    };
    lamp(0xff3b30, -9.35, 0.5, 5.5, 0.13, 1.7);
    lamp(0x3dff88, 9.35, 0.5, 5.5, 0.13, 1.7);
    lamp(0xfff2d8, -1.55, -1.25, -16.5, 0.14, 1.4);
    lamp(0xfff2d8, 1.55, -1.25, -16.5, 0.14, 1.4);
    this.strobes.push(lamp(0xffffff, -5.25, 6.7, 15.3, 0.14, 3.4), lamp(0xffffff, 5.25, 6.7, 15.3, 0.14, 3.4), lamp(0xffffff, 0, -1.7, 9, 0.14, 3));
    const windows = lit(0xffdca0, 1.8);
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
      const w = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.22, 0.42), windows);
      w.position.set(s * 2.77, 0.3, -12 + i * 0.85);
      this.group.add(w);
    }

    this.nozzles = new THREE.MeshBasicMaterial({ color: 0x112027 });
    const cone = new THREE.CylinderGeometry(0.1, 1, 1, 24, 10, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
    const newPlume = () => new THREE.Mesh(cone, new THREE.ShaderMaterial({
      uniforms: { uLevel: { value: 0 }, uTime: { value: 0 } },
      vertexShader: 'varying vec3 vP; varying float vRim; void main() { vP = position; vec4 v = modelViewMatrix * vec4(position, 1.0); vRim = abs(dot(normalize(normalMatrix * normal), normalize(-v.xyz))); gl_Position = projectionMatrix * v; }',
      fragmentShader: /* glsl */ `
        varying vec3 vP; varying float vRim; uniform float uLevel, uTime;
        void main() {
          float along = vP.z; // 0 at the nozzle, 1 at the tip
          float flicker = 0.93 + 0.07 * sin(uTime * 67.0 + along * 17.0);
          // Standing shock diamonds, strongest near the nozzle.
          float diamonds = 1.0 + 0.7 * exp(-along * 3.5) * pow(0.5 + 0.5 * cos(along * 42.0), 3.0);
          float a = pow(1.0 - along, 1.5) * pow(vRim, 1.3) * flicker * diamonds * min(uLevel, 1.6);
          vec3 c = mix(vec3(0.20, 0.44, 1.0), vec3(0.86, 0.95, 1.0), pow(1.0 - along, 3.0) * vRim);
          gl_FragColor = vec4(c * a * 2.3, 1.0);
        }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    for (const [x, y, r, strength] of ENGINES) {
      const z = strength === 1 ? NOZZLE_Z : 13.4;
      add(new THREE.CylinderGeometry(r * 1.12, r * 0.75, 1.9, 20, 1, true).rotateX(Math.PI / 2).translate(x, y, z - 0.7), steel);
      add(new THREE.TorusGeometry(r * 1.12, 0.09, 6, 20).translate(x, y, z + 0.25), dark);
      const fire = new THREE.Mesh(new THREE.CircleGeometry(r * 0.86, 20), this.nozzles);
      fire.position.set(x, y, z - 0.9);
      this.group.add(fire);
      const plume = newPlume();
      plume.position.set(x, y, z);
      plume.scale.set(r, r, 1);
      this.group.add(plume);
      this.plumes.push({ mesh: plume, strength: r });
      const flare = glowSprite(0x8fc4ff, 1);
      flare.position.set(x, y, z + 0.6);
      this.group.add(flare);
      this.flares.push(flare);
    }
    for (const [x, y, r, z] of RETROS) {
      add(new THREE.CylinderGeometry(r * 0.75, r * 1.1, 0.9, 14, 1, true).rotateX(Math.PI / 2).translate(x, y, z - 0.1), steel);
      const fire = new THREE.Mesh(new THREE.CircleGeometry(r * 0.8, 14).rotateY(Math.PI), this.retroNozzles);
      fire.position.set(x, y, z + 0.2);
      this.group.add(fire);
      const plume = newPlume();
      plume.rotation.y = Math.PI;
      plume.position.set(x, y, z - 0.5);
      plume.scale.set(r, r, 1);
      this.group.add(plume);
      this.retroPlumes.push({ mesh: plume, strength: r });
      const flare = glowSprite(0x8fc4ff, 1);
      flare.position.set(x, y, z - 0.8);
      this.group.add(flare);
      this.retroFlares.push(flare);
    }
    mergeParts(this.group);
    this.engineLight.position.set(0, 1.5, 17);
    this.group.add(this.engineLight);

    // Attitude jets: which ones fire follows from the way the ship is turning.
    const jet = (x: number, y: number, z: number, fires: (w: THREE.Vector3) => number) => {
      const sprite = glowSprite(0xdcecff, 0.8);
      sprite.position.set(x, y, z);
      this.group.add(sprite);
      this.jets.push({ sprite, fires });
    };
    jet(0, -1.6, -15.5, (w) => w.x); jet(0, 0.9, -16.4, (w) => -w.x);
    jet(0, 2.5, 12.6, (w) => w.x); jet(0, -1.9, 12.6, (w) => -w.x);
    jet(2.6, -0.5, -15, (w) => w.y); jet(-2.6, -0.5, -15, (w) => -w.y);
    jet(8.2, -0.8, 6.5, (w) => w.z); jet(-8.2, 1.8, 6.5, (w) => w.z);
    jet(8.2, 1.8, 6.5, (w) => -w.z); jet(-8.2, -0.8, 6.5, (w) => -w.z);
  }

  /** `thrust` is 1 at full power; `push` is the change of turn rate, which is what jets cause. */
  update(thrust: number, push: THREE.Vector3, cargoShare: number, seconds: number, dt: number): void {
    this.level += (Math.max(0, thrust) - this.level) * (1 - Math.exp(-dt * 7));
    this.retro += (Math.max(0, -thrust) - this.retro) * (1 - Math.exp(-dt * 7));
    const { level, retro } = this;
    for (const [plumes, power] of [[this.plumes, level], [this.retroPlumes, retro]] as const) for (const { mesh, strength } of plumes) {
      mesh.visible = power > 0.01;
      mesh.scale.z = (3 + power * 11) * strength;
      mesh.material.uniforms.uLevel.value = power;
      mesh.material.uniforms.uTime.value = seconds;
    }
    // Engines idle with a dull glow, so the ship never looks switched off.
    this.flares.forEach((f, i) => {
      f.scale.setScalar(ENGINES[i][2] * (1.6 + 5.5 * Math.min(level, 1.5)));
      f.material.opacity = 0.16 + 0.75 * Math.min(1, level);
    });
    this.retroFlares.forEach((f, i) => {
      f.visible = retro > 0.01;
      f.scale.setScalar(RETROS[i][2] * (1.6 + 5.5 * Math.min(retro, 1.5)));
      f.material.opacity = 0.8 * Math.min(1, retro);
    });
    const hot = new THREE.Color(2.6, 3.1, 4);
    this.nozzles.color.setRGB(0.10, 0.17, 0.30).lerp(hot, Math.min(1, level * 1.4));
    this.retroNozzles.color.setRGB(0.07, 0.12, 0.17).lerp(hot, Math.min(1, retro * 1.4));
    this.engineLight.intensity = level * 60;
    const heat = this.radiators.emissiveIntensity;
    this.radiators.emissiveIntensity = heat + (Math.min(1, level + retro) * 0.3 - heat) * (1 - Math.exp(-dt * 0.5));
    for (const { sprite, fires } of this.jets) {
      const f = Math.min(1, Math.max(0, fires(push)));
      sprite.visible = f > 0.05;
      sprite.scale.setScalar(0.8 + 2.4 * f);
    }
    const crates = Math.ceil(cargoShare * CONTAINERS - 1e-6);
    this.containers.forEach((c, i) => { c.visible = i < crates; });
    const beat = seconds % 1.5;
    this.strobes.forEach((s, i) => { s.visible = beat > i * 0.12 && beat < i * 0.12 + 0.07; });
  }
}

let glowMap: THREE.CanvasTexture | null = null;
/** A soft additive spot, for lamps, flares and jets. */
export function glowSprite(color: number, opacity: number): THREE.Sprite {
  if (!glowMap) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const c = canvas.getContext('2d')!;
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, '#fff'); g.addColorStop(0.18, 'rgba(255,255,255,0.6)'); g.addColorStop(0.5, 'rgba(255,255,255,0.12)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
    glowMap = new THREE.CanvasTexture(canvas);
  }
  return new THREE.Sprite(new THREE.SpriteMaterial({ map: glowMap, color, opacity, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
}

const DUST = 700;
const DUST_BOX = 400;

/** Specks that stream past, so that speed can be felt. Accelerated time draws them out into streaks. */
export class DustView {
  readonly mesh: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  private readonly seeds: THREE.Vector3[] = [];
  private readonly drift = new THREE.Vector3();
  private readonly positions = new Float32Array(DUST * 6);
  private readonly colors = new Float32Array(DUST * 6);
  private rush = 0;

  constructor() {
    for (let i = 0; i < DUST; i++) {
      this.seeds.push(new THREE.Vector3(Math.random(), Math.random(), Math.random()).multiplyScalar(DUST_BOX));
      // Bright at the leading end, fading to nothing behind.
      const tint = 0.6 + Math.random() * 0.4;
      this.colors.set([tint * 0.75, tint * 0.88, tint, 0, 0, 0], i * 6);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    this.mesh = new THREE.LineSegments(g, new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.mesh.frustumCulled = false;
  }

  /** Real speeds would be a blur, so the drawn speed grows with the logarithm of the true one. */
  update(direction: THREE.Vector3, speed: number, warp: number, dt: number): void {
    this.mesh.visible = speed > 0.01;
    if (!this.mesh.visible) return;
    const target = Math.log10(warp) * Math.min(1, speed / 3);
    this.rush += (target - this.rush) * (1 - Math.exp(-dt * 3));
    const pace = 22 * Math.log10(1 + speed * 12) + 75 * this.rush;
    this.drift.addScaledVector(direction, pace * dt);
    const streak = 0.4 + pace * 0.1 + 26 * this.rush ** 1.4;
    const count = Math.round(DUST * Math.min(1, 0.4 + this.rush * 0.3));
    this.mesh.geometry.setDrawRange(0, count * 2);
    const wrap = (n: number) => (((n % DUST_BOX) + DUST_BOX) % DUST_BOX) - DUST_BOX / 2;
    for (let i = 0; i < count; i++) {
      const s = this.seeds[i];
      const x = wrap(s.x - this.drift.x), y = wrap(s.y - this.drift.y), z = wrap(s.z - this.drift.z);
      this.positions.set([x, y, z, x + direction.x * streak, y + direction.y * streak, z + direction.z * streak], i * 6);
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.material.opacity = Math.min(0.9, 0.16 + Math.min(speed, 2) * 0.12 + this.rush * 0.16);
  }
}
