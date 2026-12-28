import * as THREE from 'three';
import { TERRAIN } from '../data/terrain';
import type { CelestialBody } from '../sim/CelestialBody';
import { type Vec3, conjugate, cross, dot, length, normalize, rotate, scale, sub, vec } from '../sim/math';
import type { Ephemeris, SolarSystem } from '../sim/SolarSystem';
import { LAND_HEIGHT, LAND_WIDTH, landField, portSites, terrainHeight } from '../sim/Terrain';
import { type BodyView, LEVEL, SURFACE_FRAGMENT, isIcy, isSea } from './BodyView';
import { MAX_PORTS, TERRAIN_GLSL } from './terrainShader';

/** Cells across half a grid, and the number of nested grids. Each is twice as coarse as the one inside it. */
const HALF = 48;
const LEVELS = 9;
/** The ground is drawn in detail below this height, in body radii. */
const CEILING = 0.12;
const FINEST = 0.004;

/**
 * Positions are worked out relative to the camera on a plane that touches the world nearby, so
 * that single-precision numbers are enough: to stand on the ground of a planet 1,300 km across.
 */
const VERTEX = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
${TERRAIN_GLSL}
attribute float level;
uniform vec3 uUp, uEast, uNorth;
uniform vec2 uCentre[${LEVELS}], uOffset[${LEVELS}], uCamera;
uniform float uCell[${LEVELS}], uCameraRise, uBelow, uFade, uPainted, uTexel; uniform sampler2D uMap; uniform int uLast;
varying float vHigh; varying vec3 vLocal, vView, vNormalLocal; varying vec2 vPlane; flat varying vec3 vInner;
void main() {
  int l = int(level);
  float cell = uCell[l];
  vec2 g = position.xy;
  // Towards its edge a grid takes the shape of the coarser one round it, so that no gaps open.
  float k = l == uLast ? 0.0 : smoothstep(0.72, 0.94, max(abs(g.x), abs(g.y)) / float(${HALF}));
  g -= 2.0 * fract(g * 0.5) * k;
  vec2 plane = g * cell + uCentre[l], away = g * cell + uOffset[l];
  vec3 dir = normalize(uUp + (uEast * plane.x + uNorth * plane.y) / uRadius);
  float grain = cell * (1.0 + k);
  // Leave out the costly part for land well outside the view.
  {
    vec3 rough = uEast * away.x + uNorth * away.y + uUp * (-dot(plane, plane) / (2.0 * uRadius) + uBelow);
    vec4 c = projectionMatrix * viewMatrix * modelMatrix * vec4(rough, 1.0);
    float margin = 3.0 * cell + min(length(away) * 0.5, 2.5) + uPainted * uRadius;
    vec2 over = (abs(c.xy) - c.w) / sqrt(1.0 + vec2(projectionMatrix[0][0] * projectionMatrix[0][0], projectionMatrix[1][1] * projectionMatrix[1][1]));
    if (cell == 0.0 || c.w < -margin || max(over.x, over.y) > margin) {
      vLocal = dir; vNormalLocal = dir; vHigh = 0.0; vPlane = away; vInner = vec3(0.0, 0.0, -1.0); vView = -rough;
      gl_Position = cell == 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : c;
      #include <logdepthbuf_vertex>
      return;
    }
  }
  float h = terrain(dir, grain);
  vHigh = h / uRelief2;
  float ground = h;
  if (uFade < 1.0) {
    // From high up the mountains are those of the painted map, as on the globe. On the way down they give way to these.
    vec2 on = vec2(atan(-dir.z, dir.x) / 6.28318530718 + 0.5, asin(clamp(dir.y, -1.0, 1.0)) / 3.14159265359 + 0.5);
    float high = uPainted * uRadius * textureLod(uMap, on, max(0.0, log2(max(grain / uRadius, 0.004) / (6.2831853 * uTexel)))).a - uPainted * uRadius * ${LEVEL};
    for (int i = 0; i < uPortCount; i++) high = mix(uPorts[i].w, high, smoothstep(0.4, 6.0, length(dir - uPorts[i].xyz) * uRadius));
    ground = mix(high, h, uFade);
  }
  float step_ = max(grain, 0.004);
  vec3 e = normalize(uEast - dir * dot(uEast, dir)), n = cross(dir, e);
  float de = terrain(normalize(dir + e * step_ / uRadius), grain) - h, dn = terrain(normalize(dir + n * step_ / uRadius), grain) - h;
  vNormalLocal = normalize(dir - (e * de + n * dn) / step_);
  float s = dot(plane, plane) / (uRadius * uRadius), root = sqrt(1.0 + s);
  float dip = -s / (root * (1.0 + root));
  float rise = dip + ground / uRadius * (1.0 + dip);
  float lift = rise - uCameraRise;
  vec3 local = uEast * (away.x * (1.0 + rise) + uCamera.x * lift) + uNorth * (away.y * (1.0 + rise) + uCamera.y * lift) + uUp * uRadius * lift;
  vLocal = dir;
  vPlane = away;
  // The grids overlap by a cell or so, as pixels on a shared edge would otherwise show gaps.
  vInner = l == 0 ? vec3(0.0, 0.0, -1.0) : vec3(uOffset[l - 1], uCell[l - 1] * (float(${HALF}) - 1.5));
  vec4 world = modelMatrix * vec4(local, 1.0);
  vView = -world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
  #include <logdepthbuf_vertex>
}`;

/** The land below a low-flying ship: nested square grids round the camera, shaped by the graphics card. */
export class GroundView {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly materials = new Map<string, THREE.ShaderMaterial>();
  private readonly coasts = new Map<string, THREE.DataTexture>();
  private anchor: { id: string; up: Vec3; east: Vec3; north: Vec3 } | null = null;

  constructor(private readonly system: SolarSystem, private readonly views: BodyView[]) {
    const g = new THREE.InstancedBufferGeometry();
    const side = HALF * 2 + 1;
    const points = new Float32Array(side * side * 3);
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) points.set([x - HALF, y - HALF, 0], (y * side + x) * 3);
    const index: number[] = [];
    for (let y = 0; y < side - 1; y++) for (let x = 0; x < side - 1; x++) {
      const a = y * side + x;
      index.push(a, a + 1, a + side + 1, a, a + side + 1, a + side);
    }
    g.setAttribute('position', new THREE.BufferAttribute(points, 3));
    g.setIndex(index);
    g.setAttribute('level', new THREE.InstancedBufferAttribute(Float32Array.from({ length: LEVELS }, (_, i) => i), 1));
    g.instanceCount = LEVELS;
    this.mesh = new THREE.Mesh(g);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    for (const m of this.materials.values()) m.dispose();
    for (const c of this.coasts.values()) c.dispose();
  }

  /** Land and sea of a world that has them, and an empty picture for one that has not. */
  private coastOf(id: string): THREE.DataTexture {
    const key = TERRAIN[id].sea ? id : '';
    let coast = this.coasts.get(key);
    if (!coast) {
      coast = key ? new THREE.DataTexture(landField(id), LAND_WIDTH, LAND_HEIGHT, THREE.RedFormat) : new THREE.DataTexture(new Uint8Array([255]), 1, 1, THREE.RedFormat);
      coast.wrapS = THREE.RepeatWrapping;
      coast.minFilter = coast.magFilter = THREE.LinearFilter;
      coast.needsUpdate = true;
      this.coasts.set(key, coast);
    }
    return coast;
  }

  private material(view: BodyView): THREE.ShaderMaterial {
    const { body } = view;
    let m = this.materials.get(body.id);
    if (!m) {
      const t = TERRAIN[body.id];
      const sites = portSites(body.id, body.radius);
      const list = () => Array.from({ length: LEVELS }, () => new THREE.Vector2());
      m = new THREE.ShaderMaterial({
        defines: { PATCH: 1 },
        uniforms: {
          ...view.surfaceUniforms,
          uRadius: { value: body.radius }, uRelief2: { value: t.relief }, uRegion: { value: t.region }, uHills: { value: t.hills },
          uCraters: { value: t.craters }, uCraterSize: { value: t.craterSize }, uHasSea: { value: !!t.sea }, uCoast: { value: this.coastOf(body.id) },
          uPorts: { value: Array.from({ length: MAX_PORTS }, (_, i) => (sites[i] ? new THREE.Vector4(sites[i].dir.x, sites[i].dir.y, sites[i].dir.z, sites[i].height) : new THREE.Vector4())) },
          uPortCount: { value: Math.min(sites.length, MAX_PORTS) }, uCraggy: { value: isSea(body) ? 1 : 0.6 }, uGreen: { value: isSea(body) }, uIcy: { value: isIcy(body) },
          uUp: { value: new THREE.Vector3() }, uEast: { value: new THREE.Vector3() }, uNorth: { value: new THREE.Vector3() },
          uCentre: { value: list() }, uOffset: { value: list() }, uCamera: { value: new THREE.Vector2() },
          uCell: { value: new Array(LEVELS).fill(0) }, uCameraRise: { value: 0 }, uBelow: { value: 0 }, uLast: { value: 0 }, uFade: { value: 1 },
        },
        vertexShader: VERTEX, fragmentShader: SURFACE_FRAGMENT,
      });
      this.materials.set(body.id, m);
    }
    return m;
  }

  /** The world whose ground is being drawn. */
  world: CelestialBody | null = null;

  update(eph: Ephemeris, eye: Vec3): void {
    this.mesh.visible = false;
    for (const view of this.views) view.shared.uCut.value.w = 2;
    const view = this.views.find(({ body }) => TERRAIN[body.id] && length(sub(eye, eph.position[body.id])) < body.radius * (1 + CEILING));
    this.world = view?.body ?? null;
    if (!view) { this.anchor = null; return; }
    this.place(view, view.body, eph, eye);
  }

  private place(view: BodyView, body: CelestialBody, eph: Ephemeris, eye: Vec3): void {
    const q = this.system.orientation(body, eph);
    const at = rotate(conjugate(q), sub(eye, eph.position[body.id]));
    const r = length(at), dir = scale(at, 1 / r);
    // Keep the plane while flying near its centre, and move it when the ship gets far away.
    if (this.anchor?.id !== body.id || dot(this.anchor.up, dir) < 0.996) {
      const e = normalize(cross(vec(0, 1, 0), dir));
      this.anchor = { id: body.id, up: dir, east: e, north: cross(dir, e) };
    }
    const { up, east, north } = this.anchor;
    const m = this.material(view), u = m.uniforms;
    const f = dot(dir, up);
    const cam = { x: (body.radius * dot(dir, east)) / f, y: (body.radius * dot(dir, north)) / f };
    const s = (cam.x ** 2 + cam.y ** 2) / body.radius ** 2, root = Math.sqrt(1 + s);
    u.uUp.value.set(up.x, up.y, up.z); u.uEast.value.set(east.x, east.y, east.z); u.uNorth.value.set(north.x, north.y, north.z);
    u.uCamera.value.set(cam.x, cam.y);
    const high = (r - body.radius) / body.radius;
    u.uCameraRise.value = (high - s / (1 + root)) / root;

    const ground = terrainHeight(body.id, dir, body.radius);
    const clear = Math.max(0.01, r - body.radius - ground);
    // Curve of the world from the plane's centre to here is in both terms, so only the difference counts.
    u.uBelow.value = -clear + (cam.x ** 2 + cam.y ** 2) / (2 * body.radius);
    const finest = FINEST * 2 ** Math.max(0, Math.floor(Math.log2(clear / 0.12)));
    let last = 0;
    for (let l = 0; l < LEVELS; l++) {
      const cell = finest * 2 ** l;
      const fits = l < 3 || cell * HALF < body.radius * 0.7;
      u.uCell.value[l] = fits ? cell : 0;
      if (!fits) continue;
      last = l;
      const x = Math.round(cam.x / (2 * cell)) * 2 * cell, y = Math.round(cam.y / (2 * cell)) * 2 * cell;
      u.uCentre.value[l].set(x, y);
      u.uOffset.value[l].set(x - cam.x, y - cam.y);
    }
    u.uLast.value = last;
    u.uFade.value = Math.min(1, Math.max(0, (CEILING - high) / 0.05));

    // The coarse globe steps aside where this one covers it.
    const reach = Math.atan((u.uCell.value[last] * (HALF - 3)) / body.radius);
    view.shared.uCut.value.set(dir.x, dir.y, dir.z, Math.cos(reach));

    this.mesh.material = m;
    this.mesh.visible = true;
    const o = q;
    this.mesh.quaternion.set(o.x, o.y, o.z, o.w);
  }
}
