import * as THREE from 'three';
import { LENS, TIME } from '../render/Effects';

const COUNT = 700;
/** The part of the cabin in front of the pilot where the dust hangs, in metres from the eye. */
const FROM = new THREE.Vector3(-0.8, -0.8, -1.05), SPAN = new THREE.Vector3(1.6, 1.2, 1.3);

/** Specks of dust that hang in the cabin. They only show where a beam of sunlight comes in, which its shadow map knows. */
export class CabinDust {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;

  constructor() {
    const seeds = Float32Array.from({ length: COUNT * 3 }, () => Math.random());
    this.points = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(seeds, 3)), new THREE.ShaderMaterial({
      uniforms: { uBeams: { value: null }, uBeamAt: { value: new THREE.Matrix4() }, uSun: { value: new THREE.Vector3() }, uLight: { value: new THREE.Color() }, uFrom: { value: FROM }, uSpan: { value: SPAN }, uTime: TIME, uLens: LENS },
      vertexShader: /* glsl */ `
        #include <common>
        #include <logdepthbuf_pars_vertex>
        uniform highp sampler2D uBeams; uniform mat4 uBeamAt; uniform vec3 uSun, uLight, uFrom, uSpan; uniform float uTime, uLens;
        varying vec3 vLight;
        void main() {
          // Each drifts its own slow way, and one that leaves on one side comes in on the other.
          vec3 way = fract(position.yzx * 37.0) - 0.5, p = fract(position + way * uTime * 0.006 + 0.012 * sin(uTime * (0.2 + 0.3 * position.zxy) + position * 40.0));
          vec3 inside = smoothstep(0.0, 0.1, p) * smoothstep(1.0, 0.9, p);
          vec4 at = modelMatrix * vec4(uFrom + p * uSpan, 1.0), beam = uBeamAt * at;
          vec4 seen = viewMatrix * at;
          gl_Position = projectionMatrix * seen;
          float size = (0.5 + 0.7 * fract(position.x * 91.0)) * 0.0016 * uLens / max(-seen.z, 0.05);
          gl_PointSize = clamp(size, 1.5, 5.0);
          float lit = step(beam.z / beam.w, textureLod(uBeams, beam.xy / beam.w, 0.0).r + 0.0005);
          // Dust shines most when it stands before the Sun.
          float toSun = dot(normalize(at.xyz - cameraPosition), uSun);
          float glint = 0.45 + 0.9 * pow(0.5 + 0.5 * toSun, 5.0);
          vLight = uLight * lit * glint * inside.x * inside.y * inside.z * min(1.0, size * size / 2.25) * smoothstep(0.12, 0.3, -seen.z);
          if (dot(vLight, vec3(1.0)) < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: /* glsl */ `
        #include <common>
        #include <logdepthbuf_pars_fragment>
        varying vec3 vLight;
        void main() {
          #include <logdepthbuf_fragment>
          float r = length(gl_PointCoord - 0.5) * 2.0;
          gl_FragColor = vec4(vLight * smoothstep(1.0, 0.3, r), 1.0);
          #include <colorspace_fragment>
        }`,
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
    }));
    this.points.frustumCulled = false;
  }

  update(sun: THREE.DirectionalLight, seen: number, shown: boolean): void {
    const { uniforms: u } = this.points.material, map = sun.shadow.map?.depthTexture ?? null;
    this.points.visible = shown && seen > 0.02 && !!map;
    u.uBeams.value = map;
    u.uBeamAt.value = sun.shadow.matrix;
    u.uSun.value.copy(sun.position).sub(sun.target.position).normalize();
    u.uLight.value.copy(sun.color).multiplyScalar(seen);
  }
}
