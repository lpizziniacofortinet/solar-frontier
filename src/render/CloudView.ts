import * as THREE from 'three';
import type { GameState } from '../core/GameState';
import type { Vec3 } from '../sim/math';
import { NOISE } from './glsl';

/** Hours that the cloud lasts, and its size in km. */
const LASTS = 6, SIZE = 5;

/** The cloud of cold light that a ship leaves where it comes out of a jump. */
export class CloudView {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;

  constructor() {
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uLeft: { value: 1 } },
      vertexShader: /* glsl */ `
        #include <common>
        #include <logdepthbuf_pars_vertex>
        varying vec2 vAt;
        void main() {
          vAt = position.xy;
          // Always turned to the viewer.
          vec4 p = viewMatrix * vec4(modelMatrix[3].xyz, 1.0);
          p.xy += position.xy * length(modelMatrix[0].xyz);
          gl_Position = projectionMatrix * p;
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: /* glsl */ `
        precision highp int;
        #include <common>
        #include <logdepthbuf_pars_fragment>
        varying vec2 vAt; uniform float uTime, uLeft;
        ${NOISE}
        void main() {
          #include <logdepthbuf_fragment>
          float r = length(vAt), bend = 2.4 * (1.0 - r);
          vec2 q = mat2(cos(bend), -sin(bend), sin(bend), cos(bend)) * vAt;
          float body = fbm(vec3(q * 2.6, uTime * 0.03), 6), wisps = ridged(vec3(q * 3.4, 7.0 + uTime * 0.02), 5);
          float a = smoothstep(1.0, 0.15, r) * smoothstep(0.30, 0.75, body * 0.7 + wisps * 0.4);
          gl_FragColor = vec4((mix(vec3(0.03, 0.20, 0.30), vec3(0.35, 0.85, 0.95), a) * a + vec3(0.5, 0.8, 0.9) * 0.35 * exp(-r * r * 22.0)) * 0.72 * uLeft, 1.0);
          #include <colorspace_fragment>
        }`,
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.visible = false;
  }

  update(cloud: GameState['cloud'], time: number, eye: Vec3, seconds: number): void {
    const left = cloud ? 1 - (time - cloud.time) / (LASTS * 3600) : 0;
    this.mesh.visible = left > 0;
    if (!cloud || left <= 0) return;
    const { x, y, z } = cloud.at, to = new THREE.Vector3(x - eye.x, y - eye.y, z - eye.z);
    this.mesh.position.copy(to);
    this.mesh.scale.setScalar(SIZE * (1.6 - 0.6 * left));
    this.mesh.material.uniforms.uTime.value = seconds % 1000;
    // From inside there is nothing to see but a little haze.
    this.mesh.material.uniforms.uLeft.value = left * Math.min(1, to.length() / SIZE);
  }
}
