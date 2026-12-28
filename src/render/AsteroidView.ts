import * as THREE from 'three';
import { AU } from '../sim/constants';
import { CELL, REACH, ROCK_KINDS, type Rock, SPAN, TOUCH_SPEED, cellOf, density, inBelt, lump, rockTurn, rocksRound } from '../sim/Asteroids';
import type { Vec3 } from '../sim/math';
import { hash } from '../sim/random';
import { shades, takesShade } from './ContactShade';
import { NOISE } from './glsl';

const COUNT = 5200;
const THICK = 0.16 * AU;

/** The shape that the rules use too, so that what is seen is what is touched. */
function boulder(detail: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const v = lump(new THREE.Vector3().fromBufferAttribute(p, i).normalize());
    p.setXYZ(i, v.x, v.y, v.z);
  }
  // Shared corners would be needed for smooth shading; the normal follows from the shape instead.
  const at = (v: THREE.Vector3) => { const l = lump(v.normalize()); return new THREE.Vector3(l.x, l.y, l.z); };
  const n = g.attributes.normal, ball = new THREE.IcosahedronGeometry(1, detail).attributes.position;
  for (let i = 0; i < n.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(ball, i).normalize(), a = new THREE.Vector3(v.y, v.z, v.x).cross(v).normalize(), b = v.clone().cross(a), e = 0.02;
    const du = at(v.clone().addScaledVector(a, e)).sub(at(v.clone().addScaledVector(a, -e))), dv = at(v.clone().addScaledVector(b, e)).sub(at(v.clone().addScaledVector(b, -e)));
    const normal = du.cross(dv).normalize();
    if (normal.dot(v) < 0) normal.negate();
    n.setXYZ(i, normal.x, normal.y, normal.z);
  }
  return g;
}

/** Stone with pits and grit at every size, worked out from the place on the rock. */
function stone(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.96, metalness: 0.04 });
  m.onBeforeCompile = (s) => {
    takesShade(s);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vStone;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvStone = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vStone;
      ${NOISE}
      float pits(vec3 p) {
        ivec3 c = ivec3(floor(p)); float low = 0.0;
        for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
          vec3 h = hash3(c + ivec3(x, y, z)); float r = 0.18 + 0.42 * h.x * h.x, d = length(p - vec3(c + ivec3(x, y, z)) - h) / r;
          low += r * ((d < 1.0 ? d * d - 1.0 : 0.0) + 0.35 * exp(-pow((d - 1.0) * 4.0, 2.0)));
        }
        return low;
      }
      float relief(vec3 p) { return pits(p * 2.6) * 0.11 + pits(p * 8.0 + 4.0) * 0.032 + fbm(p * 5.0, 7) * 0.13; }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      float grit = fbm(vStone * 9.0 + 3.0, 5), hollow = pits(vStone * 2.6);
      diffuseColor.rgb *= 0.62 + 0.75 * grit + 0.18 * hollow;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        vec3 sx = dFdx(vViewPosition), sy = dFdy(vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx);
        float h0 = relief(vStone), hx = relief(vStone + dFdx(vStone)) - h0, hy = relief(vStone + dFdy(vStone)) - h0;
        float det = dot(sx, r1), scale = length(sx) / max(length(dFdx(vStone)), 1e-7);
        vec3 grad = sign(det) * (hx * r1 + hy * r2) * scale;
        normal = normalize(abs(det) * normal - grad);
      }`);
  };
  return m;
}

/** The main belt: a faint band of points from afar, and the tumbling rocks round the ship inside it. */
export class AsteroidView {
  readonly group = new THREE.Group();
  private readonly band: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly rocks: THREE.InstancedMesh;
  /** The nearest rock, in finer detail. */
  private readonly close: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private readonly dummy = new THREE.Object3D();
  private painted = '';
  /** km to the surface of the nearest rock. */
  nearest = Infinity;

  constructor() {
    const positions = new Float32Array(COUNT * 3), light = new Float32Array(COUNT);
    let made = 0;
    for (let i = 0; made < COUNT; i++) {
      const au = 2.1 + 1.25 * hash(`belt.r${i}`);
      if (hash(`belt.k${i}`) > density(au)) continue;
      const a = hash(`belt.a${i}`) * Math.PI * 2, lift = (hash(`belt.h${i}`) + hash(`belt.g${i}`) - 1) * THICK * 2;
      positions.set([Math.cos(a) * au * AU, lift, Math.sin(a) * au * AU], made * 3);
      light[made++] = 0.35 + 0.65 * hash(`belt.b${i}`) ** 3;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    g.setAttribute('light', new THREE.BufferAttribute(light, 1));
    this.band = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 1 }, uAu: { value: AU } },
      vertexShader: /* glsl */ `
        #include <common>
        #include <logdepthbuf_pars_vertex>
        attribute float light; varying float vLight; uniform float uScale, uAu;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          float d = length(world.xyz) / uAu;
          // Brighter as they come closer, but never a crowd of blobs.
          vLight = light * clamp(1.1 / (0.4 + d), 0.3, 1.0);
          gl_PointSize = uScale * mix(3.4, 1.9, smoothstep(0.0, 1.5, d));
          gl_Position = projectionMatrix * viewMatrix * world;
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: /* glsl */ `
        #include <common>
        #include <logdepthbuf_pars_fragment>
        varying float vLight;
        void main() {
          #include <logdepthbuf_fragment>
          float d = length(gl_PointCoord - 0.5) * 2.0;
          gl_FragColor = vec4(vec3(0.86, 0.78, 0.68) * vLight * smoothstep(1.0, 0.4, d), 1.0);
        }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.band.frustumCulled = false;
    this.rocks = new THREE.InstancedMesh(boulder(5), stone(), SPAN ** 3);
    this.rocks.frustumCulled = false;
    this.close = new THREE.Mesh(boulder(36), stone());
    this.group.add(this.band, this.rocks, this.close);
    shades(this.close);
    shades(this.rocks);
  }

  /** `time` turns the rocks. Above a certain `speed` they keep out of the ship's way. */
  update(eye: Vec3, pixelRatio: number, time: number, speed: number, ceres: Vec3 | undefined): void {
    // Only the Sun has a belt worth the name.
    this.group.visible = !!ceres;
    this.nearest = Infinity;
    if (!ceres) return;
    this.band.position.set(-eye.x, -eye.y, -eye.z);
    this.band.material.uniforms.uScale.value = pixelRatio;
    this.rocks.visible = this.close.visible = inBelt(eye);
    if (!this.rocks.visible) return;
    const all = rocksRound(eye), away = Math.max(0, Math.min(1, (speed - TOUCH_SPEED) / 3));
    const { dummy } = this;
    let nearest: Rock | null = null, least = Infinity;
    for (const r of all) { const d = Math.hypot(r.at.x - eye.x, r.at.y - eye.y, r.at.z - eye.z) - r.size; if (d < least) { least = d; nearest = r; } }
    this.nearest = least;
    const colors = this.painted !== cellOf(eye);
    // Ceres has swept its own neighbourhood clean.
    const swept = (r: Rock) => Math.max(0, Math.min(1, (Math.hypot(r.at.x - ceres.x, r.at.y - ceres.y, r.at.z - ceres.z) - 900) / 60));
    all.forEach((r, i) => {
      dummy.position.set(r.at.x - eye.x, r.at.y - eye.y, r.at.z - eye.z);
      const d = dummy.position.length(), step = Math.max(0, Math.min(1, (d - r.size * 1.6) / 4));
      const size = Math.max(1e-4, r.size * Math.min(1, (REACH * CELL - d) / 60) * (1 - away * (1 - step)) * swept(r)), q = rockTurn(r, time);
      dummy.quaternion.set(q.x, q.y, q.z, q.w);
      dummy.scale.setScalar(r === nearest ? 1e-4 : size);
      dummy.updateMatrix();
      this.rocks.setMatrixAt(i, dummy.matrix);
      if (colors) this.rocks.setColorAt(i, new THREE.Color(ROCK_KINDS[r.kind].color));
      if (r !== nearest) return;
      this.close.position.copy(dummy.position);
      this.close.quaternion.copy(dummy.quaternion);
      this.close.scale.setScalar(size);
      this.close.material.color.set(ROCK_KINDS[r.kind].color);
    });
    this.close.visible = !!nearest;
    this.painted = cellOf(eye);
    this.rocks.count = all.length;
    this.rocks.instanceMatrix.needsUpdate = true;
    if (this.rocks.instanceColor) this.rocks.instanceColor.needsUpdate = true;
  }
}
