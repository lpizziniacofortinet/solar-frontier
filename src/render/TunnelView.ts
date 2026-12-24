import * as THREE from 'three';
import { NOISE } from './glsl';

/** The view on the way between the stars, and the light at both ends of it. */
export class TunnelView {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private depth = 0;
  private flash = 0;
  private inside = false;

  constructor() {
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 }, uIn: { value: 0 }, uFlash: { value: 0 }, uCharge: { value: 0 }, uGoal: { value: new THREE.Color(1, 1, 1) },
        uView: { value: new THREE.Vector2(1, 1) }, uNose: { value: new THREE.Matrix3() },
      },
      vertexShader: 'varying vec2 vAt; void main() { vAt = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        precision highp int;
        varying vec2 vAt; uniform float uTime, uIn, uFlash, uCharge; uniform vec3 uGoal; uniform vec2 uView; uniform mat3 uNose;
        ${NOISE}
        void main() {
          // Direction of this point from the nose of the ship, so that looking round looks round the tunnel.
          vec3 d = normalize(uNose * vec3(vAt * uView, -1.0));
          float off = acos(clamp(-d.z, -1.0, 1.0)), turn = atan(d.y, d.x);
          float along = 1.0 / tan(clamp(off * 0.5, 0.012, 1.45));
          vec2 ring = vec2(cos(turn), sin(turn));
          float twist = along * 0.22;
          mat2 m = mat2(cos(twist), -sin(twist), sin(twist), cos(twist)); vec2 wall = m * ring;
          float run = log(along + 0.2) * 3.0 + uTime * 3.2;
          float cloud = fbm(vec3(wall * 2.2, run), 5), strand = ridged(vec3(wall * 5.0, run * 0.45), 4);
          float streak = pow(noise(vec3(wall * 34.0, run * 0.20)), 9.0) * 3.0;
          vec3 cold = vec3(0.010, 0.045, 0.075), mid = vec3(0.05, 0.36, 0.44), hot = mix(vec3(0.75, 0.95, 1.0), uGoal, 0.45);
          vec3 c = mix(cold, mid, smoothstep(0.38, 0.72, cloud)) + hot * (0.35 * smoothstep(0.70, 0.95, strand) + streak) * smoothstep(0.05, 0.5, off);
          c *= 0.35 + 0.65 * smoothstep(2.6, 0.6, off);
          // The star at the far end.
          c += uGoal * (0.030 / (off * off + 0.004)) * 0.32 + hot * 0.25 * exp(-off * 5.0);
          float a = uIn;
          // While the drive charges, light gathers round the edge of the view.
          float gather = uCharge * uCharge * smoothstep(0.25, 1.3, off + 0.12 * noise(vec3(ring * 4.0, uTime * 3.0)));
          gl_FragColor = vec4(c * a + vec3(0.16, 0.62, 0.75) * gather * 0.55 * (1.0 - a) + vec3(0.8, 0.95, 1.0) * uFlash, max(a, clamp(gather * 0.5 + uFlash, 0.0, 1.0)));
          #include <colorspace_fragment>
        }`,
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
    this.mesh.visible = false;
  }

  /** Whether space itself is hidden. */
  get covers(): boolean { return this.inside; }

  /** `charge` goes from 0 to 1 before the jump. `nose` turns directions of the camera into those of the ship. */
  update(inside: boolean, charge: number, goal: THREE.Color, camera: THREE.PerspectiveCamera, nose: THREE.Matrix3, seconds: number, dt: number): void {
    if (inside !== this.inside) { this.inside = inside; this.flash = 1; }
    this.flash *= Math.exp(-dt * 2.6);
    this.depth = inside ? 1 : 0;
    const u = this.mesh.material.uniforms, tall = Math.tan((camera.fov * Math.PI) / 360);
    u.uTime.value = seconds % 1000; u.uIn.value = this.depth; u.uFlash.value = this.flash < 0.01 ? 0 : this.flash; u.uCharge.value = charge;
    u.uGoal.value.copy(goal); u.uView.value.set(tall * camera.aspect, tall); u.uNose.value.copy(nose);
    this.mesh.visible = inside || charge > 0 || this.flash > 0.01;
  }
}
