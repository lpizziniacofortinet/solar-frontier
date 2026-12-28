import * as THREE from 'three';
import { rocksRound, inBelt } from '../sim/Asteroids';
import { hash, pick } from '../sim/random';
import { FURTHEST } from '../sim/RockShape';
import type { Burst, FleetDesk, Shot } from '../core/FleetDesk';
import type { Snapshot } from '../core/Simulation';
import { commodity } from '../data/commodities';
import { type Vec3, add, addScaled, length, sub } from '../sim/math';
import { specOf } from '../sim/Spacecraft';
import { type Craft, YOU } from '../sim/Traffic';
import { WreckView } from './WreckView';
import { BLUEPRINTS, ShipView, glowSprite } from './ShipView';
import type { Particles } from './Particles';

/** Ships closer than this are drawn as models, and only so many of them; the rest are lights. */
const MODEL = 16, MODELS = 6, WRECKS = 3;
/** Closer than this they are seen to leave gas and sparks behind, km. A broken ship burns for so many seconds. */
const SHED = 4, BURNS = 11;
/** The share of asteroids that an old wreck drifts beside. */
const OLD = 0.07;
const v3 = (v: Vec3) => new THREE.Vector3(v.x, v.y, v.z);
const LIVERY: Record<string, { paint: number; trim: number } | undefined> = {
  patrol: { paint: 0xe4ebf0, trim: 0x2f6fc4 }, pirate: { paint: 0x5a4a48, trim: 0xb8281c }, wreck: { paint: 0x8b8781, trim: 0x7a4a38 },
};
const TRADERS = [0xd9d5c8, 0xb9c4c0, 0xc9b38c, 0x9fb0c4, 0xc7a59a];
const LAMP: Record<string, number> = { trader: 0xffe2b4, patrol: 0x8fc0ff, pirate: 0xff7a5a, pod: 0xffb547, wreck: 0xff5040 };

/** Everything to do with other ships in space: the ships, their fire, missiles and what is left of them. */
export class CraftView {
  readonly group = new THREE.Group();
  /** How hard the pilot's own ship was just hit, 0 to 1. It dies away by itself. */
  jolt = 0;
  /** km to the nearest other ship that is drawn as a model, and where it is from the viewer. */
  nearest = Infinity;
  closest: THREE.Vector3 | null = null;
  private readonly models = new Map<string, ShipView>();
  /** Ships in pieces: those just shot down, those whose crews wait for help, and old ones beside asteroids. */
  private readonly wrecks = new Map<string, WreckView>();
  private readonly pods = new Map<string, THREE.Mesh>();
  private readonly lights = new Map<string, THREE.Sprite>();
  private readonly bolts: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>[] = [];
  private readonly flames: THREE.Sprite[] = [];
  private readonly shells: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>[] = [];
  private readonly blasts: Blast[] = [];
  private readonly crate = new THREE.BoxGeometry(3.2, 3.2, 5).applyMatrix4(new THREE.Matrix4().makeScale(0.001, 0.001, 0.001));
  private readonly crateSkin = new THREE.MeshStandardMaterial({ color: 0xd08a3c, roughness: 0.6, metalness: 0.2 });
  private readonly rod: THREE.CylinderGeometry;
  private hit = new Set<Burst>();

  constructor() {
    // Unlit where it leaves the ship, so that it does not fill the windshield.
    this.rod = new THREE.CylinderGeometry(1, 0.3, 1, 8, 10, true).translate(0, 0.5, 0);
    const y = this.rod.attributes.position, shade: number[] = [];
    for (let i = 0; i < y.count; i++) { const s = Math.min(1, 0.15 + y.getY(i) * 5); shade.push(s, s, s); }
    this.rod.setAttribute('color', new THREE.Float32BufferAttribute(shade, 3));
  }

  /** `far` takes the sparks and fire of others, and `close` those of the pilot's own ship. `span` is the seconds of the game since the last frame. */
  update(fleet: FleetDesk, own: { position: Vec3; velocity: Vec3 }, frame: Snapshot, eye: Vec3, pixels: number, sunSeen: number, seconds: number, dt: number, air: { far: Particles; close: Particles; span: number }): void {
    const metres = (p: Vec3, v: Vec3) => v3(addScaled(sub(p, own.position), sub(v, own.velocity), -frame.lag)).multiplyScalar(1000), pace = (v: Vec3) => v3(sub(v, own.velocity)).multiplyScalar(1000);
    // Everything is placed from the pilot's ship, so that both are drawn at the same moment between two ticks.
    const at = (p: Vec3, v: Vec3) => sub(add(frame.shipPosition, addScaled(sub(p, own.position), sub(v, own.velocity), -frame.lag)), eye);
    const all = fleet.all.map((c) => { const p = at(c.ship.position, c.ship.velocity); return { c, p, d: length(p) }; }).sort((a, b) => a.d - b.d);
    const sun = v3(frame.shipPosition).normalize().negate();

    const first = all.find(({ c }) => c.kind !== 'pod');
    this.nearest = first && first.d < MODEL ? first.d : Infinity;
    this.closest = first ? v3(first.p) : null;
    const near = new Set(all.filter(({ c, d }) => c.kind !== 'pod' && d < MODEL && c.kind !== 'wreck').slice(0, MODELS).map(({ c }) => c.id));
    for (const [id, m] of this.models) if (!near.has(id)) { m.dispose(); this.models.delete(id); }
    const ids = new Set(all.map(({ c }) => c.id));
    for (const [id, l] of this.lights) if (!ids.has(id)) { l.removeFromParent(); l.material.dispose(); this.lights.delete(id); }
    for (const [id, l] of this.pods) if (!ids.has(id)) { l.removeFromParent(); this.pods.delete(id); }

    this.ruins(fleet, all, at, frame, eye, sun, sunSeen, seconds);
    for (const { c, p, d } of all) {
      if (near.has(c.id)) {
        this.model(c, p, sun, sunSeen, seconds, dt);
        if (d < SHED && air.span) this.models.get(c.id)!.shed(air.far, metres(c.ship.position, c.ship.velocity), pace(c.ship.velocity), c.ship.hull, air.span);
      }
      // A short in the wiring of a wreck, now and then.
      if (c.kind === 'wreck' && d < SHED && Math.random() < air.span * 0.7) air.far.emit('spark', { at: metres(c.ship.position, c.ship.velocity), way: pace(c.ship.velocity), count: 16, size: 0.08, round: 9, fling: 14, life: 0.6 });
      if (c.kind === 'pod' && d < 12) {
        const pod = this.pods.get(c.id) ?? this.keep(this.pods, c.id, new THREE.Mesh(this.crate, this.crateSkin));
        pod.position.copy(v3(p));
        pod.quaternion.set(c.ship.attitude.x, c.ship.attitude.y, c.ship.attitude.z, c.ship.attitude.w);
      }
      const light = this.lights.get(c.id) ?? this.keep(this.lights, c.id, glowSprite(LAMP[c.kind], 1));
      const blink = c.kind === 'wreck' || c.kind === 'pod' ? (seconds % 1.4 < 0.2 ? 1 : 0.15) : c.kind === 'patrol' ? (seconds % 0.9 < 0.45 ? 1 : 0.5) : 0.85;
      light.position.copy(v3(p));
      // About the same few pixels at any distance, and gone once the ship itself can be seen.
      light.scale.setScalar((d * (c.kind === 'pod' ? 4 : 7 + 4 * Math.max(0, c.ship.thrust))) / pixels);
      light.material.opacity = blink * Math.min(1, Math.max(0, d - 0.8) / 2.5) * (d > 150 ? 0.6 : 1);
      light.visible = light.material.opacity > 0.02;
    }

    this.fire(fleet.shots, own.position, frame.shipPosition, eye, pixels);
    this.rockets(fleet, at, pixels, seconds);
    this.flashes(fleet.bursts, at, pixels, dt, (b) => {
      const into = b.on === YOU ? air.close : air.far, here = metres(b.position, b.velocity), way = pace(b.velocity);
      if (b.kind === 'ship') blowUp(into, here, way, b.size / 0.12);
      else spray(into, here, way, b.size / 0.012);
    });
    if (!air.span) return;
    for (const m of fleet.missiles) {
      const prey = pace((m.prey === YOU ? own : fleet.find(m.prey)?.ship ?? m).velocity);
      air.far.emit('trail', { at: metres(m.position, m.velocity), way: prey.lerp(pace(m.velocity), 0.3), count: 80 * air.span, size: 1.3, round: 0.4, fling: 2.5 });
    }
    // What is left of a ship burns on until its air is gone.
    for (const h of fleet.hulks) if (h.age < BURNS) {
      const left = (1 - h.age / BURNS) ** 2, here = metres(h.position, h.velocity), way = pace(h.velocity);
      air.far.emit('fire', { at: here, way, count: 26 * air.span * left, size: 2.2, round: 7, fling: 4 });
      air.far.emit('smoke', { at: here, way, count: 9 * air.span * left, size: 3, round: 7, fling: 5 });
      if (Math.random() < air.span * 2.5 * left) air.far.emit('spark', { at: here, way, count: 22, size: 0.1, round: 8, fling: 26 });
    }
  }

  private keep<T extends THREE.Object3D>(store: Map<string, T>, id: string, made: T): T {
    made.frustumCulled = false;
    store.set(id, made);
    this.group.add(made);
    return made;
  }

  private model(c: Craft, p: Vec3, sun: THREE.Vector3, sunSeen: number, seconds: number, dt: number): void {
    let m = this.models.get(c.id);
    if (!m || m.id !== c.ship.specId) {
      m?.dispose();
      const plan = BLUEPRINTS[c.ship.specId], shade = [...c.id].reduce((n, ch) => n + ch.charCodeAt(0), 0);
      m = new ShipView(c.ship.specId, LIVERY[c.kind] ?? { paint: TRADERS[shade % TRADERS.length], trim: plan.trim });
      m.group.scale.setScalar(0.001);
      this.models.set(c.id, m);
      this.group.add(m.group);
    }
    m.group.position.copy(v3(p));
    const q = c.ship.attitude, w = c.ship.angularVelocity;
    m.group.quaternion.set(q.x, q.y, q.z, q.w);
    const load = c.cargo ? c.cargo.tonnes / specOf(c.ship).cargo : 0;
    m.update(c.kind === 'wreck' ? 0 : c.ship.thrust, new THREE.Vector3(w.x, w.y, w.z).multiplyScalar(0.6), load, c.mood === 'lane' && c.ship.thrust === 0, seconds, dt);
    m.around.look(m.group.quaternion, v3(p).multiplyScalar(-1000), sun, new THREE.Vector3(0, -1, 0), 0, new THREE.Color(0, 0, 0), new THREE.Color(0.02, 0.025, 0.03).multiplyScalar(sunSeen));
  }

  /** One wreck is worked on in a frame at most. */
  private ruins(fleet: FleetDesk, all: { c: Craft; p: Vec3; d: number }[], at: (p: Vec3, v: Vec3) => Vec3, frame: Snapshot, eye: Vec3, sun: THREE.Vector3, sunSeen: number, seconds: number): void {
    const wanted: { id: string; specId: string; kind: string; p: Vec3; turn: THREE.Quaternion; spread: number; age: number; pieces: number }[] = [];
    const quat = (q: Craft['ship']['attitude']) => new THREE.Quaternion(q.x, q.y, q.z, q.w);
    for (const { c, p, d } of all) if (c.kind === 'wreck' && d < MODEL) wanted.push({ id: c.id, specId: c.ship.specId, kind: 'wreck', p, turn: quat(c.ship.attitude), spread: 3, age: seconds * 0.25, pieces: 3 });
    // Thrown apart at first, then drifting.
    for (const h of fleet.hulks) wanted.push({ id: h.id, specId: h.specId, kind: h.kind, p: at(h.position, h.velocity), turn: quat(h.attitude), spread: 14 * (1 - Math.exp(-h.age * 0.8)) + h.age * 0.9, age: 15 * (1 - Math.exp(-h.age)) + h.age, pieces: 4 });
    if (frame.eph.position.ceres && inBelt(eye)) for (const r of rocksRound(eye)) {
      if (Math.hypot(r.at.x - eye.x, r.at.y - eye.y, r.at.z - eye.z) > MODEL * 2 || hash(`${r.id}.old`) > OLD) continue;
      const a = hash(`${r.id}.way`) * 7, out = r.size * FURTHEST * 1.12 + 0.25;
      wanted.push({ id: `old.${r.id}`, specId: pick(Object.keys(BLUEPRINTS), `${r.id}.hulk`), kind: 'wreck', p: sub(add(r.at, { x: Math.cos(a) * out, y: 0.1, z: Math.sin(a) * out }), eye), turn: new THREE.Quaternion().setFromEuler(new THREE.Euler(a, a * 3, 0)), spread: 9, age: seconds * 0.2, pieces: 3 });
    }
    const near = wanted.map((w) => ({ ...w, d: length(w.p) })).filter((w) => w.d < MODEL).sort((a, b) => a.d - b.d).slice(0, WRECKS), ids = new Set(near.map((w) => w.id));
    for (const [id, w] of this.wrecks) if (!ids.has(id)) { w.dispose(); this.wrecks.delete(id); }
    let making = 1;
    for (const w of near) {
      let view = this.wrecks.get(w.id);
      if (!view) {
        const shade = [...w.id].reduce((n, ch) => n + ch.charCodeAt(0), 0);
        view = new WreckView(w.id, w.specId, LIVERY[w.kind] ?? { paint: TRADERS[shade % TRADERS.length], trim: BLUEPRINTS[w.specId].trim }, w.pieces);
        this.wrecks.set(w.id, view);
      }
      if (!view.group.parent) {
        if (making-- < 1 || !view.step(4)) continue;
        this.group.add(view.group);
      }
      view.group.position.copy(v3(w.p));
      view.group.quaternion.copy(w.turn);
      view.update(w.spread, w.age);
      view.around.look(view.group.quaternion, v3(w.p).multiplyScalar(-1000), sun, new THREE.Vector3(0, -1, 0), 0, new THREE.Color(0, 0, 0), new THREE.Color(0.02, 0.025, 0.03).multiplyScalar(sunSeen));
      if (w.d < this.nearest) { this.nearest = w.d; this.closest = v3(w.p); }
    }
  }

  private fire(shots: Shot[], own: Vec3, ship: Vec3, eye: Vec3, pixels: number): void {
    while (this.bolts.length < shots.length) {
      const b = new THREE.Mesh(this.rod, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      b.frustumCulled = false;
      this.bolts.push(b);
      this.group.add(b);
    }
    this.bolts.forEach((b, i) => {
      const s = shots[i];
      b.visible = !!s;
      if (!s) return;
      const place = (p: Vec3) => v3(sub(add(ship, sub(p, own)), eye)), from = place(s.from), along = place(s.to).sub(from), l = along.length();
      b.position.copy(from);
      b.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.divideScalar(l || 1));
      // At least a pixel and a half wide where it lands.
      const w = Math.max(s.beam ? 0.0009 : 0.0006, (l * (s.beam ? 1.1 : 0.8)) / pixels);
      b.scale.set(w, l, w);
      b.material.color.set(s.foe ? 0xff5a3a : s.beam ? 0x7ff0ff : 0x9dffb0).multiplyScalar(s.beam ? 1.6 : 2.2 * Math.min(1, s.left / 0.06));
    });
  }

  private rockets(fleet: FleetDesk, at: (p: Vec3, v: Vec3) => Vec3, pixels: number, seconds: number): void {
    // The flame of its motor. What trails behind it is gas.
    const TAIL = 2, need = fleet.missiles.length * TAIL;
    while (this.flames.length < need) { const f = glowSprite(0xffc890, 1); f.frustumCulled = false; this.flames.push(f); this.group.add(f); }
    this.flames.forEach((f, i) => {
      const m = fleet.missiles[Math.floor(i / TAIL)], k = i % TAIL;
      f.visible = !!m;
      if (!m) return;
      const back = Math.min(m.age, k * 0.05), p = at(addScaled(m.position, m.velocity, 0), m.velocity), prey = m.prey === YOU ? null : fleet.find(m.prey)?.ship.velocity;
      const drift = prey ? sub(m.velocity, prey) : m.velocity;
      f.position.copy(v3(addScaled(p, drift, -back)));
      f.scale.setScalar(Math.max(0.006, (length(p) * 9) / pixels) * (1 - k * 0.13));
      f.material.opacity = (1 - k / TAIL) * (0.85 + 0.15 * Math.sin(seconds * 70 + k));
    });
  }

  private flashes(bursts: Burst[], at: (p: Vec3, v: Vec3) => Vec3, pixels: number, dt: number, throwOut: (b: Burst) => void): void {
    this.jolt = Math.max(0, this.jolt - dt * 3);
    const shields = bursts.filter((b) => b.kind === 'shield');
    while (this.shells.length < shields.length) { const s = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 18), shell()); s.frustumCulled = false; this.shells.push(s); this.group.add(s); }
    this.shells.forEach((s, i) => {
      const b = shields[i];
      s.visible = !!b;
      if (!b) return;
      s.position.copy(v3(at(b.position, b.velocity)));
      s.scale.setScalar(b.size);
      s.material.uniforms.uLevel.value = Math.max(0, 1 - b.age / 0.4);
    });
    for (const b of bursts) {
      if (this.hit.has(b)) continue;
      this.hit.add(b);
      if (b.on === YOU) this.jolt = Math.min(1, this.jolt + 0.6);
      if (b.kind !== 'shield') { const blast = this.blasts.find((x) => !x.group.visible) ?? this.another(); blast.start(b); throwOut(b); }
    }
    for (const b of this.hit) if (!bursts.includes(b)) this.hit.delete(b);
    for (const blast of this.blasts) if (blast.burst) blast.update(at, pixels);
  }

  private another(): Blast {
    const b = new Blast();
    this.blasts.push(b);
    this.group.add(b.group);
    return b;
  }

  /** What a canister holds, for its label. */
  static label(c: Craft): string { return c.kind === 'pod' ? commodity(c.cargo!.good).name : c.name; }
}

/** A shield that lights up where it is struck: a shell seen best at its edge, with a honeycomb that fades. */
const shell = () => new THREE.ShaderMaterial({
  uniforms: { uLevel: { value: 1 } },
  vertexShader: `varying vec3 vN; varying vec3 vP;
    #include <common>
    #include <logdepthbuf_pars_vertex>
    void main() { vP = position; vec4 v = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * v;
    #include <logdepthbuf_vertex>
    }`,
  fragmentShader: `varying vec3 vN; varying vec3 vP; uniform float uLevel;
    #include <common>
    #include <logdepthbuf_pars_fragment>
    void main() {
      #include <logdepthbuf_fragment>
      vec2 g = vec2(atan(vP.z, vP.x) * 6.0, vP.y * 9.0); g.x += mod(floor(g.y), 2.0) * 0.5; vec2 c = abs(fract(g) - 0.5);
      float edge = pow(1.0 - abs(vN.z), 2.5), web = smoothstep(0.44, 0.5, max(c.x, c.y));
      gl_FragColor = vec4(vec3(0.2, 0.6, 0.85) * (edge * 0.5 + web * 0.1 * (0.3 + edge)) * uLevel, 1.0);
    }`,
  transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
});

/** Sparks off a hull, `k` times those of one pulse of a laser. */
function spray(into: Particles, at: THREE.Vector3, way: THREE.Vector3, k: number): void {
  const big = Math.sqrt(k);
  into.emit('spark', { at, way, count: 26 * k, size: 0.09 * big, round: 2.5, fling: 48 * big, life: 0.7 * big });
  into.emit('fire', { at, way, count: 5 * k, size: 1.1 * big, round: 1.5, fling: 9 * big, life: 0.45 * big });
  into.emit('smoke', { at, way, count: 2 * k, size: 1.2 * big, round: 1.5, fling: 5, life: 0.5 });
}

/** A ship that comes apart: burning gas that cools as it spreads, sparks far out in front of it, and glowing bits that fly on. */
function blowUp(into: Particles, at: THREE.Vector3, way: THREE.Vector3, k: number): void {
  into.emit('fire', { at, way, count: 95 * k, size: 9 * k, round: 13 * k, fling: 62 * k });
  into.emit('fire', { at, way, count: 40 * k, size: 4 * k, round: 6 * k, fling: 130 * k, life: 0.6 });
  into.emit('smoke', { at, way, count: 34 * k, size: 11 * k, round: 14 * k, fling: 26 * k });
  into.emit('spark', { at, way, count: 260 * k, size: 0.22, round: 8 * k, fling: 260, life: 1.4 });
  into.emit('ember', { at, way, count: 90 * k, size: 0.3, round: 10 * k, fling: 70 });
}

/** The light of a hit on metal, or of a ship that comes apart. The gas and sparks are particles. */
class Blast {
  readonly group = new THREE.Group();
  burst: Burst | null = null;
  private readonly flash = glowSprite(0xfff2d8, 1);
  private readonly fire = glowSprite(0xff8a3a, 1);

  constructor() {
    this.group.add(this.fire, this.flash);
    this.group.traverse((o) => { o.frustumCulled = false; });
    this.group.visible = false;
  }

  start(b: Burst): void { this.burst = b; this.group.visible = true; }

  update(at: (p: Vec3, v: Vec3) => Vec3, pixels: number): void {
    const b = this.burst!, long = b.kind === 'ship' ? 2.6 : 0.4, t = b.age / long;
    if (t >= 0.98) { this.burst = null; this.group.visible = false; return; }
    const p = at(b.position, b.velocity), least = (length(p) * 10) / pixels;
    this.group.position.copy(v3(p));
    this.flash.scale.setScalar(Math.max(least, b.size * 3) * (1 - t));
    this.flash.material.opacity = Math.max(0, 1 - t * 5);
    this.fire.scale.setScalar(Math.max(least, b.size * (0.6 + 2.2 * Math.sqrt(t))));
    this.fire.material.opacity = 0.4 * (1 - t) ** 2;
  }
}
