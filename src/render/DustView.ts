import * as THREE from 'three';

const DUST = 700;
const DUST_BOX = 400;

/** Specks that stream past, so that speed can be felt. Accelerated time draws them out into streaks. */
export class DustView {
  readonly mesh: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  private readonly seeds: THREE.Vector3[] = [];
  private readonly drift = new THREE.Vector3();
  private readonly positions = new Float32Array(DUST * 6);
  private readonly colors = new Float32Array(DUST * 6);
  private rush = 0;

  constructor() {
    for (let i = 0; i < DUST; i++) {
      this.seeds.push(new THREE.Vector3(Math.random(), Math.random(), Math.random()).multiplyScalar(DUST_BOX));
      // Bright at the leading end, fading to nothing behind.
      const tint = 0.6 + Math.random() * 0.4;
      this.colors.set([tint * 0.75, tint * 0.88, tint, 0, 0, 0], i * 6);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    this.mesh = new THREE.LineSegments(g, new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.mesh.frustumCulled = false;
  }

  /** Real speeds would be a blur, so the drawn speed grows with the logarithm of the true one. */
  update(direction: THREE.Vector3, speed: number, warp: number, dt: number): void {
    this.mesh.visible = speed > 0.01;
    if (!this.mesh.visible) return;
    const target = Math.log10(warp) * Math.min(1, speed / 3);
    this.rush += (target - this.rush) * (1 - Math.exp(-dt * 3));
    const pace = 22 * Math.log10(1 + speed * 12) + 75 * this.rush;
    this.drift.addScaledVector(direction, pace * dt);
    const streak = 0.4 + pace * 0.1 + 26 * this.rush ** 1.4;
    const count = Math.round(DUST * Math.min(1, 0.4 + this.rush * 0.3));
    this.mesh.geometry.setDrawRange(0, count * 2);
    const wrap = (n: number) => (((n % DUST_BOX) + DUST_BOX) % DUST_BOX) - DUST_BOX / 2;
    for (let i = 0; i < count; i++) {
      const s = this.seeds[i];
      const x = wrap(s.x - this.drift.x), y = wrap(s.y - this.drift.y), z = wrap(s.z - this.drift.z);
      this.positions.set([x, y, z, x + direction.x * streak, y + direction.y * streak, z + direction.z * streak], i * 6);
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.material.opacity = Math.min(0.9, 0.16 + Math.min(speed, 2) * 0.12 + this.rush * 0.16);
  }
}
