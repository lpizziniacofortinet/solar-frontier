import * as THREE from 'three';
import { NEBULAE } from '../data/nebulae';
import { hash } from '../sim/random';
import { TIME } from './Effects';
import { NOISE } from './glsl';
import { grain } from './grain';

/** Pixels along an edge of the six pictures of the cloud, and of those of its currents. */
const SIZE = 1024, FLOW = 128;
/** Seconds in which the gas drifts once as far as it goes before it starts over. */
const CYCLE = 80;

const AROUND = 'varying vec3 vDir; void main() { vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; }';

/**
 * A cloud of gas and dust in the sky of some stars. Its shape and its currents are painted once, on the six sides of a cube, when the
 * ship gets there. From then on the picture is drawn along the currents twice, half a cycle apart, and each copy
 * fades out before it is pulled too far. So the gas creeps for ever and never jumps.
 */
export class NebulaView {
  readonly mesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private painted: { gas: THREE.WebGLCubeRenderTarget; flow: THREE.WebGLCubeRenderTarget } | null = null;

  /** `dim` is how much of the sky shows, shared with the stars. */
  constructor(private readonly gl: THREE.WebGLRenderer, dim: { value: number }) {
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.ShaderMaterial({
      uniforms: { uGas: { value: null }, uFlow: { value: null }, uGrain: { value: grain() }, uTime: TIME, uDim: dim, uLevel: { value: 2 } },
      vertexShader: AROUND,
      fragmentShader: /* glsl */ `
        precision highp sampler3D;
        varying vec3 vDir; uniform samplerCube uGas, uFlow; uniform sampler3D uGrain; uniform float uTime, uDim, uLevel;
        void main() {
          vec3 d = normalize(vDir);
          vec4 c;
          if (uLevel < 0.5) c = textureCube(uGas, d);
          else {
            vec3 way = (textureCube(uFlow, d).rgb - 0.5) * 0.30;
            // Parts of the sky start over at different moments, or all of it would seem to breathe.
            float t = uTime / ${CYCLE.toFixed(1)} + texture(uGrain, d * 0.4).a * 1.5, a = fract(t), b = fract(t + 0.5), share = abs(a * 2.0 - 1.0);
            vec3 p = d - way * (a - 0.5), q = d - way * (b - 0.5);
            c = mix(textureCube(uGas, p), textureCube(uGas, q), share);
            // Wisps finer than the picture, carried along with it.
            if (uLevel > 1.5) c.rgb *= 1.0 + 0.55 * (mix(texture(uGrain, p * 5.0).a, texture(uGrain, q * 5.0).a, share) - 0.5);
          }
          c.rgb *= c.rgb;
          float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          gl_FragColor = vec4(c.rgb * uDim + (noise - 0.5) / 255.0, c.a);
        }`,
      side: THREE.BackSide, depthTest: false, depthWrite: false,
      // It lights the sky and hides what lies behind it. Not marked transparent, so that it is drawn before the planets.
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
    this.mesh.renderOrder = -8.5;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** 0 holds it still, 1 lets it move, 2 adds the finest wisps. */
  set level(n: number) { this.mesh.material.uniforms.uLevel.value = n; }

  /** Paint the cloud of a star, or take the last one away. */
  enter(starId: string): void {
    this.painted?.gas.dispose();
    this.painted?.flow.dispose();
    this.painted = null;
    const def = NEBULAE[starId];
    this.mesh.visible = !!def;
    if (!def) return;
    const n = (k: string) => hash(`${starId}.${k}`), up = (n('up') - 0.5) * 0.9, a = n('round') * Math.PI * 2, level = Math.sqrt(1 - up * up);
    const colour = (hex: string) => new THREE.Color().setStyle(hex, THREE.LinearSRGBColorSpace);
    const uniforms = {
      uHeart: { value: colour(def.heart) }, uRim: { value: colour(def.rim) }, uDust: { value: colour(def.dust) }, uShape: { value: new THREE.Vector4(def.wide, def.bright, def.dark, def.threads) },
      uCore: { value: new THREE.Vector3(Math.cos(a) * level, up, Math.sin(a) * level) }, uSeed: { value: new THREE.Vector3(n('x'), n('y'), n('z')).multiplyScalar(60) },
    };
    this.painted = { gas: this.paint(SIZE, uniforms, GAS), flow: this.paint(FLOW, uniforms, CURRENTS) };
    this.mesh.material.uniforms.uGas.value = this.painted.gas.texture;
    this.mesh.material.uniforms.uFlow.value = this.painted.flow.texture;
  }

  private paint(size: number, uniforms: Record<string, THREE.IUniform>, main: string): THREE.WebGLCubeRenderTarget {
    const target = new THREE.WebGLCubeRenderTarget(size, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const material = new THREE.ShaderMaterial({
      uniforms, vertexShader: AROUND, side: THREE.BackSide, depthTest: false, depthWrite: false,
      fragmentShader: `precision highp int; varying vec3 vDir; uniform vec3 uHeart, uRim, uDust, uCore, uSeed; uniform vec4 uShape;\n${NOISE}\nvoid main() { vec3 d = normalize(vDir), at = d + uSeed;\n${main}\n}`,
    });
    const ball = new THREE.Mesh(this.mesh.geometry, material), scene = new THREE.Scene();
    ball.frustumCulled = false;
    scene.add(ball);
    new THREE.CubeCamera(0.1, 10, target).update(this.gl, scene);
    material.dispose();
    return target;
  }
}

/** Light in rgb, as its square root so that the faintest of it keeps its steps, and how much the dust hides in alpha. */
const GAS = /* glsl */ `
  vec3 bend = vec3(fbm(at * 1.6, 5), fbm(at * 1.6 + 17.0, 5), fbm(at * 1.6 + 31.0, 5)) - 0.5;
  float away = acos(clamp(dot(d, uCore), -1.0, 1.0)) + bend.x * 0.9;
  float cover = exp(-pow(max(away, 0.0) / uShape.x, 2.0));
  float mass = fbm(at * 2.3 + bend * 2.4, 8), folds = ridged(at * 3.6 + bend * 3.4, 9);
  float gas = smoothstep(0.30, 0.78, mass) * mix(1.0, 0.15, uShape.w * 0.8);
  float threads = pow(smoothstep(0.52, 0.92, folds), 2.0) * smoothstep(0.32, 0.55, mass);
  float light = (gas * (0.45 + 0.8 * folds * folds) + threads * (0.35 + 1.3 * uShape.w)) * cover;
  // Dust lies in front in lanes and pillars, thickest a little way out from the heart.
  float lanes = fbm(at * 3.1 + bend * 3.0 + 40.0, 9), fine = ridged(at * 9.0 + bend * 6.0, 7);
  float reach = exp(-pow(max(away - 0.1, 0.0) / (uShape.x * 1.25), 2.0));
  float dust = smoothstep(0.62 - 0.16 * uShape.z, 0.74 - 0.10 * uShape.z, lanes * 0.82 + fine * 0.18) * reach * min(1.0, 0.35 + uShape.z);
  vec3 colour = mix(uRim, uHeart, exp(-pow(max(away, 0.0) / (uShape.x * 0.55), 2.0)) * (0.55 + 0.45 * smoothstep(0.4, 0.7, mass)));
  // The edges of the dust that face the heart are lit.
  float lit = dust * (1.0 - dust) * 4.0 * cover;
  vec3 c = colour * light * (1.0 - 0.9 * dust) + mix(uRim, uHeart, 0.35) * lit * 0.20 + uDust * dust * cover * 0.35;
  gl_FragColor = vec4(sqrt(clamp(c * uShape.y * 0.62, 0.0, 1.0)), clamp(dust * 0.86 + light * 0.22, 0.0, 0.95));`;

/** Currents that turn in eddies and never pile up: the slope of a smooth hill field, turned a quarter round on the sphere. */
const CURRENTS = /* glsl */ `
  vec3 e = vec3(0.02, 0.0, 0.0);
  #define HILL(p) (fbm((p) * 2.2 + 90.0, 3) + 0.35 * fbm((p) * 6.0 + 50.0, 2))
  vec3 slope = vec3(HILL(at + e.xyy) - HILL(at - e.xyy), HILL(at + e.yxy) - HILL(at - e.yxy), HILL(at + e.yyx) - HILL(at - e.yyx)) / 0.04;
  vec3 way = cross(d, slope);
  gl_FragColor = vec4(clamp(way * 0.28, -0.5, 0.5) + 0.5, 1.0);`;
