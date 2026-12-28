import * as THREE from 'three';
import { atlas } from './ships/atlas';
import { type Blueprint, Hull, type Yard, mergeParts } from './ships/kit';
import { packhorse } from './ships/packhorse';
import { pathfinder } from './ships/pathfinder';
import { sentinel } from './ships/sentinel';
import { swallow } from './ships/swallow';
import { wayfarer } from './ships/wayfarer';
import { type Finish, Surroundings, lit, weathered } from './weather';
import { cutout, cutoutMap } from './cutouts';
import { plating, wrapPanels } from './plating';
import { shades } from './ContactShade';
import type { Particles } from './Particles';

export const BLUEPRINTS: Record<string, Blueprint> = { wayfarer, swallow, pathfinder, packhorse, sentinel, atlas };

/** From the middle of the ship down to the ground it stands on, in metres; the same as `LEGS` in the simulation. */
const SOLES = 7.8;

type Plume = { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; strength: number };

/** A ship seen from outside: what its blueprint builds, with lights, flames and cargo that follow the game. */
export class ShipView {
  readonly group = new THREE.Group();
  readonly plan: Blueprint;
  private readonly plumes: Plume[] = [];
  private readonly flares: THREE.Sprite[] = [];
  private readonly retroPlumes: Plume[] = [];
  private readonly retroFlares: THREE.Sprite[] = [];
  private readonly nozzles = new THREE.MeshBasicMaterial({ color: 0x112027 });
  private readonly retroNozzles = new THREE.MeshBasicMaterial({ color: 0x112027 });
  private readonly jets: { sprite: THREE.Sprite; out: THREE.Vector3; fires: (w: THREE.Vector3) => number; power: number }[] = [];
  private readonly containers: THREE.Object3D[] = [];
  private readonly strobes: THREE.Object3D[] = [];
  private readonly gear = new THREE.Group();
  private down = 0;
  /** How hot the main engines, the front thrusters and the radiators are, 0 to 1. */
  private readonly heat = { engines: { value: 0 }, retros: { value: 0 }, radiators: { value: 0 } };
  private readonly engineLight = new THREE.PointLight(0x7fb8ff, 0, 40, 1.6);
  private readonly materials: THREE.Material[] = [];
  private level = 0;
  private retro = 0;
  /** What the hull reflects. */
  readonly around = new Surroundings();

  /** With a `livery` it is somebody else's: painted that way, and without the lamp that lights the pilot's own hull. */
  constructor(readonly id: string, livery: { paint: number; trim: number } | null = null) {
    const plan = this.plan = BLUEPRINTS[id] ?? wayfarer;
    const { map, bump } = plating();
    const own = <M extends THREE.Material>(m: M): M => { this.materials.push(m); return m; };
    const material = (color: number, roughness: number, metalness: number, panels = true, finish: Finish = { grime: 0.45, mirror: 0.03, burns: true }) => own(weathered(new THREE.MeshStandardMaterial({
      color, roughness, metalness, side: THREE.DoubleSide, flatShading: true,
      ...(panels && { map, bumpMap: bump, bumpScale: 1.2 }),
    }), this.around, finish));
    const dark = material(0x86919a, 0.62, 0.3, true, { grime: 0.45, mirror: 0.03, burns: true, chips: 0.35 }), steel = material(0x8d979d, 0.42, 0.6, false);
    const radiator = material(0x3a434a, 0.5, 0.3, false, { grime: 0.2, pipes: this.heat.radiators });
    const bells = material(0xa9adb0, 0.36, 0.8, false, { grime: 0.25, mirror: 0.05, bell: this.heat.engines }), retroBells = material(0xa9adb0, 0.36, 0.8, false, { grime: 0.25, mirror: 0.05, bell: this.heat.retros });
    const painted: Finish = { grime: 0.45, mirror: 0.03, burns: true, chips: 0.5 };
    const add = (geometry: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = this.group) => {
      const mesh = new THREE.Mesh(wrapPanels(geometry), m);
      mesh.castShadow = mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    // The sheet of plates covers 8 metres and a pane of grating a little over one.
    const grating = own(weathered(cutout('grate', 0x79838a), this.around, { grime: 0.45 }));
    grating.alphaMap = fineGrate();
    const yard: Yard = {
      grating,
      paint: material(livery?.paint ?? plan.paint, 0.55, 0.05, true, { ...painted, tiles: true }), dark, trim: material(livery?.trim ?? plan.trim, 0.6, 0.05, true, painted), steel, black: material(0x20262a, 0.8, 0.2, false),
      glass: own(weathered(new THREE.MeshStandardMaterial({ color: 0x1f5063, roughness: 0.12, metalness: 0.25, emissive: 0x0b2a36, emissiveIntensity: 0.7, side: THREE.DoubleSide, flatShading: true }), this.around, { grime: 0.05, mirror: 0.16 })),
      radiator, foil: material(0xe0a860, 0.42, 0.85, false, { grime: 0.12, mirror: 0.04, rough: 1, foil: true, burns: true }),
      add: (g, m) => add(g, m),
      box: (w, h, l, x, y, z, m) => add(new THREE.BoxGeometry(w, h, l).translate(x, y, z), m),
      loft: (sections, m) => add(new Hull().loft(sections).build(), m),
      tube: (x, y, z1, z2, r1, r2, m, sides = 12) => add(new THREE.CylinderGeometry(r2, r1, z2 - z1, sides).rotateX(Math.PI / 2).translate(x, y, (z1 + z2) / 2), m),
    };
    plan.build(yard);

    const liveries = [0xe07a45, 0x62a9b5, 0xdcc56c, 0x86ab7a, 0xb87870, 0x8296c0].map((color) => material(color, 0.7, 0.1));
    plan.crates.forEach(({ at, size: [w, h, l] }, i) => {
      const crate = new THREE.Group();
      add(new THREE.BoxGeometry(w, h, l), liveries[(i * 5 + Math.floor(i / 6)) % 6], crate);
      for (const e of [-1, 0, 1]) add(new THREE.BoxGeometry(w * 1.05, h * 1.05, 0.18).translate(0, 0, e * (l / 2 - 0.1)), dark, crate);
      mergeParts(crate);
      crate.position.set(...at);
      this.group.add(crate);
      this.containers.push(crate);
    });

    // Lights: cabin windows, navigation lights, strobes and landing lamps.
    const lamp = (color: number, [x, y, z]: [number, number, number], glow: number) => {
      const holder = new THREE.Group();
      holder.add(new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), own(lit(color, 3))));
      const halo = glowSprite(color, 0.55);
      halo.scale.setScalar(glow);
      holder.add(halo);
      holder.position.set(x, y, z);
      this.group.add(holder);
      return holder;
    };
    const { side, nose, strobes, windows } = plan.lights;
    const port = (p: [number, number, number]): [number, number, number] => [-p[0], p[1], p[2]];
    lamp(0xff3b30, port(side), 1.7); lamp(0x3dff88, side, 1.7);
    lamp(0xfff2d8, port(nose), 1.4); lamp(0xfff2d8, nose, 1.4);
    this.strobes = strobes.map((at) => lamp(0xffffff, at, 3.2));
    const warm = own(lit(0xffdca0, 1.8));
    for (const at of windows) for (const p of [at, port(at)]) {
      const w = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.22, 0.42), warm);
      w.position.set(...p);
      this.group.add(w);
    }

    const cone = new THREE.CylinderGeometry(0.1, 1, 1, 24, 10, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
    const newPlume = () => new THREE.Mesh(cone, own(new THREE.ShaderMaterial({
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
    })));
    const nozzle = (x: number, y: number, z: number, r: number, back: 1 | -1) => {
      const fire = new THREE.Mesh(new THREE.CircleGeometry(r * 0.86, 20).rotateY(back > 0 ? 0 : Math.PI), back > 0 ? this.nozzles : this.retroNozzles);
      fire.position.set(x, y, back > 0 ? z - 0.9 : z + 0.2);
      const mesh = newPlume();
      if (back < 0) mesh.rotation.y = Math.PI;
      mesh.position.set(x, y, back > 0 ? z : z - 0.5);
      mesh.scale.set(r, r, 1);
      const flare = glowSprite(0x8fc4ff, 1);
      flare.position.set(x, y, back > 0 ? z + 0.6 : z - 0.8);
      this.group.add(fire, mesh, flare);
      (back > 0 ? this.plumes : this.retroPlumes).push({ mesh, strength: r });
      (back > 0 ? this.flares : this.retroFlares).push(flare);
    };
    /** Marks how far down a bell each corner is, for its colours. */
    const bell = (g: THREE.BufferGeometry, m: THREE.Material, throat: number, mouth: number) => {
      const { geometry } = add(g, m), p = geometry.attributes.position;
      geometry.setAttribute('along', new THREE.Float32BufferAttribute(Array.from({ length: p.count }, (_, i) => (p.getZ(i) - throat) / (mouth - throat)), 1));
    };
    for (const [x, y, z, r] of plan.engines) {
      bell(new THREE.CylinderGeometry(r * 1.12, r * 0.75, 1.9, 20, 1, true).rotateX(Math.PI / 2).translate(x, y, z - 0.7), bells, z - 1.65, z + 0.25);
      add(new THREE.TorusGeometry(r * 1.12, 0.09, 6, 20).translate(x, y, z + 0.25), dark);
      nozzle(x, y, z, r, 1);
    }
    for (const [x, y, z, r] of plan.retros) {
      bell(new THREE.CylinderGeometry(r * 0.75, r * 1.1, 0.9, 14, 1, true).rotateX(Math.PI / 2).translate(x, y, z - 0.1), retroBells, z + 0.35, z - 0.55);
      nozzle(x, y, z, r, -1);
    }
    mergeParts(this.group);
    // Landing legs, folded away in flight. Each is a strut with a foot, drawn full length and shortened to fold.
    for (const [x, y, z] of plan.legs) for (const s of x ? [-1, 1] : [1]) {
      const leg = new THREE.Group(), long = SOLES + y;
      add(new THREE.CylinderGeometry(0.2, 0.26, long, 8).translate(0, -long / 2, 0), steel, leg);
      add(new THREE.CylinderGeometry(0.34, 0.34, long * 0.45, 8).translate(0, -long * 0.22, 0), dark, leg);
      add(new THREE.CylinderGeometry(0.75, 0.95, 0.24, 10).translate(0, -long + 0.12, 0), dark, leg);
      const brace = add(new THREE.CylinderGeometry(0.11, 0.11, long * 0.85, 6), steel, leg);
      brace.position.set(0, -long * 0.36, z < 0 ? 0.8 : -0.8); brace.rotation.x = z < 0 ? 0.36 : -0.36;
      leg.position.set(x * s, y, z);
      mergeParts(leg);
      this.gear.add(leg);
    }
    this.group.add(this.gear);
    shades(this.group);
    this.engineLight.position.set(0, 1.5, plan.engines[0][2] + 3);
    if (!livery) this.group.add(this.engineLight);

    // Attitude jets: which ones fire follows from the way the ship is turning.
    const jet = (x: number, y: number, z: number, out: [number, number, number], fires: (w: THREE.Vector3) => number) => {
      const sprite = glowSprite(0xdcecff, 0.8);
      sprite.position.set(x, y, z);
      this.group.add(sprite);
      this.jets.push({ sprite, out: new THREE.Vector3(...out), fires, power: 0 });
    };
    const { nose: front, tail, side: wing } = plan.jets;
    jet(0, front[1] - 1.1, front[2], [0, -1, 0], (w) => w.x); jet(0, front[1] + 1.4, front[2] - 0.9, [0, 1, 0], (w) => -w.x);
    jet(0, tail[1] + 2.2, tail[2], [0, 1, 0], (w) => w.x); jet(0, tail[1] - 2.2, tail[2], [0, -1, 0], (w) => -w.x);
    jet(front[0], front[1], front[2], [1, 0, 0], (w) => w.y); jet(-front[0], front[1], front[2], [-1, 0, 0], (w) => -w.y);
    for (const s of [1, -1]) for (const u of [1, -1]) jet(wing[0] * s, wing[1] + u * 1.3, wing[2], [0, u, 0], (w) => -w.z * s * u);
  }

  /** `thrust` is 1 at full power; `push` is the change of turn rate, which is what jets cause. */
  update(thrust: number, push: THREE.Vector3, cargoShare: number, landing: boolean, seconds: number, dt: number): void {
    this.down += Math.max(-dt / 2, Math.min(dt / 2, Number(landing) - this.down));
    this.gear.visible = this.down > 0;
    for (const leg of this.gear.children) leg.scale.y = Math.max(0.01, this.down);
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
      f.scale.setScalar(this.plan.engines[i][3] * (1.6 + 5.5 * Math.min(level, 1.5)));
      f.material.opacity = 0.16 + 0.75 * Math.min(1, level);
    });
    this.retroFlares.forEach((f, i) => {
      f.visible = retro > 0.01;
      f.scale.setScalar(this.plan.retros[i][3] * (1.6 + 5.5 * Math.min(retro, 1.5)));
      f.material.opacity = 0.8 * Math.min(1, retro);
    });
    const hot = new THREE.Color(2.6, 3.1, 4);
    this.nozzles.color.setRGB(0.10, 0.17, 0.30).lerp(hot, Math.min(1, level * 1.4));
    this.retroNozzles.color.setRGB(0.07, 0.12, 0.17).lerp(hot, Math.min(1, retro * 1.4));
    this.engineLight.intensity = level * 60;
    // Metal heats up faster than it cools, and the radiators follow last.
    const { engines, retros, radiators } = this.heat;
    for (const [part, goal, up, down] of [[engines, Math.min(1, level), 0.9, 0.22], [retros, Math.min(1, retro), 0.9, 0.22], [radiators, Math.min(1, level + retro), 0.25, 0.09]] as const) {
      part.value += (goal - part.value) * (1 - Math.exp(-dt * (goal > part.value ? up : down)));
    }
    for (const jet of this.jets) {
      const { sprite } = jet, f = jet.power = Math.min(1, Math.max(0, jet.fires(push)));
      sprite.visible = f > 0.05;
      sprite.scale.setScalar(0.6 + 1.2 * f);
    }
    const crates = Math.ceil(cargoShare * this.containers.length - 1e-6);
    this.containers.forEach((c, i) => { c.visible = i < crates; });
    const beat = seconds % 1.5;
    this.strobes.forEach((s, i) => { s.visible = beat > i * 0.12 && beat < i * 0.12 + 0.07; });
  }

  /**
   * What the ship lets go of: glowing gas from its engines, puffs from its jets, and leaks and sparks once the hull is badly hurt.
   * `at` and `way` are its place and speed against the pilot's ship, in metres.
   */
  shed(into: Particles, at: THREE.Vector3, way: THREE.Vector3, hull: number, dt: number): void {
    const turn = this.group.quaternion, place = new THREE.Vector3(), out = new THREE.Vector3();
    const from = (x: number, y: number, z: number, dx: number, dy: number, dz: number, fast: number) => { place.set(x, y, z).applyQuaternion(turn).add(at); out.set(dx, dy, dz).applyQuaternion(turn).multiplyScalar(fast).add(way); };
    for (const [nozzles, power, back] of [[this.plan.engines, this.level, 1], [this.plan.retros, this.retro, -1]] as const) if (power > 0.05) for (const [x, y, z, r] of nozzles) {
      from(x, y, z + back * r * 2, 0, 0, back, 55 + 45 * power);
      into.emit('exhaust', { at: place, way: out, count: 75 * dt * Math.min(1.5, power), size: r * 0.5, round: r * 0.7, fling: 3 + 3 * r, life: 0.6 + 0.6 * power });
    }
    this.jets.forEach(({ sprite: { position: p }, out: d, power }) => {
      if (power < 0.05) return;
      from(p.x, p.y, p.z, d.x, d.y, d.z, 24);
      into.emit('gas', { at: place, way: out, count: 130 * dt * power, size: 0.4, round: 0.15, fling: 4 });
    });
    const hurt = Math.max(0, (45 - hull) / 45);
    if (hurt) for (const i of [2, 7]) {
      const { sprite: { position: p }, out: d } = this.jets[i];
      from(p.x, p.y, p.z, d.x * 0.8, d.y * 0.8, 0.6, 9);
      into.emit('gas', { at: place, way: out, count: 55 * dt * hurt, size: 0.5, round: 0.2, fling: 2.5, life: 2.4 });
      if (Math.random() < dt * 1.6 * hurt) into.emit('spark', { at: place, way: out, count: 14, size: 0.07, round: 0.2, fling: 16, life: 0.6 });
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    for (const m of this.materials) m.dispose();
  }
}

let grate: THREE.Texture | null = null;
function fineGrate(): THREE.Texture {
  if (!grate) { grate = cutoutMap('grate').clone(); grate.repeat.set(7, 7); }
  return grate;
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
