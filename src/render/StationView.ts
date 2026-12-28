import * as THREE from 'three';
import type { CelestialBody } from '../sim/CelestialBody';
import { glowSprite } from './ShipView';
import { type Light, Structure } from './Place';
import { Kit, TURN } from './structures/Kit';
import { STATION_DESIGNS, type StationDesign } from './structures/stations';
import type { Ephemeris } from '../sim/SolarSystem';
import { type Vec3, sub } from '../sim/math';
import { hash } from '../sim/random';

/** The share of stations at other stars that people did not build. */
const GROWN = 0.3;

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
    this.design = STATION_DESIGNS[body.def.design ?? body.id] ?? STATION_DESIGNS.meridian;
    this.group.add(this.wheel, this.counter);
    this.group.scale.setScalar(0.001);
    const q = body.tilt;
    this.group.quaternion.set(q.x, q.y, q.z, q.w);
  }

  private build(): void {
    const [still, spin, counter] = [new Kit(60), new Kit(60), new Kit(60)], { paint } = this.body.def;
    // Some of those at other stars were grown by their makers. Their lamps are paler and greener.
    const grown = !!paint && hash(`${this.body.id}.grown`) < GROWN, palette = { ...this.design.palette, ...paint, ...(grown && { grown, light: 0xc4ffe0 }) };
    this.design.draw(still, spin, counter);
    this.parts.push(new Structure(this.group, still, palette, false), new Structure(this.wheel, spin, palette, false), new Structure(this.counter, counter, palette, false));
  }

  dispose(): void { for (const part of this.parts) part.dispose(); }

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

/** Two rows of marker buoys that lead to the port of the nearest station. */
export class BuoyView {
  readonly group = new THREE.Group();
  private readonly buoys: THREE.Sprite[] = [];

  constructor() {
    for (let i = 0; i < 6; i++) for (const s of [-1, 1]) {
      const buoy = glowSprite(s < 0 ? 0xff5a48 : 0x5dff9c, 1);
      buoy.position.set(s * 95, 330 + i * 170, 0);
      buoy.scale.setScalar(16);
      buoy.frustumCulled = false;
      this.buoys.push(buoy);
      this.group.add(buoy);
    }
    this.group.scale.setScalar(0.001);
  }

  update(station: StationView | null, seconds: number): void {
    this.group.visible = !!station;
    if (!station) return;
    this.group.position.copy(station.group.position);
    this.group.quaternion.copy(station.group.quaternion);
    // They light in sequence, towards the port.
    this.buoys.forEach((b, i) => { b.material.opacity = ((seconds * 5 + Math.floor(i / 2)) % 6) < 1 ? 1 : 0.35; });
  }
}
