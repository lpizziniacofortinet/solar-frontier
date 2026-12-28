import * as THREE from 'three';
import { AU } from '../sim/constants';
import { CELL, REACH, ROCK_KINDS, type Rock, SPAN, TOUCH_SPEED, density, inBelt, rockTurn, rocksRound } from '../sim/Asteroids';
import { type Vec3, addScaled, cross, normalize, vec } from '../sim/math';
import { hash } from '../sim/random';
import { SHAPES, reach, rockShape, unstretch } from '../sim/RockShape';
import { boulder } from './RockView';
import { shades, takesShade } from './ContactShade';
import { NOISE } from './glsl';
import { grain } from './grain';

const COUNT = 5200;
const THICK = 0.16 * AU;

/** Triangles along an edge for rocks far off and in the middle distance, and how large the latter look, in radians. */
const FAR = 5, MID = 14, MID_LOOK = 0.03;
/** The nearest rock is cut anew in slices of this many milliseconds. */
const SLICE = 3;

/**
 * A ball cut like a cube with `n` squares along each edge, moved out to the shape that the rules use too, so that
 * what is seen is what is touched. It is a generator, as the finest takes longer than a frame.
 */
export function* carve(shape: number, n: number): Generator<void, THREE.BufferGeometry> {
  const rock = rockShape(shape), numbers = new Map<number, number>(), position: number[] = [], tone: number[] = [], index: number[] = [];
  const point = (i: number, j: number, k: number): number => {
    const key = (i * (n + 1) + j) * (n + 1) + k, known = numbers.get(key);
    if (known !== undefined) return known;
    // The tangent keeps the squares about the same size all over.
    const [x, y, z] = [i, j, k].map((c) => Math.tan((c / n - 0.5) * (Math.PI / 2))), v = normalize(vec(x, y, z)), r = rock.radius(v);
    position.push(v.x * r, v.y * r, v.z * r);
    tone.push(rock.tone(v));
    numbers.set(key, tone.length - 1);
    return tone.length - 1;
  };
  for (const side of [0, n]) for (let axis = 0; axis < 3; axis++) for (let u = 0; u < n; u++) {
    for (let v = 0; v < n; v++) {
      const at = (a: number, b: number) => { const c = [0, 0, 0]; c[axis] = side; c[(axis + 1) % 3] = a; c[(axis + 2) % 3] = b; return point(c[0], c[1], c[2]); };
      const q = [at(u, v), at(u + 1, v), at(u + 1, v + 1), at(u, v + 1)];
      if (!side) q.reverse();
      index.push(q[0], q[1], q[2], q[0], q[2], q[3]);
    }
    yield;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('tone', new THREE.Float32BufferAttribute(tone, 1));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

const whole = (shape: number, n: number): THREE.BufferGeometry => { const work = carve(shape, n); for (;;) { const step = work.next(); if (step.done) return step.value; } };

/**
 * Stone with pits and grit at every size, worked out from the place on the rock. Every part of the relief gives its own
 * slope, so one reading a pixel is enough, and parts finer than the pixels are left out.
 */
function stone(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.96, metalness: 0.04 });
  m.onBeforeCompile = (s) => {
    takesShade(s);
    s.uniforms.uGrain = { value: grain() };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float tone; varying vec3 vStone; varying float vTone;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvStone = position; vTone = tone;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vStone; varying float vTone; uniform mediump sampler3D uGrain;
      ${NOISE}
      /** Slope of the shared noise at a scale: 16 undoes how the texture packs it. */
      vec3 swell(vec3 p, float scale) { return (texture(uGrain, p * scale).rgb - 0.5) * 16.0 * scale; }
      /** Slope of pits with raised rims. None reaches further than 0.65 from its middle, so eight cells hold all that matter. */
      vec3 pits(vec3 p) {
        vec3 c = floor(p - 0.5), slope = vec3(0.0);
        for (int i = 0; i < 8; i++) {
          vec3 cell = c + vec3(i & 1, (i >> 1) & 1, i >> 2), h = hash3(ivec3(cell));
          float r = 0.16 + 0.34 * h.x * h.x; vec3 v = p - cell - 0.5 - (h - 0.5) * 0.7;
          float l = max(length(v), 1e-4), d = l / r;
          if (d < 1.3) slope += v / l * (d < 1.0 ? 2.0 * d : -2.6 * (1.3 - d) / 0.3);
        }
        return slope;
      }
      /** Smaller and smaller pits, one to a cell at most, as far down as the pixels show them. */
      vec3 specks(vec3 p, float pixel) {
        vec3 slope = vec3(0.0); float scale = 41.0; mat3 turned = mat3(1.0);
        for (int i = 0; i < 7; i++) {
          float seen = smoothstep(4.0, 9.0, 1.0 / (scale * pixel));
          if (seen <= 0.0) break;
          vec3 q = p * scale, c = floor(q), h = hash3(ivec3(c)); float r = 0.12 + 0.26 * h.x * h.y;
          vec3 v = q - c - mix(vec3(r * 1.3), vec3(1.0 - r * 1.3), h); float l = max(length(v), 1e-4), d = l / r;
          if (d < 1.3) slope += seen * (d < 1.0 ? 2.0 * d + 0.9 * d * d : -0.99) * (v / l) * turned;
          p = TURN * p + 0.37; turned = TURN * turned; scale *= 2.1;
        }
        return slope;
      }
      // The large craters are in the shape itself.
      vec3 relief(vec3 p, float pixel) {
        vec3 slope = swell(p, 0.625) * 0.11 + swell(TURN * p + 0.3, 5.0) * TURN * 0.015 + swell(p + 0.6, 27.0) * 0.0085;
        slope += specks(p, pixel) * 0.8;
        if (pixel < 0.06) slope += pits(p * 6.0) * 0.21 * smoothstep(0.06, 0.03, pixel);
        if (pixel < 0.02) slope += pits(p * 17.0 + 4.0) * 0.20 * smoothstep(0.02, 0.01, pixel);
        return slope;
      }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      float grit = 0.5 + (texture(uGrain, vStone * 1.125 + 0.4).a - 0.5) * 0.62 + (texture(uGrain, vStone * 9.3 + 0.1).a - 0.5) * 0.13, stain = 0.5 + (texture(uGrain, vStone * 0.21 + 0.7).a - 0.5) * 0.62;
      // Fine dust gathers in the craters, and rims are bare.
      diffuseColor.rgb *= (0.36 + 0.60 * grit) * (0.68 + 0.64 * stain) * (1.0 + 0.30 * vTone);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.333))) * vec3(1.06, 1.0, 0.92), 0.5 * smoothstep(0.1, -0.7, vTone));`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        vec3 sx = dFdx(vViewPosition), sy = dFdy(vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx), px = dFdx(vStone), py = dFdy(vStone);
        float along = length(px);
        vec3 slope = relief(vStone, max(along, length(py)));
        float det = dot(sx, r1), scale = length(sx) / max(along, 1e-7);
        vec3 grad = sign(det) * (dot(slope, px) * r1 + dot(slope, py) * r2) * scale * smoothstep(0.03, 0.22, dot(normal, normalize(vViewPosition)));
        normal = normalize(abs(det) * normal - grad);
      }`);
  };
  return m;
}

/** The main belt: a faint band of points from afar, and the tumbling rocks round the ship inside it. */
export class AsteroidView {
  readonly group = new THREE.Group();
  private readonly band: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  /** Rocks far off and in the middle distance, sorted by shape. */
  private readonly far: THREE.InstancedMesh[] = [];
  private readonly mid: THREE.InstancedMesh[] = [];
  private readonly litter = new Litter();
  /** The finest cut of each shape, made when a rock of that shape is first the nearest. */
  private readonly fine = new Map<number, THREE.BufferGeometry>();
  private cutting: { shape: number; work: ReturnType<typeof carve> } | null = null;
  private relief = 0;
  /** The nearest rock, in finer detail. */
  private readonly close: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private readonly dummy = new THREE.Object3D();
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
    const skin = stone();
    for (let i = 0; i < SHAPES; i++) for (const [list, n, most] of [[this.far, FAR, SPAN ** 3], [this.mid, MID, 40]] as const) {
      const m = new THREE.InstancedMesh(whole(i, n), skin, most);
      m.setColorAt(0, new THREE.Color());
      m.frustumCulled = false;
      list.push(m);
    }
    this.close = new THREE.Mesh(this.mid[0].geometry, stone());
    this.group.add(this.band, ...this.far, ...this.mid, this.close, this.litter.mesh);
    shades(this.close);
    shades(this.litter.mesh);
  }

  /** The nearest rock's shape, as finely cut as it is ready. */
  private cut(shape: number, relief: number): THREE.BufferGeometry {
    if (relief !== this.relief) { this.relief = relief; for (const g of this.fine.values()) g.dispose(); this.fine.clear(); this.cutting = null; }
    const ready = this.fine.get(shape);
    if (ready) return ready;
    if (this.cutting?.shape !== shape) this.cutting = { shape, work: carve(shape, relief) };
    for (const until = performance.now() + SLICE; performance.now() < until;) {
      const step = this.cutting.work.next();
      if (!step.done) continue;
      this.fine.set(shape, step.value);
      this.cutting = null;
      return step.value;
    }
    return this.mid[shape].geometry;
  }

  /** `time` turns the rocks. Above a certain `speed` they keep out of the ship's way. `relief` is how finely the nearest is cut. */
  update(eye: Vec3, pixelRatio: number, time: number, speed: number, ceres: Vec3 | undefined, relief: number): void {
    // Only the Sun has a belt worth the name.
    this.group.visible = !!ceres;
    this.nearest = Infinity;
    if (!ceres) return;
    this.band.position.set(-eye.x, -eye.y, -eye.z);
    this.band.material.uniforms.uScale.value = pixelRatio;
    const here = inBelt(eye);
    for (const m of [...this.far, ...this.mid]) m.visible = here;
    this.close.visible = this.litter.mesh.visible = false;
    if (!here) return;
    const all = rocksRound(eye), away = Math.max(0, Math.min(1, (speed - TOUCH_SPEED) / 3));
    const { dummy } = this;
    let nearest: Rock | null = null, least = Infinity;
    for (const r of all) { const d = Math.hypot(r.at.x - eye.x, r.at.y - eye.y, r.at.z - eye.z) - r.size; if (d < least) { least = d; nearest = r; } }
    this.nearest = least;
    // Ceres has swept its own neighbourhood clean.
    const swept = (r: Rock) => Math.max(0, Math.min(1, (Math.hypot(r.at.x - ceres.x, r.at.y - ceres.y, r.at.z - ceres.z) - 900) / 60));
    const farCount = this.far.map(() => 0), midCount = this.mid.map(() => 0);
    for (const r of all) {
      dummy.position.set(r.at.x - eye.x, r.at.y - eye.y, r.at.z - eye.z);
      const d = dummy.position.length(), step = Math.max(0, Math.min(1, (d - r.size * 1.6) / 4));
      const size = Math.max(1e-4, r.size * Math.min(1, (REACH * CELL - d) / 60) * (1 - away * (1 - step)) * swept(r)), q = rockTurn(r, time);
      dummy.quaternion.set(q.x, q.y, q.z, q.w);
      dummy.scale.set(r.axes.x * size, r.axes.y * size, r.axes.z * size);
      if (r === nearest) {
        this.close.position.copy(dummy.position);
        this.close.quaternion.copy(dummy.quaternion);
        this.close.scale.copy(dummy.scale);
        this.close.material.color.copy(this.colorOf(r));
        this.close.geometry = this.cut(r.shape, relief);
        this.close.visible = true;
        if (size > r.size * 0.999) this.litter.update(r, this.close, relief);
        continue;
      }
      dummy.updateMatrix();
      const isMid = size / d > MID_LOOK && midCount[r.shape] < 40, mesh = (isMid ? this.mid : this.far)[r.shape], slot = (isMid ? midCount : farCount)[r.shape]++;
      mesh.setMatrixAt(slot, dummy.matrix);
      mesh.setColorAt(slot, this.colorOf(r));
    }
    for (const [list, count] of [[this.far, farCount], [this.mid, midCount]] as const) list.forEach((m, i) => {
      m.count = count[i];
      m.visible = count[i] > 0;
      m.instanceMatrix.needsUpdate = m.instanceColor!.needsUpdate = true;
    });
  }

  private readonly colors = new Map<string, THREE.Color>();
  /** The colour of its kind, a little lighter or darker from one rock to the next. */
  private colorOf(r: Rock): THREE.Color {
    if (this.colors.size > 2000) this.colors.clear();
    let c = this.colors.get(r.id);
    if (!c) this.colors.set(r.id, c = new THREE.Color(ROCK_KINDS[r.kind].color).multiplyScalar(0.72 + 0.5 * hash(r.id + 'tone')));
    return c;
  }
}

/** Boulders that lie on the nearest rock, round the place under the ship. They give it its size. */
class Litter {
  /** km between boulders, how far they are laid out, and how large they are. A ship is held 20 m off the ground, above them all. */
  private static readonly CELL = 0.07;
  private static readonly RANGE = 0.95;
  private static readonly LARGEST = 0.013;
  private static readonly MOST = 900;
  readonly mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private laid = '';

  constructor() {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.96, metalness: 0.03, flatShading: true });
    m.onBeforeCompile = (s) => takesShade(s);
    this.mesh = new THREE.InstancedMesh(boulder(1), m, Litter.MOST);
    this.mesh.frustumCulled = false;
  }

  update(r: Rock, rock: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>, relief: number): void {
    const back = rock.quaternion.clone().invert(), eye = rock.position.clone().negate().applyQuaternion(back), d = eye.length();
    const under = unstretch(vec(eye.x / d, eye.y / d, eye.z / d), r.axes), high = d - r.size * reach(r.shape, r.axes, vec(eye.x / d, eye.y / d, eye.z / d));
    const range = Litter.RANGE * (relief < 40 ? 0.6 : 1);
    this.mesh.visible = high < range;
    if (!this.mesh.visible) return;
    this.mesh.position.copy(rock.position);
    this.mesh.quaternion.copy(rock.quaternion);
    this.mesh.material.color.copy(rock.material.color).multiplyScalar(0.62);
    // Cells are numbered on a cube round the rock. Those of all sides that face the ship are looked through.
    const cells = Math.max(4, Math.round((r.size * 1.8) / Litter.CELL)), grid = (v: number) => Math.floor(((Math.atan(v) * 4) / Math.PI + 1) * 0.5 * cells);
    const key = `${r.id} ${range} ${[under.x, under.y, under.z].map((v) => Math.round((v * r.size) / (Litter.CELL * 1.5)))}`;
    if (key === this.laid) return;
    this.laid = key;
    const at = (v: Vec3) => { const k = rockShape(r.shape).radius(v) * r.size; return new THREE.Vector3(v.x * k * r.axes.x, v.y * k * r.axes.y, v.z * k * r.axes.z); };
    const middle = at(under), matrix = new THREE.Matrix4(), up = new THREE.Vector3(), turn = new THREE.Quaternion(), spin = new THREE.Quaternion(), pole = new THREE.Vector3(0, 1, 0);
    const u = [under.x, under.y, under.z], reachCells = Math.ceil(range / Litter.CELL) + 1;
    let count = 0;
    for (let axis = 0; axis < 3; axis++) for (const sign of [-1, 1]) {
      const depth = u[axis] * sign;
      if (depth < 0.3) continue;
      const [a, b] = [(axis + 1) % 3, (axis + 2) % 3], ia = grid(u[a] / depth), ib = grid(u[b] / depth);
      for (let i = Math.max(0, ia - reachCells); i <= Math.min(cells - 1, ia + reachCells); i++) for (let j = Math.max(0, ib - reachCells); j <= Math.min(cells - 1, ib + reachCells); j++) {
        const id = `${r.id}.${axis}${sign}.${i}.${j}`, luck = hash(id);
        if (luck > 0.8 || count >= Litter.MOST) continue;
        const face = (c: number, k: string) => Math.tan((((c + hash(id + k)) / cells) * 2 - 1) * (Math.PI / 4)), p = [0, 0, 0];
        p[axis] = sign; p[a] = face(i, 'a'); p[b] = face(j, 'b');
        const v = normalize(vec(p[0], p[1], p[2])), place = at(v), far = place.distanceTo(middle) / range;
        if (far > 1) continue;
        const e = 0.012, side = normalize(Math.abs(v.y) < 0.9 ? vec(v.z, 0, -v.x) : vec(0, v.z, -v.y)), other = cross(v, side);
        up.crossVectors(at(normalize(addScaled(v, side, e))).sub(place), at(normalize(addScaled(v, other, e))).sub(place)).normalize();
        if (up.dot(place) < 0) up.negate();
        const size = (0.0012 + (Litter.LARGEST - 0.0012) * hash(id + 's') ** 3.5) * Math.min(1, (1 - far) * 5);
        turn.setFromUnitVectors(pole, up).multiply(spin.setFromAxisAngle(pole, luck * 40));
        matrix.compose(place.addScaledVector(up, -size * 0.25), turn, new THREE.Vector3(size * (0.8 + 0.5 * hash(id + 'w')), size * (0.55 + 0.4 * hash(id + 'h')), size));
        this.mesh.setMatrixAt(count++, matrix);
      }
    }
    this.mesh.count = count;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
