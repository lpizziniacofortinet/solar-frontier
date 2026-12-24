import * as THREE from 'three';
import { SPACECRAFT, type ShipState, specOf } from '../sim/Spacecraft';
import { LOOK, TRIM } from './config';
import type { CabinLight, SunPatch } from './CabinLight';
import { buildCockpit, radioFrame, radioSet } from './CockpitGeometry';
import { type CabinUniforms, CockpitMaterials } from './CockpitMaterials';
import { type Display, type Displays, type RadioDisplays, type Spot, createDisplays, createRadio } from './CockpitScreens';

/** What shines into the cabin. Directions are in the world's axes, colours are linear light. */
export interface Surroundings {
  sun: THREE.Vector3; sunSeen: number;
  /** Direction of the nearest world, its apparent radius in radians, and how brightly it shines. */
  world: THREE.Vector3; worldSize: number; worldLight: THREE.Color;
  sky: THREE.Color;
}

export interface Hit { display: Display; spot: Spot }

/** The cabin as one object: solid parts, six live displays, window glass, moving controls and lamps. */
export class Cockpit {
  readonly group = new THREE.Group();
  readonly displays: Displays = createDisplays();
  readonly radio: RadioDisplays = createRadio();
  private readonly set: ReturnType<typeof radioSet>;
  private readonly radioFace: THREE.Mesh;
  /** 0 when the radio hangs in sight, 1 when it is folded away. */
  private folded = 1;
  private readonly surfaces: THREE.Mesh[] = [];
  private readonly throttle: THREE.Group;
  private readonly stick: THREE.Group;
  /** Light from the screens on the pilot's side of the dashboard, and the reading lamps overhead. */
  private readonly screenLight = new THREE.PointLight(LOOK.cyanLight, LOOK.cabinLight, 2.6, 1.5);
  private readonly lampLight = new THREE.PointLight(LOOK.amberLight, LOOK.lampLight, 2.8, 1.5);
  private readonly ray = new THREE.Raycaster();
  private readonly needles: { fuel: THREE.Mesh; thrust: THREE.Mesh };
  private readonly cabin: CabinLight;
  private readonly uniforms: CabinUniforms;
  private patch: SunPatch = { share: 0, at: new THREE.Vector3() };
  private readonly patchSun = new THREE.Vector3();
  private lever = 0;
  private readonly tilt = new THREE.Vector2();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpPatch = new THREE.Vector3();
  /** The lower console shows the 3D map behind its glass while the map page is open. */
  readonly mapPane: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;

  private readonly materials: CockpitMaterials;

  /** Trim and name plate for another ship. The cabin itself is the same in all of them. */
  dress(shipId: string): void { this.materials.dress(TRIM[shipId] ?? LOOK.accent, SPACECRAFT[shipId].name); }

  constructor(gl: THREE.WebGLRenderer) {
    const materials = this.materials = new CockpitMaterials(gl);
    const parts = buildCockpit(materials);
    this.group.add(...parts.solid, parts.glass, parts.throttle, parts.stick, parts.needles.fuel, parts.needles.thrust, this.screenLight, this.lampLight);
    this.needles = parts.needles;
    this.cabin = parts.light;
    this.uniforms = materials.light;
    const cover = materials.cover();
    this.throttle = parts.throttle;
    this.stick = parts.stick;
    for (const [name, display] of Object.entries(this.displays) as [keyof Displays, Display][]) {
      const mesh = new THREE.Mesh(parts.screens[name], materials.screen(display.texture));
      mesh.name = name;
      mesh.receiveShadow = true;
      this.surfaces.push(mesh);
      this.group.add(mesh);
      if (name !== 'keys') { const pane = new THREE.Mesh(parts.screens[name], cover); pane.renderOrder = 2; this.group.add(pane); }
    }
    this.set = radioSet(materials);
    this.radioFace = new THREE.Mesh(this.set.screen, materials.screen(this.radio.wide.texture));
    const pane = new THREE.Mesh(this.set.screen, cover);
    pane.renderOrder = 2;
    this.set.group.add(this.radioFace, pane);
    this.group.add(this.set.group);
    this.mapPane = new THREE.Mesh(parts.screens.console, new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.CustomBlending,
      // Drawn where the page left its canvas empty.
      blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, depthWrite: false, depthFunc: THREE.LessEqualDepth }));
    this.mapPane.visible = false;
    this.mapPane.renderOrder = 1;
    this.group.add(this.mapPane);
    // Above the eye, so that its reflection in the displays misses the pilot.
    this.screenLight.position.set(0, 0.12, -0.3);
    this.lampLight.position.set(0, 0.4, -0.3);
  }

  /** Fold the radio down while somebody is on the line. */
  answer(calling: boolean, dt: number): void {
    const to = calling ? 0 : 1;
    if (this.folded === to) return;
    this.folded += (to - this.folded) * (1 - Math.exp(-dt * (calling ? 9 : 5)));
    if (Math.abs(this.folded - to) < 0.002) this.folded = to;
    this.set.fold(this.folded);
  }
  /** The middle of the radio, in the cabin's own axes. */
  readonly radioAt = new THREE.Vector3().setFromMatrixPosition(radioFrame());

  /** Move the throttle and the stick with what the ship is really doing. */
  update(ship: ShipState, dt: number): void {
    const ease = 1 - Math.exp(-dt * 9);
    this.lever += (Math.max(-1, Math.min(1.4, ship.thrust)) - this.lever) * ease;
    this.throttle.rotation.x = -this.lever * 0.5;
    this.needles.fuel.rotation.z = (1.25 - 1.5 * Math.max(0, Math.min(1, ship.fuel / 100))) * Math.PI;
    this.needles.thrust.rotation.z = (1.25 - 1.5 * Math.min(1, Math.abs(this.lever))) * Math.PI;
    const w = ship.angularVelocity, { turnRate } = specOf(ship);
    this.tilt.x += (Math.max(-1, Math.min(1, w.x / turnRate.x)) - this.tilt.x) * ease;
    this.tilt.y += (Math.max(-1, Math.min(1, w.z / turnRate.z + w.y / turnRate.y)) - this.tilt.y) * ease;
    this.stick.rotation.set(this.tilt.x * 0.3, 0, this.tilt.y * 0.3);
  }

  /** Bring in the light of the Sun, the sky and the nearest world. */
  shine(around: Surroundings, eye: THREE.Vector3, dt: number): void {
    const u = this.uniforms, turn = this.tmpQuat.copy(this.group.quaternion).invert();
    u.uToCabin.value.setFromMatrix4(this.tmpMat.makeRotationFromQuaternion(turn));
    u.uEye.value.copy(eye).sub(this.group.position).applyQuaternion(turn);
    u.uSun.value.copy(around.sun).applyQuaternion(turn);
    u.uSunSeen.value = around.sunSeen;
    const world = this.tmpVec.copy(around.world).applyQuaternion(turn);
    u.uWorld.value.set(world.x, world.y, world.z, Math.cos(around.worldSize));
    u.uWorldLight.value.set(around.worldLight.r, around.worldLight.g, around.worldLight.b);
    u.uSky.value.set(around.sky.r, around.sky.g, around.sky.b);
    // The sunlit patch moves only when the ship turns.
    if (this.patchSun.distanceToSquared(u.uSun.value) > 1e-4) { this.patchSun.copy(u.uSun.value); this.patch = this.cabin.patch(u.uSun.value); }
    const ease = 1 - Math.exp(-dt * 10), power = Math.min(1, this.patch.share * 9) * LOOK.sunBounce * around.sunSeen;
    u.uPatch.value.lerp(this.patch.at, ease);
    u.uPatchLight.value.lerp(this.tmpPatch.set(1, 0.9, 0.76).multiplyScalar(power), ease);
  }

  /** What the ray through a point of the view (-1 to 1 on each axis) touches. */
  pick(camera: THREE.Camera, x: number, y: number): Hit | null {
    this.ray.setFromCamera(new THREE.Vector2(x, y), camera);
    if (this.folded < 0.3) {
      const [on] = this.ray.intersectObject(this.radioFace, false), spot = on?.uv && this.radio.wide.at(on.uv.x, on.uv.y);
      if (spot) return { display: this.radio.wide, spot };
    }
    const [first] = this.ray.intersectObjects(this.surfaces, false);
    if (!first?.uv) return null;
    const display = this.displays[first.object.name as keyof Displays];
    const spot = display.at(first.uv.x, first.uv.y);
    return spot && { display, spot };
  }
}
