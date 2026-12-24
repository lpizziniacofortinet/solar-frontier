import * as THREE from 'three';
import type { CelestialBody } from '../sim/CelestialBody';
import { type Vec3, cross, normalize, scale, sub } from '../sim/math';
import type { Ephemeris, SolarSystem } from '../sim/SolarSystem';
import { east } from '../sim/Surface';
import { glowSprite } from './ShipView';
import { Kit, finishes, furnish } from './structures/Kit';
import { LAMPS, PORT_DESIGNS, type PortDesign } from './structures/ports';

/** Buildings are under a pixel or two beyond this many km; only the beacon shows. */
const BUILD_WITHIN = 250;

/** One port on the ground, built from its own design in `structures/ports.ts` when it first comes into sight. */
export class PortView {
  readonly group = new THREE.Group();
  /** km from the camera. */
  distance = Infinity;
  private readonly beacon = glowSprite(0xff5a48, 1);
  private readonly lamps: THREE.Sprite[] = [];
  private readonly design: PortDesign;
  private built = false;

  constructor(readonly body: CelestialBody, private readonly system: SolarSystem) {
    this.design = PORT_DESIGNS[body.id] ?? PORT_DESIGNS.littrow;
    // The ground has its own shader, so the shadows on it are drawn as a sheet just above.
    const shade = new THREE.Mesh(new THREE.PlaneGeometry(720, 720).rotateX(-Math.PI / 2).translate(0, 0.5, 0), new THREE.ShadowMaterial({ opacity: 0.55, depthWrite: false }));
    shade.receiveShadow = true;
    shade.frustumCulled = false;
    this.group.add(shade);
    this.beacon.position.set(...this.design.beacon);
    this.group.add(this.beacon);
    for (const [x, z] of LAMPS) {
      const lamp = glowSprite(0xfff0cf, 0.8);
      lamp.position.set(x, 16, z);
      lamp.scale.setScalar(16);
      this.lamps.push(lamp);
      this.group.add(lamp);
    }
    this.group.scale.setScalar(0.001);
  }

  private build(): void {
    this.built = true;
    const kit = new Kit(50);
    this.design.draw(kit);
    furnish(this.group, kit.merge(), finishes(this.design.palette));
  }

  update(eph: Ephemeris, camera: Vec3, pixelsPerRadian: number, seconds: number): void {
    const at = eph.position[this.body.id];
    const o = sub(at, camera);
    this.distance = Math.hypot(o.x, o.y, o.z);
    // The beacon reads as a spark of light from far off; the rest needs to be close.
    this.group.visible = (0.3 / this.distance) * pixelsPerRadian > 0.6;
    if (!this.group.visible) return;
    if (!this.built && this.distance < BUILD_WITHIN) this.build();
    this.group.position.set(o.x, o.y, o.z);
    const world = this.system.get(this.body.parent!.id);
    const up = normalize(sub(at, eph.position[world.id])), e = east(up, world), south = scale(cross(up, e), -1);
    this.group.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(
      new THREE.Vector3(e.x, e.y, e.z), new THREE.Vector3(up.x, up.y, up.z), new THREE.Vector3(south.x, south.y, south.z)));
    this.beacon.scale.setScalar(Math.max(22, this.distance * 9));
    this.beacon.material.opacity = seconds % 1.6 < 0.25 ? 1 : 0.12;
  }
}
