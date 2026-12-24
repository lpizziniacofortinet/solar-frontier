import * as THREE from 'three';
import { POWERS, STARS, starNamed } from '../data/catalogue';
import type { CelestialBody } from '../sim/CelestialBody';
import { AU } from '../sim/constants';
import { type Vec3, sub, vec } from '../sim/math';
import { positionAtAnomaly } from '../sim/OrbitalMechanics';
import { placeOf } from '../sim/Sector';
import type { Ephemeris, SolarSystem } from '../sim/SolarSystem';

/** Map units: 1 AU is 100. */
const UNIT = 100 / AU;
const ORBIT_POINTS = 360;

export interface MapMarker { id: string; x: number; y: number; visible: boolean }

/** The system map: orbits, bodies, the ship and its course, seen at an angle. */
export class MapView {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(45, 1, 0.001, 50000);
  focusId: string;
  /** Whether the map shows the stars round here instead of the planets. */
  stars = false;
  private yaw = -0.5;
  private pitch = 0.95;
  private zoom = 420;
  private shownZoom = 420;
  private outer = 3000;
  private readonly focus = new THREE.Vector3();
  /** All that belongs to the system on show. */
  private readonly local = new THREE.Group();
  readonly chart = new StarChart();
  private readonly orbits = new Map<string, THREE.LineLoop<THREE.BufferGeometry, THREE.LineBasicMaterial>>();
  private readonly sphere = new THREE.SphereGeometry(1, 40, 24);
  private readonly globes = new Map<string, THREE.Mesh>();
  private readonly route: THREE.Line<THREE.BufferGeometry, THREE.LineDashedMaterial>;
  private routePositions = new Float32Array(3 * 3);
  private routeDistances = new Float32Array(3);
  private readonly grid = new THREE.Group();

  constructor(private readonly system: SolarSystem, textures: Map<string, THREE.Texture>) {
    this.scene.background = new THREE.Color(0x030608);
    this.focusId = system.sun.id;
    this.scene.add(this.local, this.chart.group);
    this.enter(textures);
    // Range rings in the ecliptic plane give the eye a sense of distance.
    for (const au of [1, 2, 5, 10, 20, 30]) {
      const pts = Array.from({ length: 128 }, (_, i) => new THREE.Vector3(Math.cos((i / 64) * Math.PI) * au * 100, 0, Math.sin((i / 64) * Math.PI) * au * 100));
      this.grid.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: 0x1f3a40, transparent: true, opacity: 0.35 })));
    }
    this.scene.add(this.grid);
    const routeGeometry = new THREE.BufferGeometry();
    routeGeometry.setAttribute('position', new THREE.BufferAttribute(this.routePositions, 3).setUsage(THREE.DynamicDrawUsage));
    routeGeometry.setAttribute('lineDistance', new THREE.BufferAttribute(this.routeDistances, 1).setUsage(THREE.DynamicDrawUsage));
    this.route = new THREE.Line(routeGeometry, new THREE.LineDashedMaterial({ color: 0xffb547 }));
    this.route.frustumCulled = false;
    this.scene.add(this.route);
  }

  /** Show the worlds of the system that the ship is in now. */
  enter(textures: Map<string, THREE.Texture>): void {
    const { system } = this;
    for (const o of [...this.globes.values(), ...this.orbits.values()]) { (o.material as THREE.Material).dispose(); if (o instanceof THREE.LineLoop) o.geometry.dispose(); }
    this.local.clear();
    this.globes.clear();
    this.orbits.clear();
    this.focusId = system.sun.id;
    this.frame('inner');
    for (const body of system.bodies) {
      const material = body.kind === 'star' || body.isStation
        ? new THREE.MeshBasicMaterial({ color: body.kind === 'star' && body.id === 'sun' ? 0xffe2b0 : body.def.color })
        : new THREE.ShaderMaterial({
          uniforms: { uMap: { value: textures.get(body.id) }, uSun: { value: new THREE.Vector3() } },
          vertexShader: 'varying vec2 vUv; varying vec3 vN; void main() { vUv = uv; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
          fragmentShader: `varying vec2 vUv; varying vec3 vN; uniform sampler2D uMap; uniform vec3 uSun;
            void main() { 
              // The map is drawn to a picture for the cockpit's screen, which holds linear light.
              gl_FragColor = vec4(pow(texture2D(uMap, vUv).rgb * (0.35 + 0.75 * sqrt(max(dot(normalize(vN), uSun), 0.0))), vec3(2.2)), 1.0); }`,
        });
      const globe = new THREE.Mesh(this.sphere, material);
      globe.frustumCulled = false;
      this.globes.set(body.id, globe);
      this.local.add(globe);
      if (body.orbit) {
        const points = new Float32Array(ORBIT_POINTS * 3);
        for (let i = 0; i < ORBIT_POINTS; i++) {
          const p = body.orbitToSim(positionAtAnomaly(body.orbit, (i / ORBIT_POINTS) * 2 * Math.PI));
          points.set([p.x * UNIT, p.y * UNIT, p.z * UNIT], i * 3);
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(points, 3));
        const line = new THREE.LineLoop(g, new THREE.LineBasicMaterial({ color: body.def.color, transparent: true, opacity: 0.45 }));
        line.frustumCulled = false;
        this.orbits.set(body.id, line);
        this.local.add(line);
      }
    }
  }

  orbit(dx: number, dy: number): void {
    this.yaw -= dx * 0.005;
    this.pitch = Math.min(1.56, Math.max(0.05, this.pitch + dy * 0.005));
  }
  zoomBy(steps: number): void {
    if (this.stars) { this.chart.zoom = Math.min(60, Math.max(3, this.chart.zoom * Math.pow(1.12, steps))); return; }
    const focus = this.system.get(this.focusId);
    const least = Math.max(focus.radius, 40) * UNIT * 3;
    this.zoom = Math.min(Math.max(1200, this.outer * 3.4), Math.max(least, this.zoom * Math.pow(1.15, steps)));
  }
  /** Centre on a body and frame its surroundings. */
  look(id: string, extent?: number): void {
    if (!this.system.has(id)) return;
    this.focusId = id;
    const body = this.system.get(id);
    if (body.kind === 'port') { this.zoom = extent ?? body.parent!.radius * UNIT * 5; return; }
    if (body.kind === 'station') { this.zoom = extent ?? body.orbit!.semiMajorAxis * UNIT * 3; return; }
    const outer = Math.max(...body.children.map((c) => c.orbit?.semiMajorAxis ?? 0), body.radius * 4);
    this.zoom = extent ?? outer * UNIT * 3;
  }
  frame(view: 'inner' | 'outer'): void {
    const { system } = this, ways = system.sun.children.map((b) => b.orbit!.semiMajorAxis * UNIT).sort((a, b) => a - b);
    this.outer = ways.at(-1) ?? 100;
    this.look(system.sun.id, system.id === 'sol' ? (view === 'inner' ? 540 : 8200) : 2.75 * (view === 'inner' ? ways[Math.min(2, ways.length - 1)] ?? 100 : this.outer));
  }

  /** Show the map in one part of a larger picture: the window of the console's map page. */
  frameIn(width: number, height: number, window: { x: number; y: number; w: number; h: number }): void {
    this.camera.aspect = window.w / window.h;
    this.camera.setViewOffset(window.w, window.h, -window.x, -window.y, width, height);
  }

  update(eph: Ephemeris, ship: Vec3, route: Vec3[], targetId: string | null, height: number, dt: number): void {
    const ease = 1 - Math.exp(-dt * 7);
    this.local.visible = this.grid.visible = !this.stars;
    this.chart.group.visible = this.stars;
    if (this.stars) { this.route.visible = false; this.chart.update(this.camera, this.yaw, this.pitch, height, ease); return; }
    const at = eph.position[this.focusId];
    const goal = new THREE.Vector3(at.x, at.y, at.z);
    this.focus.lerp(goal, ease);
    // Follow a moving body exactly once the camera has caught up.
    if (this.focus.distanceTo(goal) * UNIT < this.shownZoom * 0.01) this.focus.copy(goal);
    this.shownZoom *= Math.pow(this.zoom / this.shownZoom, ease);
    const origin = vec(this.focus.x, this.focus.y, this.focus.z);

    const { camera } = this;
    const c = Math.cos(this.pitch);
    camera.position.set(Math.sin(this.yaw) * c, Math.sin(this.pitch), Math.cos(this.yaw) * c).multiplyScalar(this.shownZoom);
    camera.near = this.shownZoom * 0.001;
    camera.far = this.shownZoom * 10 + 20000;
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    const place = (o: THREE.Object3D, p: Vec3) => {
      const r = sub(p, origin);
      o.position.set(r.x * UNIT, r.y * UNIT, r.z * UNIT);
    };
    const perPixel = (2 * Math.tan((camera.fov * Math.PI) / 360)) / height;
    place(this.grid, vec());
    for (const body of this.system.bodies) {
      const globe = this.globes.get(body.id)!;
      place(globe, eph.position[body.id]);
      // Never let a body shrink below a visible dot.
      const least = perPixel * camera.position.distanceTo(globe.position) * (body.kind === 'star' ? 7 : body.kind === 'planet' ? 4 : 2.5);
      globe.scale.setScalar(Math.max(body.radius * UNIT, least));
      globe.visible = this.isShown(body);
      if (globe.material instanceof THREE.ShaderMaterial) {
        const p = eph.position[body.id];
        const toParent = sub(eph.position[body.parent!.id], p);
        const l = Math.hypot(toParent.x, toParent.y, toParent.z);
        const q = body.orientation(eph.time, vec(toParent.x / l, toParent.y / l, toParent.z / l));
        globe.quaternion.set(q.x, q.y, q.z, q.w);
        globe.material.uniforms.uSun.value.set(-p.x, -p.y, -p.z).normalize();
      }
      const line = this.orbits.get(body.id);
      if (line) {
        place(line, eph.position[body.parent!.id]);
        line.visible = globe.visible;
        line.material.opacity = body.id === targetId ? 0.95 : body.kind === 'planet' ? 0.42 : 0.3;
      }
    }

    this.route.visible = route.length > 0;
    if (route.length) {
      const count = route.length + 1;
      if (this.routeDistances.length < count) {
        this.routePositions = new Float32Array(count * 3);
        this.routeDistances = new Float32Array(count);
        this.route.geometry.setAttribute('position', new THREE.BufferAttribute(this.routePositions, 3).setUsage(THREE.DynamicDrawUsage));
        this.route.geometry.setAttribute('lineDistance', new THREE.BufferAttribute(this.routeDistances, 1).setUsage(THREE.DynamicDrawUsage));
      }
      const set = (i: number, p: Vec3) => {
        const r = sub(p, origin);
        this.routePositions[i * 3] = r.x * UNIT;
        this.routePositions[i * 3 + 1] = r.y * UNIT;
        this.routePositions[i * 3 + 2] = r.z * UNIT;
      };
      set(0, ship);
      let total = 0;
      this.routeDistances[0] = 0;
      for (let i = 0; i < route.length; i++) {
        set(i + 1, route[i]);
        const j = (i + 1) * 3, k = i * 3;
        total += Math.hypot(
          this.routePositions[j] - this.routePositions[k],
          this.routePositions[j + 1] - this.routePositions[k + 1],
          this.routePositions[j + 2] - this.routePositions[k + 2],
        );
        this.routeDistances[i + 1] = total;
      }
      this.route.geometry.setDrawRange(0, count);
      (this.route.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.route.geometry.attributes.lineDistance as THREE.BufferAttribute).needsUpdate = true;
      this.route.material.dashSize = this.shownZoom * 0.012;
      this.route.material.gapSize = this.shownZoom * 0.008;
    }
  }

  /** Moons, stations and ports appear once the view is close enough to separate them from their planet. */
  private isShown(body: CelestialBody): boolean {
    if (body.kind === 'star' || body.kind === 'planet') return true;
    if (body.kind === 'port') {
      return this.isShown(body.parent!) && this.shownZoom < body.parent!.radius * UNIT * 14;
    }
    return this.system.get(this.focusId).planet === body.planet
      && this.shownZoom < body.orbit!.semiMajorAxis * UNIT * 40;
  }

  /** Where a point falls in the map's window of the given size, for its labels. */
  project(id: string, position: Vec3, width: number, height: number): MapMarker {
    const p = new THREE.Vector3(
      (position.x - this.focus.x) * UNIT, (position.y - this.focus.y) * UNIT, (position.z - this.focus.z) * UNIT,
    ).applyMatrix4(this.camera.matrixWorldInverse);
    const f = height / 2 / Math.tan((this.camera.fov * Math.PI) / 360);
    const shown = !this.system.has(id) || this.isShown(this.system.get(id));
    return { id, x: width / 2 + (p.x / -p.z) * f, y: height / 2 - (p.y / -p.z) * f, visible: shown && p.z < 0 };
  }
}

/** The stars round the ship, in light-years, with a line from each down to the plane of the Sun. */
export class StarChart {
  readonly group = new THREE.Group();
  zoom = 24;
  /** The star in the middle, the one that the ship is at, and the way that is planned. */
  focus = 'sol';
  private shown = 24;
  private readonly centre = new THREE.Vector3();
  private readonly inner = new THREE.Group();
  private readonly dots = new Map<string, THREE.Sprite>();
  private readonly sphere = new THREE.Group();
  private readonly way: THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  private key = '';

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const c = canvas.getContext('2d')!, g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, '#fff'); g.addColorStop(0.32, '#fff'); g.addColorStop(0.42, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.fillRect(0, 0, 64, 64);
    const map = new THREE.CanvasTexture(canvas), drops: THREE.Vector3[] = [], tints: number[] = [];
    for (const s of STARS) {
      const p = placeOf(s.id), dot = new THREE.Sprite(new THREE.SpriteMaterial({ map, color: s.color, transparent: true, depthWrite: false }));
      dot.position.set(p.x, p.y, p.z);
      this.dots.set(s.id, dot);
      const tint = new THREE.Color(POWERS[s.power].color);
      drops.push(dot.position.clone(), new THREE.Vector3(p.x, 0, p.z));
      for (let i = 0; i < 2; i++) tints.push(tint.r * (i ? 0.25 : 0.6), tint.g * (i ? 0.25 : 0.6), tint.b * (i ? 0.25 : 0.6));
      const foot = new THREE.Mesh(new THREE.RingGeometry(0.11, 0.15, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }));
      foot.position.set(p.x, 0, p.z);
      this.inner.add(dot, foot);
    }
    const lines = new THREE.BufferGeometry().setFromPoints(drops);
    lines.setAttribute('color', new THREE.Float32BufferAttribute(tints, 3));
    this.inner.add(new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.8 })));
    const circle = (r: number, color: number, opacity: number) => new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(Array.from({ length: 96 }, (_, i) => new THREE.Vector3(Math.cos((i / 48) * Math.PI) * r, 0, Math.sin((i / 48) * Math.PI) * r))), new THREE.LineBasicMaterial({ color, transparent: true, opacity }));
    for (const r of [5, 10, 15]) this.inner.add(circle(r, 0x2a4c54, 0.5));
    // How far one jump goes: a faint ball with three hoops.
    const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), new THREE.ShaderMaterial({
      vertexShader: 'varying vec3 vN, vV; void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = p.xyz; gl_Position = projectionMatrix * p; }',
      fragmentShader: 'varying vec3 vN, vV; void main() { float rim = 1.0 - abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(vec3(0.10, 0.55, 0.62) * (0.025 + 0.22 * pow(rim, 5.0)), 1.0); }',
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.FrontSide,
    }));
    const across = circle(1, 0x3fb7c4, 0.5), up = circle(1, 0x3fb7c4, 0.22), side = circle(1, 0x3fb7c4, 0.22);
    up.rotation.x = Math.PI / 2; side.rotation.z = Math.PI / 2;
    this.sphere.add(ball, across, up, side);
    this.way = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffb547 }));
    this.way.frustumCulled = false;
    this.inner.add(this.sphere, this.way);
    this.group.add(this.inner);
    this.group.visible = false;
  }

  /** Where the ship is, how far it can jump, and the stars on its course. */
  set(here: string, range: number, stops: string[]): void {
    const key = `${here} ${range} ${stops.join()}`;
    if (key === this.key) return;
    if (!this.key.startsWith(`${here} `)) this.focus = here;
    this.key = key;
    this.sphere.visible = range > 0;
    this.sphere.scale.setScalar(Math.max(range, 0.01));
    this.sphere.position.copy(this.dots.get(here)!.position);
    this.way.geometry.dispose();
    this.way.geometry = new THREE.BufferGeometry().setFromPoints([here, ...stops].map((id) => this.dots.get(id)!.position));
    this.way.visible = stops.length > 0;
  }

  update(camera: THREE.PerspectiveCamera, yaw: number, pitch: number, height: number, ease: number): void {
    this.centre.lerp(this.dots.get(this.focus)!.position, ease);
    this.shown *= Math.pow(this.zoom / this.shown, ease);
    this.inner.position.copy(this.centre).negate();
    const c = Math.cos(pitch);
    camera.position.set(Math.sin(yaw) * c, Math.sin(pitch), Math.cos(yaw) * c).multiplyScalar(this.shown);
    camera.near = 0.05; camera.far = 200;
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    const perPixel = (2 * Math.tan((camera.fov * Math.PI) / 360)) / height;
    for (const [id, dot] of this.dots) {
      const away = camera.position.distanceTo(dot.position.clone().sub(this.centre));
      dot.scale.setScalar(perPixel * away * (15 + 5 * Math.log10(1 + 9 * starNamed(id)!.radius)));
    }
  }

  /** Where a star falls in the map's window, for its name. */
  project(id: string, camera: THREE.PerspectiveCamera, width: number, height: number): { x: number; y: number; depth: number } | null {
    const p = this.dots.get(id)!.position.clone().sub(this.centre).applyMatrix4(camera.matrixWorldInverse), f = height / 2 / Math.tan((camera.fov * Math.PI) / 360);
    return p.z < 0 ? { x: width / 2 + (p.x / -p.z) * f, y: height / 2 - (p.y / -p.z) * f, depth: -p.z } : null;
  }
}
