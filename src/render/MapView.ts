import * as THREE from 'three';
import type { CelestialBody } from '../sim/CelestialBody';
import { AU } from '../sim/constants';
import { type Vec3, sub, vec } from '../sim/math';
import { positionAtAnomaly } from '../sim/OrbitalMechanics';
import type { Ephemeris, SolarSystem } from '../sim/SolarSystem';

/** Map units: 1 AU is 100. */
const UNIT = 100 / AU;
const ORBIT_POINTS = 360;

export interface MapMarker { id: string; x: number; y: number; visible: boolean }

/** The system map: orbits, bodies, the ship and its course, seen at an angle. */
export class MapView {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(45, 1, 0.001, 50000);
  focusId = 'sun';
  private yaw = -0.5;
  private pitch = 0.95;
  private zoom = 420;
  private shownZoom = 420;
  private readonly focus = new THREE.Vector3();
  private readonly orbits = new Map<string, THREE.LineLoop<THREE.BufferGeometry, THREE.LineBasicMaterial>>();
  private readonly globes = new Map<string, THREE.Mesh>();
  private readonly route: THREE.Line<THREE.BufferGeometry, THREE.LineDashedMaterial>;
  private routePositions = new Float32Array(3 * 3);
  private routeDistances = new Float32Array(3);
  private readonly grid = new THREE.Group();

  constructor(private readonly system: SolarSystem, textures: Map<string, THREE.Texture>) {
    this.scene.background = new THREE.Color(0x030608);
    const sphere = new THREE.SphereGeometry(1, 40, 24);
    for (const body of system.bodies) {
      const material = body.kind === 'star' || body.isStation
        ? new THREE.MeshBasicMaterial({ color: body.kind === 'star' ? 0xffe2b0 : body.def.color })
        : new THREE.ShaderMaterial({
          uniforms: { uMap: { value: textures.get(body.id) }, uSun: { value: new THREE.Vector3() } },
          vertexShader: 'varying vec2 vUv; varying vec3 vN; void main() { vUv = uv; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
          fragmentShader: `varying vec2 vUv; varying vec3 vN; uniform sampler2D uMap; uniform vec3 uSun;
            void main() { 
              // The map is drawn to a picture for the cockpit's screen, which holds linear light.
              gl_FragColor = vec4(pow(texture2D(uMap, vUv).rgb * (0.35 + 0.75 * sqrt(max(dot(normalize(vN), uSun), 0.0))), vec3(2.2)), 1.0); }`,
        });
      const globe = new THREE.Mesh(sphere, material);
      globe.frustumCulled = false;
      this.globes.set(body.id, globe);
      this.scene.add(globe);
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
        this.scene.add(line);
      }
    }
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

  orbit(dx: number, dy: number): void {
    this.yaw -= dx * 0.005;
    this.pitch = Math.min(1.56, Math.max(0.05, this.pitch + dy * 0.005));
  }
  zoomBy(steps: number): void {
    const focus = this.system.get(this.focusId);
    const least = Math.max(focus.radius, 40) * UNIT * 3;
    this.zoom = Math.min(12000, Math.max(least, this.zoom * Math.pow(1.15, steps)));
  }
  /** Centre on a body and frame its surroundings. */
  look(id: string, extent?: number): void {
    this.focusId = id;
    const body = this.system.get(id);
    if (body.kind === 'port') { this.zoom = extent ?? body.parent!.radius * UNIT * 5; return; }
    if (body.kind === 'station') { this.zoom = extent ?? body.orbit!.semiMajorAxis * UNIT * 3; return; }
    const outer = Math.max(...body.children.map((c) => c.orbit?.semiMajorAxis ?? 0), body.radius * 4);
    this.zoom = extent ?? outer * UNIT * 3;
  }
  frame(view: 'inner' | 'outer'): void { this.look('sun', view === 'inner' ? 540 : 8200); }

  /** Show the map in one part of a larger picture: the window of the console's map page. */
  frameIn(width: number, height: number, window: { x: number; y: number; w: number; h: number }): void {
    this.camera.aspect = window.w / window.h;
    this.camera.setViewOffset(window.w, window.h, -window.x, -window.y, width, height);
  }

  update(eph: Ephemeris, ship: Vec3, route: Vec3[], targetId: string | null, height: number, dt: number): void {
    const ease = 1 - Math.exp(-dt * 7);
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
