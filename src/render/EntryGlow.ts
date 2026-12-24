import * as THREE from 'three';
import { TIME } from './Effects';

const NOISE = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }`;

/**
 * Air made to glow by a ship that goes through it too fast. From outside it is a shell of flame that
 * streams back over the hull; from the seat, a fire that spreads from dead ahead across the windows.
 * In metres, round the ship or the pilot's eye.
 */
export class EntryGlow {
  readonly shell: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly window: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private level = 0;

  constructor() {
    const uniforms = { uTime: TIME, uLevel: { value: 0 } };
    const flame = /* glsl */ `
      vec3 flame(float heat) { return mix(vec3(1.0, 0.16, 0.03), mix(vec3(1.0, 0.52, 0.18), vec3(1.0, 0.86, 0.72), smoothstep(0.7, 1.4, heat)), smoothstep(0.1, 0.8, heat)) * heat; }`;
    const material = (vertexShader: string, fragmentShader: string, side: THREE.Side) => new THREE.ShaderMaterial({
      uniforms, vertexShader, fragmentShader: `varying vec3 vP; varying float vRim; uniform float uTime, uLevel;\n${NOISE}\n${flame}\n${fragmentShader}`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side,
    });
    // An open bag: round in front, drawn out behind. Its own z runs from -1 at the front to 3 at the tail.
    const bag = new THREE.SphereGeometry(1, 40, 28).rotateX(-Math.PI / 2);
    const p = bag.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getZ(i) > 0) p.setZ(i, p.getZ(i) * 3);
    bag.computeVertexNormals();
    this.shell = new THREE.Mesh(bag, material(
      'varying vec3 vP; varying float vRim; void main() { vP = position; vec4 v = modelViewMatrix * vec4(position, 1.0); vRim = 1.0 - abs(dot(normalize(normalMatrix * normal), normalize(-v.xyz))); gl_Position = projectionMatrix * v; }',
      /* glsl */ `void main() {
        float a = atan(vP.y, vP.x), back = vP.z + 1.0;
        // Soft at the outline, where a real flame has no edge.
        float rim = vRim * (1.0 - smoothstep(0.55, 1.0, vRim));
        float streak = noise(vec2(a * 9.0, back * 1.6 - uTime * 7.0)) * 0.6 + noise(vec2(a * 23.0, back * 3.0 - uTime * 13.0)) * 0.4;
        float front = exp(-back * 1.5), tail = exp(-back * 0.9) * smoothstep(0.30, 0.85, streak);
        float heat = uLevel * (front * (0.35 + 1.5 * rim) + tail * (0.25 + 0.75 * 2.2 * rim * rim));
        gl_FragColor = vec4(flame(heat * 1.15) * smoothstep(4.0, 2.4, back), 1.0);
      }`, THREE.DoubleSide));
    this.window = new THREE.Mesh(new THREE.SphereGeometry(60, 40, 28), material(
      'varying vec3 vP; varying float vRim; void main() { vP = normalize(position); vRim = 0.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      /* glsl */ `void main() {
        float off = acos(clamp(-vP.z, -1.0, 1.0)), a = atan(vP.y, vP.x);
        float streak = noise(vec2(a * 6.0, off * 3.0 - uTime * 5.0)) * 0.55 + noise(vec2(a * 17.0, off * 5.0 - uTime * 9.0)) * 0.45;
        float cap = exp(-off * off * 3.5) * (0.35 + 0.3 * noise(vP.xy * 7.0 + uTime * 3.0));
        float tongues = smoothstep(0.1, 0.6, off) * exp(-off * 1.1) * smoothstep(0.42, 0.95, streak) * 1.5;
        gl_FragColor = vec4(flame(uLevel * (cap + tongues) * 0.9), 1.0);
      }`, THREE.BackSide));
    for (const m of [this.shell, this.window]) { m.frustumCulled = false; m.visible = false; m.renderOrder = 5; }
  }

  /** `heat` is where friction alone would take the hull, in percent; `heading` the way the ship goes through the air. */
  update(heat: number, heading: THREE.Vector3, external: boolean, reach: number, eye: THREE.Vector3, dt: number): void {
    const wanted = Math.min(1.5, Math.max(0, (heat - 32) / 95));
    this.level += (wanted - this.level) * (1 - Math.exp(-dt * 2.5));
    this.shell.material.uniforms.uLevel.value = this.level;
    this.shell.visible = external && this.level > 0.01;
    this.window.visible = !external && this.level > 0.01;
    if (heading.lengthSq() < 0.5) return;
    const m = external ? this.shell : this.window;
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), heading);
    if (external) m.scale.set(reach * 0.66, reach * 0.5, reach * 1.02);
    else m.position.copy(eye);
  }
}
