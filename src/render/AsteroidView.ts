import * as THREE from 'three';
import { AU } from '../sim/constants';
import { type Vec3, length } from '../sim/math';
import { hash } from '../sim/random';

const COUNT = 5200;
/** Rocks near the ship stand in a grid of cells, one to a cell, km. */
const CELL = 60, REACH = 3;
const SPAN = REACH * 2 + 1;
const INNER = 2.1 * AU, OUTER = 3.35 * AU, THICK = 0.16 * AU;

/** How thickly rocks are strewn at a distance from the Sun, 0 to 1, with the gaps that Jupiter keeps clear. */
function density(au: number): number {
  if (au < 2.1 || au > 3.35) return 0;
  const gap = Math.min(...[2.5, 2.82, 2.95, 3.27].map((g) => Math.abs(au - g)));
  return Math.min(1, gap / 0.04) * Math.min(1, (au - 2.1) / 0.15, (3.35 - au) / 0.2);
}

/**
 * The main belt: a faint band of points from afar, and tumbling rocks round the ship inside it.
 * It is scenery. Real belts are far emptier, and nothing here can be hit.
 */
export class AsteroidView {
  readonly group = new THREE.Group();
  private readonly band: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly rocks: THREE.InstancedMesh;
  private cell = '';
  private readonly seeds: { at: THREE.Vector3; size: number; spin: THREE.Vector3; turn: number }[] = [];
  private readonly dummy = new THREE.Object3D();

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

    const rock = new THREE.IcosahedronGeometry(1, 3), p = rock.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(p, i);
      const k = 1 + 0.22 * Math.sin(v.x * 3.1 + 1) * Math.sin(v.y * 2.7 + 2) + 0.13 * Math.sin(v.z * 6.3 + v.x * 4) + 0.06 * Math.sin(v.y * 13 + v.z * 9);
      p.setXYZ(i, v.x * k * 1.25, v.y * k * 0.8, v.z * k);
    }
    rock.computeVertexNormals();
    this.rocks = new THREE.InstancedMesh(rock, new THREE.MeshStandardMaterial({ color: 0x8d8378, roughness: 1, flatShading: true }), SPAN ** 3);
    this.rocks.frustumCulled = false;
    this.group.add(this.band, this.rocks);
  }

  update(eye: Vec3, pixelRatio: number, seconds: number): void {
    this.band.position.set(-eye.x, -eye.y, -eye.z);
    this.band.material.uniforms.uScale.value = pixelRatio;
    const r = length(eye);
    this.rocks.visible = r > INNER && r < OUTER && Math.abs(eye.y) < THICK * 1.5;
    if (!this.rocks.visible) { this.cell = ''; return; }

    const cx = Math.floor(eye.x / CELL), cy = Math.floor(eye.y / CELL), cz = Math.floor(eye.z / CELL), cell = `${cx},${cy},${cz}`;
    if (cell !== this.cell) {
      this.cell = cell;
      this.seeds.length = 0;
      const chance = 0.45 * density(r / AU);
      for (let i = 0; i < SPAN ** 3; i++) {
        const x = cx + (i % SPAN) - REACH, y = cy + (Math.floor(i / SPAN) % SPAN) - REACH, z = cz + Math.floor(i / SPAN / SPAN) - REACH, id = `rock${x},${y},${z}`;
        if (hash(id) > chance) continue;
        const n = (k: string) => hash(id + k);
        this.seeds.push({ at: new THREE.Vector3((x + n('x')) * CELL, (y + n('y')) * CELL, (z + n('z')) * CELL), size: 0.4 + 9 * n('s') ** 4,
          spin: new THREE.Vector3(n('u') - 0.5, n('v') - 0.5, n('w') - 0.5).normalize(), turn: 0.02 + 0.1 * n('t') });
      }
    }
    const { dummy } = this;
    this.seeds.forEach((s, i) => {
      dummy.position.set(s.at.x - eye.x, s.at.y - eye.y, s.at.z - eye.z);
      const d = dummy.position.length();
      // Shrink away at the edge of the grid, and out of the ship's way.
      dummy.scale.setScalar(Math.max(1e-4, s.size * Math.min(1, (REACH * CELL - d) / 60, (d - s.size * 1.6) / 4)));
      dummy.quaternion.setFromAxisAngle(s.spin, seconds * s.turn);
      dummy.updateMatrix();
      this.rocks.setMatrixAt(i, dummy.matrix);
    });
    this.rocks.count = this.seeds.length;
    this.rocks.instanceMatrix.needsUpdate = true;
  }
}
