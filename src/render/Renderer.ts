import { FINE } from './weather';
import * as THREE from 'three';
import type { AirState, Snapshot } from '../core/Simulation';
import { freight } from '../sim/Missions';
import { cargoTonnes } from '../sim/Inventory';
import { specOf } from '../sim/Spacecraft';
import type { FleetDesk } from '../core/FleetDesk';
import type { RockFix } from '../core/MinerDesk';
import type { Approach } from '../sim/Approach';
import type { GameState } from '../core/GameState';
import type { SolarSystem } from '../sim/SolarSystem';
import type { CelestialBody } from '../sim/CelestialBody';
import { type Vec3, add, addScaled, dot, length, normalize, scale, sub, vec } from '../sim/math';
import { HIGHEST, PAD, groundRadius } from '../sim/Surface';
import { isSolid } from '../sim/Terrain';
import { Cockpit, type Hit } from '../cockpit/Cockpit';
import { MAP_WINDOW } from '../cockpit/pages/MapPage';
import { TOUCH_SPEED, rockRadius, rocksRound } from '../sim/Asteroids';
import { AsteroidView } from './AsteroidView';
import { CabinDust } from '../cockpit/CabinDust';
import { CameraRig, SEAT } from './CameraRig';
import { InstrumentBand } from './InstrumentBand';
import { SightView } from './SightView';
import { LENS, LandingDust, TIME } from './Effects';
import { type Light, lampWork } from './Place';
import { type Beam, Glow } from './Glow';
import { Reflections } from './Reflections';
import { ContactShade, shades } from './ContactShade';
import { GpuClock } from './GpuClock';
import { type Graphics, Pace } from './Pace';
import { soften, softShadows } from './SoftShadow';
import { RockView } from './RockView';
import { MapView } from './MapView';
import { EntryGlow } from './EntryGlow';
import { Particles } from './Particles';
import { gravityAt } from '../sim/FlightPhysics';
import { DustView } from './DustView';
import { ShipView, glowSprite } from './ShipView';
import { CloudView } from './CloudView';
import { CutterView, LaneView, RigView } from './WorkView';
import { SkyView } from './SkyView';
import { CraftView } from './CraftView';
import { BuoyView, StationView } from './StationView';
import { TunnelView } from './TunnelView';
import { CAST } from './BodyView';
import { Worlds } from './Worlds';
import { starNamed } from '../data/catalogue';
import { CHARGE, type JumpDesk } from '../core/JumpDesk';

const METRE = 0.001;

/** What the frame shows besides the state of the game. */
export interface ViewOptions {
  /** Somebody is on the radio, and whether the title page is open. */
  radio: boolean; menu: boolean;
  labels: boolean;
  /** Mouse steering, drawn as a dot, while it is in use. */
  stick: { x: number; y: number } | null;
  /** The 3D map is wanted on the lower console, with this course. */
  map: boolean;
  route: Vec3[];
  /** Instruments under the outside view; off behind the title page. */
  band: boolean;
  /** The mouse is looking round, and the middle of the view points at something that can be pressed. */
  aiming: boolean;
  over: boolean;
}

export interface ScreenPoint { x: number; y: number; onScreen: boolean; behind: boolean }

/**
 * Draws a frame in layers. Space is drawn in kilometres with the camera at the origin and a
 * logarithmic depth buffer. Dust and the sighting marks go over it, and then the ship, or the
 * cabin round the pilot, in metres. No astronomical coordinate ever reaches the GPU.
 */
export class Renderer {
  readonly rig = new CameraRig();
  readonly map: MapView;
  width = 1;
  height = 1;
  private readonly gl: THREE.WebGLRenderer;
  private readonly space = new THREE.Scene();
  private readonly near = new THREE.Scene();
  private readonly spaceCamera = new THREE.PerspectiveCamera(60, 1, 0.0005, 2e8);
  private worlds: Worlds;
  /** The worlds of another star while they are being painted. */
  private making: Generator<{ done: number; name: string }, Worlds> | null = null;
  private makingFor = '';
  private readonly tunnel = new TunnelView();
  private get views() { return this.worlds.bodies; }
  private get stations() { return this.worlds.stations; }
  private get ground() { return this.worlds.ground; }
  private get orbits() { return this.worlds.orbits; }
  /** Sunlight for stations. Planets are lit by their own shaders. */
  private readonly stationSun = new THREE.DirectionalLight(0xfff1de, 3.2);
  private readonly sky: SkyView;
  private ship = new ShipView('wayfarer');
  readonly cockpit: Cockpit;
  private readonly sights: SightView;
  private readonly band: InstrumentBand;
  private readonly cloud = new CloudView();
  private readonly veil = new THREE.Scene();
  /** Just outside the hull: dust streaming past, and the glow of the front thrusters. */
  private readonly outside = new THREE.Scene();
  private readonly retroGlow = [-1, 1].map((x) => { const s = glowSprite(0x7fb8ff, 0); s.position.set(x * 3.1, 0, -2.6); s.scale.set(1.8, 2.6, 1); return s; });
  private readonly retroMount = new THREE.Group();
  private retro = 0;
  private readonly asteroids = new AsteroidView();
  private readonly rocks = new RockView();
  private readonly mapPicture = new THREE.WebGLRenderTarget(1280, 800, { type: THREE.HalfFloatType, samples: 4 });
  private readonly buoys = new BuoyView();
  private readonly others = new CraftView();
  private readonly lane = new LaneView();
  private readonly cutter = new CutterView();
  private readonly rigs: RigView;
  showOrbits = true;
  private readonly lastTurn = new THREE.Vector3();
  private readonly push = new THREE.Vector3();
  /** A dim light from behind the viewer, so that shaded sides keep their shape. */
  private readonly fill = new THREE.DirectionalLight(0x9fc0dc, 0.95);
  private readonly dust = new DustView();
  /** Dust inside the cabin, where the sunlight falls in. */
  private readonly specks = new CabinDust();
  private readonly entry = new EntryGlow();
  private readonly landingDust = new LandingDust();
  /** Sparks, gas and fire: of whatever is out there, in kilometres, and of the pilot's own ship, in metres. */
  private readonly far = new Particles(METRE);
  private readonly close = new Particles(1);
  /** The moment of the last frame and the ship's speed then, to carry them on. */
  private readonly before = { time: 0, refId: '', velocity: vec() };
  /** Light from the sky, for ships and buildings on worlds with air. */
  private readonly skyLight = [new THREE.AmbientLight(0x9fb2c0, 0.35), new THREE.AmbientLight(0x9fb2c0, 0.5)];
  /** The ship's shadow on the ground close below it. */
  private readonly shade = new THREE.Mesh(new THREE.PlaneGeometry(130, 130).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.6 }));
  private readonly sun = new THREE.DirectionalLight(0xfff1de, 4.6);
  private readonly planetshine = new THREE.DirectionalLight(0xffffff, 0);
  private readonly glow: Glow;
  /** Glow and soft highlights; without them everything is drawn straight to the screen. */
  effects = true;
  private readonly pace = new Pace();
  private readonly clock: GpuClock;
  /** Shade in the corners of what is near outside, and of the ship or its cabin. */
  private readonly shadeOutside: ContactShade;
  private readonly shadeNear: ContactShade;
  private readonly mirrors = new Reflections();
  /** The pilot's own ship as the station's Sun sees it: nothing to look at, but it casts a shadow. */
  private readonly double = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));

  private constructor(gl: THREE.WebGLRenderer, private readonly system: SolarSystem, sky: SkyView, worlds: Worlds, private readonly textureWidth: number) {
    this.gl = gl;
    this.glow = new Glow(gl);
    this.clock = new GpuClock(gl.getContext() as WebGL2RenderingContext);
    this.shadeOutside = new ContactShade(gl);
    this.shadeNear = new ContactShade(gl);
    this.sky = sky;
    this.worlds = worlds;
    this.space.add(this.sky.group, worlds.group);
    this.veil.add(this.tunnel.mesh);
    this.stationSun.castShadow = true;
    this.stationSun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.stationSun.shadow.camera, { left: -0.42, right: 0.42, top: 0.42, bottom: -0.42, near: 0.1, far: 1.4 });
    this.stationSun.shadow.normalBias = 0.0015;
    this.space.add(this.buoys.group, this.others.group, this.stationSun, this.stationSun.target, this.skyLight[0], this.double);
    this.double.scale.setScalar(METRE);
    this.shadowOf(this.ship);
    this.map = new MapView(system, worlds.textures);
    this.map.frameIn(1280, 800, MAP_WINDOW);
    this.rigs = new RigView(system);
    this.space.add(this.far.mesh, this.cloud.mesh, this.asteroids.group, this.rocks.group, this.lane.group, this.cutter.group, this.rigs.group);
    this.cockpit = new Cockpit(gl);
    this.cockpit.group.add(this.specks.points);
    this.cockpit.mapPane.material.map = this.mapPicture.texture;
    shades(this.cockpit.group);
    this.sights = new SightView(system);
    this.band = new InstrumentBand(this.cockpit.displays, this.cockpit.radio);
    this.retroMount.add(...this.retroGlow);
    this.outside.add(this.dust.mesh, this.retroMount, this.entry.window);

    this.shade.receiveShadow = true;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -21, right: 21, top: 21, bottom: -21, near: 1, far: 90 });
    this.sun.shadow.normalBias = 0.05;
    this.near.add(this.fill, this.fill.target, this.ship.group, this.cockpit.group, this.sun, this.sun.target, this.planetshine,
      this.planetshine.target, this.skyLight[1], this.shade, this.entry.shell);
  }

  /** Create the renderer and draw all planet textures, reporting progress from 0 to 1. */
  static async create(canvas: HTMLCanvasElement, system: SolarSystem, textureWidth: number, progress: (p: number, name: string) => void): Promise<Renderer> {
    const gl = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
    softShadows(gl);
    gl.autoClear = false;
    const width = Math.min(textureWidth, gl.capabilities.maxTextureSize);
    const sky = new SkyView(gl);
    sky.enter(system.id, system.sun.radius);
    const work = Worlds.make(gl, system, width, sky.starlight);
    let step = work.next();
    for (; !step.done; step = work.next()) {
      progress(step.value.done, step.value.name);
      await nextFrame();
    }
    const renderer = new Renderer(gl, system, sky, step.value, width);
    renderer.resize();
    return renderer;
  }

  resize(): void {
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.gl.setPixelRatio(Math.min(window.devicePixelRatio, this.pace.quality.pixels) * this.pace.scale);
    this.gl.setSize(this.width, this.height, false);
    for (const camera of [this.spaceCamera, this.rig.camera]) camera.aspect = this.width / this.height;
    this.sights.resize(this.width, this.height);
    this.band.resize(this.width, this.height);
  }

  /** Whether the worlds on show are those of the system where the ship is. */
  get ready(): boolean { return this.worlds.starId === this.system.id; }

  /** Paint one more world of a new system. When all are done, they take the place of the old ones. */
  private prepare(): void {
    if (this.makingFor !== this.system.id) {
      this.makingFor = this.system.id;
      this.sky.enter(this.system.id, this.system.sun.radius);
      this.making?.return(undefined as never);
      this.making = Worlds.make(this.gl, this.system, this.textureWidth, this.sky.starlight.clone());
      return;
    }
    const step = this.making!.next();
    if (!step.done) return;
    this.making = null;
    this.makingFor = '';
    this.worlds.dispose();
    this.worlds = step.value;
    this.space.add(this.worlds.group);
    this.map.enter(this.worlds.textures);
    this.sights.enter();
    this.lit.seen = 1;
  }

  /** How far the drive is charged, and what colour waits at the other end. */
  private jump(state: GameState, seconds: number, dt: number): void {
    const { jump } = state, inside = jump?.phase === 'tunnel' || !this.ready;
    if (!inside && jump?.phase !== 'charge' && !this.tunnel.mesh.visible) return;
    const goal = new THREE.Color(starNamed(jump?.to ?? this.system.id)!.color);
    const turn = this.cockpit.group.quaternion.clone().invert().multiply(this.spaceCamera.quaternion);
    this.tunnel.update(inside, jump?.phase === 'charge' ? 1 - jump.left / CHARGE : 0, goal, this.spaceCamera, new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(turn)), seconds, dt);
  }

  draw(state: GameState, air: AirState, work: { approach: Approach | null; rock: RockFix | null; fleet: FleetDesk; drive: JumpDesk }, frame: Snapshot, seconds: number, dt: number, view: ViewOptions): void {
    const { rig } = this;
    if (this.pace.watch(dt)) this.resize();
    if (!this.ready) this.prepare();
    // The worlds of the last star are gone, and those of the next are not finished.
    const { ready } = this;
    const attitude = new THREE.Quaternion(frame.attitude.x, frame.attitude.y, frame.attitude.z, frame.attitude.w);
    const world = this.system.get(state.ship.refId);
    rig.head.low = isSolid(world.id) && length(state.ship.position) - world.radius < 12 && !state.autopilot;
    rig.update(attitude, dt, air.shake + 0.5 * Math.min(1, air.glow / 160) + 1.5 * this.others.jolt, seconds);

    const p = rig.camera.position;
    this.keepAboveGround(state, frame);
    this.castOnGround(state, frame);
    const eye = add(frame.shipPosition, vec(p.x * METRE, p.y * METRE, p.z * METRE));
    const camera = this.spaceCamera;
    camera.fov = rig.camera.fov;
    camera.quaternion.copy(rig.camera.quaternion);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    const pixels = this.height / 2 / Math.tan((camera.fov * Math.PI) / 360);
    CAST.value = this.pace.quality.cast;
    if (ready) {
      for (const view of this.views) view.update(frame.eph, eye, pixels, this.neighbours(view.body), this.pace.quality.horizon);
      for (const station of this.stations) station.update(frame.eph, eye, pixels, seconds, this.lit, dt);
      lampWork();
    }
    FINE.value = Number(this.pace.quality.wear);
    this.sky.nebula.level = this.pace.quality.clouds;
    LENS.value = pixels * this.gl.getPixelRatio();
    TIME.value = seconds % 10_000;
    const near = this.nearest;
    this.buoys.update(ready && near && near.distance < 40 && near instanceof StationView ? near : null, seconds);
    if (ready) this.ground.update(frame.eph, eye);
    this.asteroids.update(eye, this.gl.getPixelRatio(), state.time, state.ship.refId === 'sun' && !state.autopilot ? length(state.ship.velocity) : Infinity, frame.eph.position.ceres, this.pace.quality.relief);
    const span = this.drift(state, frame);
    this.lane.update(work.approach, frame.eph.position[state.ship.refId], eye, seconds);
    this.cutter.update(state.drill !== null, work.rock, frame, state.ship.velocity, eye, seconds, this.far, span);
    this.cloud.update(state.cloud, state.time, eye, seconds);
    this.rigs.update(state.rigs, frame, eye, seconds, state.time);
    this.orbits.group.visible = this.showOrbits;
    if (ready) this.orbits.update(frame.eph, eye, state.targetId);
    const sunSeen = ready ? this.sunVisibility(eye, frame) : 1;
    const low = isSolid(world.id) ? world : null;
    this.rocks.update(low, frame.eph, low && this.system.orientation(low, frame.eph), eye, normalize(scale(eye, -1)), sunSeen);
    this.throughAir(state, frame, eye);
    this.lit = { ...this.air, seen: sunSeen };
    this.others.update(work.fleet, state.ship, frame, eye, pixels, sunSeen, seconds, dt, { far: this.far, close: this.close, span });
    if (this.air.daylight > 0.4) this.asteroids.group.visible = false;
    this.sky.update(eye, sunSeen, this.gl.getPixelRatio(), this.air.daylight, this.air.sunlight);

    this.useShip(state.ship.specId);
    const external = rig.mode === 'external';
    this.ship.group.visible = external;
    this.cockpit.group.visible = !external;
    this.ship.group.quaternion.copy(attitude);
    this.cockpit.group.quaternion.copy(attitude);
    this.cockpit.group.position.copy(SEAT).applyQuaternion(attitude);
    const w = state.ship.angularVelocity;
    const turn = new THREE.Vector3(w.x, w.y, w.z);
    this.push.lerp(turn.clone().sub(this.lastTurn).divideScalar(Math.max(dt, 1e-3) * 2), 1 - Math.exp(-dt * 12));
    this.lastTurn.copy(turn);
    const cargo = (cargoTonnes(state.cargo) + freight(state.missions.active)) / specOf(state.ship).cargo;
    this.burn(state, attitude, air.heading);
    if (external) this.ship.update(state.ship.thrust, this.push, cargo, !!state.landed || !!state.docking?.site, seconds, dt);
    else this.cockpit.update(state.ship, dt);
    this.brakeGlow(state.ship.thrust, external, seconds, dt);
    this.fill.position.set(-0.4, 0.5, 1).applyQuaternion(rig.camera.quaternion).multiplyScalar(40).add(this.fill.target.position);
    this.light(state, frame, sunSeen, external, dt);
    this.specks.update(this.sun, sunSeen, !external && this.pace.quality.shafts > 0);
    const v = state.ship.velocity;
    const speed = length(v);
    this.jump(state, seconds, dt);
    this.dust.mesh.visible = !this.tunnel.covers;
    this.dust.mesh.position.copy(rig.camera.position);
    this.dust.update(speed > 0 ? new THREE.Vector3(v.x, v.y, v.z).divideScalar(speed) : new THREE.Vector3(0, 0, 1), speed, state.warp.effective, dt);

    this.entry.update(air.glow, new THREE.Vector3(air.heading.x, air.heading.y, air.heading.z), external, this.ship.plan.reach, rig.camera.position, dt);
    this.blowDust(state, frame, external, dt);
    this.shed(state, air, frame, eye, external, sunSeen, span);

    this.cockpit.mapPane.visible = view.map;
    if (view.map && ready) {
      this.map.update(frame.eph, frame.shipPosition, view.route, state.targetId, MAP_WINDOW.h, dt);
      const { x, y, w, h } = MAP_WINDOW;
      this.mapPicture.scissor.set(x, 800 - y - h, w, h);
      this.mapPicture.scissorTest = true;
      this.gl.setRenderTarget(this.mapPicture);
      this.gl.clear();
      this.gl.render(this.map.scene, this.map.camera);
      this.gl.setRenderTarget(null);
    }
    if (ready) this.sights.update(state, work.rock, work.fleet, frame, (d) => this.project(d), camera.fov, this.goalOf(work.drive),
      { labels: view.labels, external, stick: view.stick, bottom: external ? this.band.top - 8 : this.height });
    this.cockpit.answer(view.radio, dt);
    this.band.update(external && view.band, view.aiming, view.over, !view.radio || view.menu ? null : rig.head.leaning ? 'tall' : external || !this.radioInSight ? 'wide' : null, dt);

    this.gl.info.autoReset = false;
    this.gl.info.reset();
    this.clock.begin();
    // Whatever is outside goes through the glow. The cabin does not, so that its screens stay crisp.
    if (!this.effects) this.pace.spent = false;
    const glows = this.effects && !this.pace.spent && this.glow.possible;
    const beam = glows ? this.beam(state, frame, eye) : null;
    this.corners(external, camera, !!beam);
    this.gl.clear();
    if (glows) this.glow.begin(!!beam);
    const { rays } = this.pace.quality;
    this.mirrors.begin(glows ? this.glow.before : null, rays);
    this.shadeOutside.use();
    this.mirrors.use(camera, external ? this.shadeNear.depths : null, METRE);
    this.sky.behind(beam && this.glow.past, beam);
    if (ready) this.gl.render(this.space, camera);
    if (beam) this.glow.look(beam);
    if (this.tunnel.mesh.visible) this.gl.render(this.veil, camera);
    this.gl.clearDepth();
    this.gl.render(this.outside, rig.camera);
    this.shadeNear.use();
    this.mirrors.use(rig.camera, external ? this.shadeOutside.depths : null, 1 / METRE);
    if (external) {
      this.gl.clearDepth();
      this.gl.render(this.near, rig.camera);
    }
    // From the cabin only stations and ships outside can mirror anything, and those only when they are close.
    if (glows) this.glow.end(beam, rays > 0 && (external || this.shadeOutside.any));
    this.mirrors.keep([camera, rig.camera]);
    if (!external) this.mirrors.begin(null, 0);
    const marks = !this.tunnel.covers;
    if (!external && marks) this.gl.render(this.sights.scene, this.sights.camera);
    if (!external) {
      this.gl.clearDepth();
      this.gl.render(this.near, rig.camera);
    }
    if (external && view.band && marks) this.gl.render(this.sights.scene, this.sights.camera);
    this.gl.render(this.band.scene, this.band.camera);
    this.clock.end();
  }

  /** The level of detail that the pilot asked for. */
  set graphics(g: Graphics) { if (this.pace.choose(g)) this.resize(); }

  /** Work out the shade in corners, for the ship or cabin and for whatever else is close enough to see it on. */
  private corners(external: boolean, camera: THREE.PerspectiveCamera, beam: boolean): void {
    const { quality } = this.pace, near = Math.min(this.nearest?.distance ?? Infinity, this.others.nearest, this.asteroids.nearest);
    const strength = this.ready && !this.tunnel.covers ? Math.min(1, Math.max(0, 3 - near)) : 0;
    this.shadeNear.prepare(this.near, this.rig.camera, quality, external ? 0.4 : 0.05, external ? 4 : 0.3);
    // Behind the cabin's walls nothing needs drawing, unless the Sun's shafts must know what stands there.
    this.shadeOutside.prepare(this.space, camera, quality, 0.0015, 0.03, strength, external || beam ? null : this.shadeNear);
  }

  /** Give the ship's double the same hull. */
  private shadowOf(ship: ShipView): void {
    const hull: number[] = [], at = new THREE.Vector3();
    ship.group.updateMatrixWorld(true);
    const back = ship.group.matrixWorld.clone().invert();
    ship.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || !o.castShadow) return;
      const { index, attributes: { position } } = o.geometry as THREE.BufferGeometry, place = back.clone().multiply(o.matrixWorld);
      for (let i = 0; i < (index?.count ?? position.count); i++) hull.push(...at.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(place));
    });
    this.double.geometry.dispose();
    this.double.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(hull, 3));
    this.double.castShadow = true;
    this.double.frustumCulled = false;
  }

  /** Whether the pilot can see the radio in the cabin from here. */
  private get radioInSight(): boolean {
    const at = this.cockpit.radioAt.clone().applyQuaternion(this.cockpit.group.quaternion).add(this.cockpit.group.position), { camera } = this.rig;
    camera.updateMatrixWorld();
    at.project(camera);
    return Math.abs(at.x) < 0.9 && Math.abs(at.y) < 0.95 && at.z < 1;
  }

  private goalOf(drive: JumpDesk): { name: string; way: Vec3 } | null {
    const next = drive.next;
    return next ? { name: `${starNamed(next)!.name}  ${drive.awayFrom(next).toFixed(1)} ly`, way: drive.wayTo(next) } : null;
  }

  private get nearest() { return this.stations.reduce<Worlds['stations'][number] | null>((a, b) => (a && a.distance < b.distance ? a : b), null); }

  /** Show the ship that the pilot has now. */
  private useShip(id: string): void {
    if (this.ship.id === id) return;
    this.ship.dispose();
    this.ship = new ShipView(id);
    this.shadowOf(this.ship);
    this.near.add(this.ship.group);
    this.rig.fit(this.ship.plan.reach);
    this.cockpit.dress(id);
  }

  /** Draw calls and triangles of the last frame. */
  get cost() {
    const { calls, triangles } = this.gl.info.render, { width, height } = this.gl.domElement;
    return { calls, triangles, width, height, quality: this.pace.quality.name, gpu: this.clock.ms, card: this.clock.card };
  }

  /** The part of a display under a point of the view, in pixels. */
  pick(x: number, y: number): Hit | null {
    return this.band.pick(x, y) ?? (this.rig.mode === 'external' ? null
      : this.cockpit.pick(this.rig.camera, (x / this.width) * 2 - 1, 1 - (y / this.height) * 2));
  }
  onBand(y: number): boolean { return this.rig.mode === 'external' && this.band.covers(y); }

  /** The front thrusters burn just outside the side windows. */
  private brakeGlow(thrust: number, external: boolean, seconds: number, dt: number): void {
    this.retro += (Math.max(0, -thrust) - this.retro) * (1 - Math.exp(-dt * 7));
    this.retroMount.visible = !external && this.retro > 0.01;
    this.retroMount.position.copy(this.cockpit.group.position);
    this.retroMount.quaternion.copy(this.cockpit.group.quaternion);
    for (const f of this.retroGlow) f.material.opacity = Math.min(1, this.retro) * (0.6 + 0.05 * Math.sin(seconds * 61));
  }

  /** Where a direction appears on screen. Works for things behind the camera too. */
  project(direction: Vec3): ScreenPoint {
    const camera = this.spaceCamera;
    const d = new THREE.Vector3(direction.x, direction.y, direction.z).applyQuaternion(camera.quaternion.clone().invert());
    const f = this.height / 2 / Math.tan((camera.fov * Math.PI) / 360);
    const behind = d.z >= -1e-6;
    const depth = Math.max(Math.abs(d.z), 1e-6);
    const x = this.width / 2 + (d.x / depth) * f, y = this.height / 2 - (d.y / depth) * f;
    return { x, y, behind, onScreen: !behind && x > 0 && x < this.width && y > 0 && y < this.height };
  }

  /** The outside camera must not sink into the hillside behind the ship. */
  private keepAboveGround(state: GameState, frame: Snapshot): void {
    const body = this.system.get(state.ship.refId);
    const p = this.rig.camera.position;
    if (body.id === 'sun' && this.rig.mode === 'external' && frame.eph.position.ceres && length(state.ship.velocity) < TOUCH_SPEED) {
      // Nor into an asteroid.
      const eye = add(frame.shipPosition, vec(p.x * METRE, p.y * METRE, p.z * METRE));
      for (const rock of rocksRound(eye)) {
        const from = sub(eye, rock.at), d = length(from);
        if (d > rock.size * 1.6 + 0.1) continue;
        const up = scale(from, 1 / d), short = rockRadius(rock, up, state.time) + 0.016 - d;
        if (short > 0) p.addScaledVector(new THREE.Vector3(up.x, up.y, up.z), short / METRE);
      }
    }
    const from = add(sub(frame.shipPosition, frame.eph.position[body.id]), vec(p.x * METRE, p.y * METRE, p.z * METRE));
    const r = length(from);
    if (!isSolid(body.id) || r > body.radius + HIGHEST) return;
    const up = scale(from, 1 / r);
    const short = groundRadius(body, up, this.system.orientation(body, frame.eph)) + 0.004 - r;
    if (short > 0 && this.rig.mode === 'external') p.addScaledVector(new THREE.Vector3(up.x, up.y, up.z), short / METRE);
  }

  private castOnGround(state: GameState, frame: Snapshot): void {
    const body = this.system.get(state.ship.refId);
    const from = sub(frame.shipPosition, frame.eph.position[body.id]);
    const r = length(from);
    this.shade.visible = false;
    if (!isSolid(body.id) || this.rig.mode !== 'external' || r > body.radius + HIGHEST) return;
    const up = scale(from, 1 / r);
    let drop = r - groundRadius(body, up, this.system.orientation(body, frame.eph));
    const site = state.docked ?? (state.docking?.site ? state.docking.stationId : null);
    if (site && site !== body.id) drop -= PAD;
    if (drop > 0.07) return;
    this.shade.visible = true;
    const n = new THREE.Vector3(up.x, up.y, up.z);
    this.shade.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
    this.shade.position.copy(n).multiplyScalar(-drop / METRE + 0.1);
  }

  /** The engines blow dust about when the ship comes down on them. */
  private blowDust(state: GameState, frame: Snapshot, external: boolean, dt: number): void {
    const body = this.system.get(state.ship.refId), from = sub(frame.shipPosition, frame.eph.position[body.id]), r = length(from), up = scale(from, 1 / r);
    let height = Infinity, loose = 1;
    if (isSolid(body.id) && r < body.radius + HIGHEST) height = (r - groundRadius(body, up, this.system.orientation(body, frame.eph))) / METRE;
    const site = state.docked ?? (state.docking?.site ? state.docking.stationId : null);
    // Pads are swept, but never quite clean.
    if (site && site !== body.id) { height -= PAD / METRE; loose = 0.75; }
    const air = body.def.atmosphere?.[3] ?? 0, high = -dot(up, normalize(frame.shipPosition));
    const color = new THREE.Color(body.def.color).lerp(new THREE.Color(1, 1, 1), 0.12).multiplyScalar(0.06 + 0.3 * this.air.daylight + 0.95 * Math.min(1, Math.max(0, high) * 3) * this.lit.seen).multiply(this.air.sunlight);
    const down = !!(state.docked || state.landed);
    this.landingDust.update(height, loose, down ? 0 : 1, new THREE.Vector3(up.x, up.y, up.z), Math.min(1, air * 2), color, dt);
    // Seen from the seat, the ship's middle is somewhere else.
    const home = external ? this.near : this.outside, { mesh } = this.landingDust;
    if (mesh.parent !== home) home.add(mesh);
  }

  private neighbours(body: CelestialBody): CelestialBody[] {
    return body.kind === 'moon' ? [body.parent!] : body.children.filter((c) => c.kind === 'moon' && c.radius > 5);
  }

  /** The star in the picture, when there is something about that its light can show in. */
  private beam(state: GameState, frame: Snapshot, eye: Vec3): Beam | null {
    const steps = this.pace.quality.shafts;
    if (!steps || !this.ready || this.tunnel.covers) return null;
    const { x, y, behind } = this.project(normalize(scale(eye, -1))), at = { x: x / this.width, y: 1 - y / this.height };
    if (behind) return null;
    const outside = Math.max(0, -at.x, at.x - 1, -at.y, at.y - 1), under = this.views.find((v) => v.body.id === state.ship.refId), air = under?.body.def.atmosphere?.[3] ?? 0;
    let thick = 0;
    if (under && air && under.shared.uInside.value.w) thick = Math.min(1, air * 2.5) * Math.exp(-Math.max(0, length(sub(eye, frame.eph.position[under.body.id])) / under.body.radius - 1) / 0.006);
    // Steam and dust hang about a station. The gas of a nebula is thin, but there is a great deal of it.
    const off = this.nearest?.distance ?? Infinity, near = 0.36 * Math.min(1, Math.max(0, 1.6 - off)), gas = this.sky.nebula.mesh.visible ? 0.3 : 0;
    const strength = (0.4 * thick + Math.max(near, gas) * (1 - thick)) * Math.max(0, 1 - outside / 0.35);
    // A station that is too far off for shafts still hides the star behind it.
    return strength > 0.01 || off < 12 ? { ...at, strength, wide: thick, steps, tint: this.stationSun.color, depth: Math.log2(1 + length(eye) * 0.5) / Math.log2(this.spaceCamera.far + 1) } : null;
  }

  /** How bright the air round the ship is, and what it leaves of the Sun's colour. */
  private lit: Light = { daylight: 0, sunlight: new THREE.Color(1, 1, 1), seen: 1 };
  private readonly air = { daylight: 0, sunlight: new THREE.Color() };
  /** The same sums as `sunThrough` in airShader.ts, for things that the planet shaders do not light. */
  private throughAir(state: GameState, frame: Snapshot, eye: Vec3): void {
    this.air.daylight = 0;
    this.air.sunlight.setRGB(1, 1, 1);
    const under = this.views.find((v) => v.body.id === state.ship.refId), air = under?.body.def.atmosphere;
    if (!under || !air || !under.shared.uInside.value.w) return;
    const from = sub(eye, frame.eph.position[under.body.id]), r = length(from), up = dot(scale(from, 1 / r), normalize(scale(eye, -1)));
    const high = Math.max(0, r / under.body.radius - 1), thick = Math.exp(-high / 0.006);
    const column = (thick * 0.1 * air[3]) / (Math.max(up, 0) + 0.035), haze = air[3] > 0.99 && air[0] > air[2];
    const share = air.slice(0, 3).map((c) => (haze ? 1 / c : c)), mean = (share[0] + share[1] + share[2]) / 3;
    const [red, green, blue] = share.map((c) => Math.exp(-column * (c / mean) ** 2 * 1.15));
    this.air.sunlight.setRGB(red, green, blue);
    this.air.daylight = 0.97 * Math.min(1, air[3] * 3) * Math.min(1, thick * 1.6) * Math.max(0, Math.min(1, up * 5 + 0.7));
  }

  /** Carry sparks and gas on to this frame. Returns the seconds of the game that have passed, or 0 when there is nothing to add. */
  private drift(state: GameState, frame: Snapshot): number {
    const { before, far, close } = this, { ship } = state, time = state.time - frame.lag, span = time - before.time;
    const gained = sub(ship.velocity, before.velocity), same = before.refId === ship.refId;
    Object.assign(before, { time, refId: ship.refId, velocity: { ...ship.velocity } });
    far.share = close.share = this.pace.quality.sparks;
    // After a jump in time or place, whatever was there is far away.
    if (span < 0 || span > 0.3 || !this.ready) { far.clear(); close.clear(); return 0; }
    const extra = new THREE.Vector3(gained.x, gained.y, gained.z).multiplyScalar(1000);
    if (!state.assist && same) { const g = gravityAt(ship.position, this.system.get(ship.refId).mu); extra.addScaledVector(new THREE.Vector3(g.x, g.y, g.z), -span * 1000); }
    if (!same) extra.set(0, 0, 0);
    else if (extra.length() > 400) { far.clear(); close.clear(); return 0; }
    for (const cloud of [far, close]) cloud.step(span, extra);
    return span;
  }

  /** What comes off the pilot's own ship, and both clouds handed over for drawing. */
  private shed(state: GameState, air: AirState, frame: Snapshot, eye: Vec3, external: boolean, sunSeen: number, span: number): void {
    const { far, close } = this, { ship } = state, still = new THREE.Vector3();
    if (span && external && !state.docked && !state.landed) {
      this.ship.shed(close, still, still, ship.hull, span);
      // The air tears glowing flakes off a hull that comes in too fast.
      const heat = Math.min(1, Math.max(0, (air.glow - 75) / 90)), { reach } = this.ship.plan;
      if (heat) close.emit('spark', { at: new THREE.Vector3(air.heading.x, air.heading.y, air.heading.z).multiplyScalar(reach * 0.4), way: new THREE.Vector3(air.heading.x, air.heading.y, air.heading.z).multiplyScalar(-170), count: 70 * heat * span, size: 0.1, round: reach * 0.3, fling: 22, life: 0.6 });
    }
    const home = external ? this.near : this.outside, toSun = normalize(scale(eye, -1)), view = this.rig.camera.quaternion.clone().invert();
    if (close.mesh.parent !== home) home.add(close.mesh);
    const p = sub(frame.shipPosition, eye), way = new THREE.Vector3(toSun.x, toSun.y, toSun.z).applyQuaternion(view), light = new THREE.Color(1, 0.96, 0.9).multiplyScalar(0.08 + 0.92 * sunSeen);
    far.mesh.position.set(p.x, p.y, p.z);
    far.show(way, light);
    close.show(way, light);
  }

  /** A hull that nears what it stands glows, first where it meets the air, and for a while after it has left it. */
  private burn(state: GameState, attitude: THREE.Quaternion, heading: Vec3): void {
    const { value } = this.ship.around.uniforms.uBurn, share = state.ship.heat / (specOf(state.ship).heatLimit * 100);
    value.w = Math.max(0, Math.min(1.1, (share - 0.4) / 0.6));
    if (length(heading) < 0.5) return;
    const way = new THREE.Vector3(heading.x, heading.y, heading.z).applyQuaternion(attitude.clone().invert());
    value.set(way.x, way.y, way.z, value.w);
  }

  private light(state: GameState, frame: Snapshot, sunSeen: number, external: boolean, dt: number): void {
    const toSun = normalize(scale(frame.shipPosition, -1));
    const under = this.views.find((v) => v.body.id === state.ship.refId);
    const sky = under ? under.shared.uInside.value.w * (under.body.def.atmosphere?.[3] ?? 0) : 0;
    const day = under ? Math.max(0, Math.min(1, dot(normalize(sub(frame.shipPosition, frame.eph.position[under.body.id])), toSun) * 3 + 0.3)) : 0;
    const glow = 1.5 * Math.min(1, sky * 1.6) * day;
    this.skyLight[0].intensity = 0.35 + glow;
    // Inside the cabin the walls keep out what does not come through the windows.
    this.skyLight[1].intensity = external ? 0.5 + glow : 0.7;
    this.fill.intensity = external ? 0.95 : 0.12;
    this.sun.target.position.copy(external ? new THREE.Vector3() : this.cockpit.group.position);
    this.sun.position.set(toSun.x * 45, toSun.y * 45, toSun.z * 45).add(this.sun.target.position);
    // Shadows of the window frames need a finer grid than shadows of the whole ship.
    frameShadow(this.sun, external ? this.ship.plan.reach : 2.1, 1, 90, external ? 0.05 : 0.006);
    const disc = Math.min(0.035, Math.asin(Math.min(1, this.system.sun.radius / length(frame.shipPosition)))), { shadowTaps, blockerTaps } = this.pace.quality;
    this.sun.intensity = 4.6 * sunSeen;
    this.sun.color.set(0xfff1de).multiply(this.sky.starlight).multiply(this.air.sunlight);
    this.stationSun.color.copy(this.sun.color);
    const near = this.nearest;
    // Its shadows are for the nearest station, or without one for the nearest ship.
    const place = near && near.distance < 12 ? near : null, craft = place || this.others.nearest > 1.5 ? null : this.others.closest;
    this.stationSun.castShadow = !!(place || craft);
    this.stationSun.target.position.copy(craft ?? (near && near.distance < 40 ? near.group.position : new THREE.Vector3()));
    this.stationSun.position.set(toSun.x, toSun.y, toSun.z).multiplyScalar(0.7).add(this.stationSun.target.position);
    frameShadow(this.stationSun, craft ? 0.04 : 0.42, craft ? 0.64 : 0.1, craft ? 0.76 : 1.4, craft ? 0.00006 : 0.0015);
    for (const l of [this.sun, this.stationSun]) soften(l, disc, shadowTaps, blockerTaps);
    const { x, y, z } = this.rig.camera.position;
    // On the ground the shadow below the ship is drawn apart.
    this.double.visible = place instanceof StationView && place.distance < 1.2;
    this.double.position.set(-x * METRE, -y * METRE, -z * METRE);
    this.double.quaternion.copy(this.ship.group.quaternion);
    this.stationSun.intensity = 3.4 * sunSeen;
    // Light reflected from the nearest body fills the ship's shaded side.
    let ref = this.system.get(state.ship.refId);
    if (ref.isStation) ref = ref.parent!;
    const to = sub(frame.eph.position[ref.id], frame.shipPosition);
    const d = length(to);
    const dir = scale(to, 1 / d);
    const phase = Math.max(0, 0.5 - 0.5 * dot(dir, toSun));
    this.planetshine.position.set(dir.x * 40, dir.y * 40, dir.z * 40);
    this.planetshine.color.set(ref.def.color);
    if (ref.kind === 'star') this.planetshine.intensity = 0;
    else this.planetshine.intensity = external ? Math.min(1.2, 5 * phase * (ref.radius / d) ** 2) : 0;
    const worldSize = ref.kind === 'star' ? 0 : Math.min(0.999, ref.radius / d);
    const above = new THREE.Color(...(under?.body.def.atmosphere?.slice(0, 3) as [number, number, number] ?? [0, 0, 0])).multiplyScalar(0.75 * Math.min(1, sky * 1.6) * day);
    if (external) {
      this.ship.around.look(this.ship.group.quaternion, this.rig.camera.position, new THREE.Vector3(toSun.x, toSun.y, toSun.z), new THREE.Vector3(dir.x, dir.y, dir.z), worldSize,
        new THREE.Color(ref.def.color).multiplyScalar(0.95 * phase * (worldSize > 0.95 ? sunSeen : 1)).multiply(this.air.sunlight), above);
      return;
    }
    // In the cabin this light comes through the windows, so the cabin's own materials work it out.
    this.cockpit.shine({
      sun: new THREE.Vector3(toSun.x, toSun.y, toSun.z), sunSeen,
      world: new THREE.Vector3(dir.x, dir.y, dir.z), worldSize: ref.kind === 'star' ? 0 : Math.asin(Math.min(0.97, ref.radius / d)),
      worldLight: new THREE.Color(ref.def.color).multiplyScalar(ref.kind === 'star' ? 0 : 0.9 * phase),
      sky: new THREE.Color(...(under?.body.def.atmosphere?.slice(0, 3) as [number, number, number] ?? [0, 0, 0])).multiplyScalar(0.9 * Math.min(1, sky * 1.6) * day).addScalar(0.012),
    }, this.rig.camera.position, dt);
  }

  private sunVisibility(eye: Vec3, frame: Snapshot): number {
    const d = length(eye);
    const toSun = scale(eye, -1 / d);
    const sunAngle = this.system.sun.radius / d;
    let seen = 1;
    for (const { body } of this.views) {
      const to = sub(frame.eph.position[body.id], eye);
      const along = dot(to, toSun);
      if (along <= 0 || along > d) continue;
      const gap = length(addScaled(to, toSun, -along)) / along;
      const angle = Math.asin(Math.min(1, body.radius / length(to)));
      const edge = (gap - (angle - sunAngle)) / (2 * sunAngle);
      seen = Math.min(seen, Math.max(0, Math.min(1, edge)) + (angle < sunAngle ? 1 - (angle / sunAngle) ** 2 : 0));
    }
    return Math.min(1, seen) * (seen > 0 ? this.overHills(eye, frame, toSun, sunAngle) : 1);
  }


  /** Share of the Sun that shows over the hills, for a ship close to the ground. */
  private overHills(eye: Vec3, frame: Snapshot, toSun: Vec3, sunAngle: number): number {
    const body = this.ground.world;
    if (!body) return 1;
    const turn = this.system.orientation(body, frame.eph), from = sub(eye, frame.eph.position[body.id]);
    let least = 1;
    for (let t = 0.03; t < 40; t *= 1.22) {
      const p = addScaled(from, toSun, t), r = length(p), high = r - body.radius;
      if (high > HIGHEST) break;
      least = Math.min(least, (r - groundRadius(body, scale(p, 1 / r), turn)) / (t * 2 * sunAngle) + 0.5);
      if (least <= 0) return 0;
    }
    return least;
  }
}

/** Fit a light's shadow map round something that is `reach` from its middle to its edge. */
function frameShadow({ shadow }: THREE.DirectionalLight, reach: number, near: number, far: number, bias: number): void {
  const { camera } = shadow;
  if (camera.right === reach && camera.near === near) return;
  Object.assign(camera, { left: -reach, right: reach, top: reach, bottom: -reach, near, far });
  camera.updateProjectionMatrix();
  shadow.normalBias = bias;
}

const nextFrame = () => new Promise<void>((resolve) => { setTimeout(resolve, 0); });
