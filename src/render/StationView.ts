import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CelestialBody } from '../sim/CelestialBody';
import { glowSprite } from './ShipView';
import { type Light, Structure } from './Place';
import { Kit, TURN } from './structures/Kit';
import { STATION_DESIGNS, type StationDesign } from './structures/stations';
import type { Ephemeris } from '../sim/SolarSystem';
import { type Vec3, sub } from '../sim/math';

/** One orbital station, built from its own design in `structures/stations.ts` when it first comes into sight. */
export class StationView {
  readonly group = new THREE.Group();
  /** km from the camera. */
  distance = Infinity;
  private readonly wheel = new THREE.Group();
  private readonly counter = new THREE.Group();
  private readonly design: StationDesign;
  private readonly parts: Structure[] = [];

  constructor(readonly body: CelestialBody) {
    this.design = STATION_DESIGNS[body.id] ?? STATION_DESIGNS.meridian;
    this.group.add(this.wheel, this.counter);
    this.group.scale.setScalar(0.001);
    const q = body.tilt;
    this.group.quaternion.set(q.x, q.y, q.z, q.w);
  }

  private build(): void {
    const [still, spin, counter] = [new Kit(60), new Kit(60), new Kit(60)], { palette } = this.design;
    this.design.draw(still, spin, counter);
    this.parts.push(new Structure(this.group, still, palette, false), new Structure(this.wheel, spin, palette, false), new Structure(this.counter, counter, palette, false));
  }

  /** The wheel turns on real time, so it never becomes a blur when time is accelerated. */
  update(eph: Ephemeris, camera: Vec3, pixelsPerRadian: number, seconds: number, light: Light, dt: number): void {
    const o = sub(eph.position[this.body.id], camera);
    this.distance = Math.hypot(o.x, o.y, o.z);
    this.group.visible = (0.3 / this.distance) * pixelsPerRadian > 0.4;
    if (!this.group.visible) return;
    if (!this.parts.length) this.build();
    this.group.position.set(o.x, o.y, o.z);
    this.wheel.rotation.y = (seconds * TURN) / this.design.turn;
    this.counter.rotation.y = -this.wheel.rotation.y * 1.15;
    const eye = new THREE.Vector3(o.x, o.y, o.z).multiplyScalar(-1000);
    for (const part of this.parts) {
      const turn = part.group === this.group ? this.group.quaternion : this.group.quaternion.clone().multiply(part.group.quaternion);
      part.update(turn, eye, this.body, eph, light, dt);
    }
  }
}

/** Small craft and marker buoys round a station, so that a port looks like a working place. */
export class TrafficView {
  readonly group = new THREE.Group();
  private readonly craft: { body: THREE.Group; radius: number; height: number; speed: number; phase: number }[] = [];
  private readonly buoys: THREE.Sprite[] = [];

  constructor() {
    const hull = new THREE.MeshStandardMaterial({ color: 0xc3c8ca, roughness: 0.6, metalness: 0.2, flatShading: true });
    const shape = mergeGeometries([
      new THREE.BoxGeometry(9, 6, 20).toNonIndexed(), new THREE.BoxGeometry(22, 1.5, 7).translate(0, 0, 6).toNonIndexed(),
      new THREE.CylinderGeometry(1.5, 4, 8, 6).rotateX(-Math.PI / 2).translate(0, 0, -14).toNonIndexed(),
    ])!;
    for (let i = 0; i < 6; i++) {
      const body = new THREE.Group();
      body.add(new THREE.Mesh(shape, hull));
      const engine = glowSprite(0x9fd0ff, 0.9);
      engine.position.z = 14;
      engine.scale.setScalar(26);
      const lamp = glowSprite(i % 2 ? 0xff5a48 : 0x5dff9c, 0.9);
      lamp.position.set(i % 2 ? -11 : 11, 0, 6);
      lamp.scale.setScalar(12);
      body.add(engine, lamp);
      this.group.add(body);
      this.craft.push({ body, radius: 520 + i * 190, height: (i % 3 - 1) * 260 + 60, speed: (i % 2 ? -1 : 1) * (0.028 - i * 0.0025), phase: i * 1.7 });
    }
    // Two rows of buoys mark the lane to the port.
    for (let i = 0; i < 6; i++) for (const s of [-1, 1]) {
      const buoy = glowSprite(s < 0 ? 0xff5a48 : 0x5dff9c, 1);
      buoy.position.set(s * 95, 330 + i * 170, 0);
      buoy.scale.setScalar(16);
      this.buoys.push(buoy);
      this.group.add(buoy);
    }
    this.group.traverse((o) => { o.frustumCulled = false; });
    this.group.scale.setScalar(0.001);
  }

  /** Attach to the nearest station, when there is one close enough to see. */
  update(station: StationView | null, seconds: number): void {
    this.group.visible = !!station;
    if (!station) return;
    this.group.position.copy(station.group.position);
    this.group.quaternion.copy(station.group.quaternion);
    for (const c of this.craft) {
      const a = c.phase + seconds * c.speed;
      c.body.position.set(Math.cos(a) * c.radius, c.height, Math.sin(a) * c.radius);
      c.body.rotation.y = -a + (c.speed > 0 ? Math.PI : 0);
    }
    // The buoys light in sequence, towards the port.
    this.buoys.forEach((b, i) => { b.material.opacity = ((seconds * 5 + Math.floor(i / 2)) % 6) < 1 ? 1 : 0.35; });
  }
}
