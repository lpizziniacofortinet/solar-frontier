import * as THREE from 'three';
import { STARS, starNamed } from '../data/catalogue';
import { BRIGHT_STARS } from '../data/stars';
import { lightYears, placeOf } from '../sim/Sector';
import { type Vec3, dot, length, normalize, scale, sub } from '../sim/math';
import { equatorialToSim } from '../sim/OrbitalMechanics';
import { NOISE, UV_TO_DIR } from './glsl';
import { NebulaView } from './NebulaView';

const STAR_COUNT = 16000;

/** Stars, the Milky Way and the Sun. The sky has no position, only direction. */
export class SkyView {
  readonly group = new THREE.Group();
  private readonly stars: THREE.ShaderMaterial;
  private readonly sunDisc: THREE.Mesh;
  /** Sunlit dust in the plane of the planets. It shows at a glance which way the ecliptic lies. */
  private readonly zodiac: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private readonly glow: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;

  /** The stars that a ship can jump to, which stand somewhere else in the sky of each other. */
  private readonly near: THREE.Points;
  /** The cloud that some other stars have in their sky. */
  readonly nebula: NebulaView;
  private sunRadius = 1;
  /** The colour of this star against the Sun's, and of its light on worlds, which is much paler. */
  private readonly hue = { value: new THREE.Color(1, 1, 1) };
  readonly starlight = new THREE.Color(1, 1, 1);

  constructor(renderer: THREE.WebGLRenderer) {
    this.stars = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 1 }, uDim: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute vec4 star; varying vec3 vColor; uniform float uScale, uDim;
        void main() {
          vColor = color * min(star.w, 1.0) * uDim;
          gl_PointSize = max(1.0, star.x * uScale);
          vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
          gl_Position = p.xyww;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          gl_FragColor = vec4(vColor * (exp(-d * d * 7.0) * 1.6) * smoothstep(1.0, 0.7, d), 1.0);
          #include <colorspace_fragment>
        }`,
      // Not marked transparent, so that three.js draws the stars before the planets.
      vertexColors: true, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false,
    });
    this.near = new THREE.Points(new THREE.BufferGeometry(), this.stars);
    this.near.renderOrder = -9;
    this.near.frustumCulled = false;
    const points = new THREE.Points(makeStars(), this.stars);
    points.renderOrder = -9;
    points.frustumCulled = false;

    const band = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), new THREE.ShaderMaterial({
      uniforms: { uMap: { value: bakeMilkyWay(renderer) }, uDim: this.stars.uniforms.uDim },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; }`,
      fragmentShader: `varying vec2 vUv; uniform sampler2D uMap; uniform float uDim; void main() { gl_FragColor = vec4(texture2D(uMap, vUv).rgb * uDim, 1.0); }`,
      side: THREE.BackSide, depthTest: false, depthWrite: false,
    }));
    band.renderOrder = -10;
    band.frustumCulled = false;

    this.zodiac = new THREE.Mesh(band.geometry, new THREE.ShaderMaterial({
      uniforms: { uSun: { value: new THREE.Vector3(1, 0, 0) }, uStrength: { value: 1 } },
      vertexShader: 'varying vec3 vDir; void main() { vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; }',
      fragmentShader: /* glsl */ `
        varying vec3 vDir; uniform vec3 uSun; uniform float uStrength;
        void main() {
          vec3 d = normalize(vDir);
          float away = acos(clamp(dot(d, uSun), -1.0, 1.0));
          float spread = 0.10 + 0.16 * away;
          float glow = exp(-pow(d.y / spread, 2.0)) * (0.30 * exp(-away * 2.6) + 0.030 * exp(-away * 0.7));
          // The faint return opposite the Sun, where dust is lit full on.
          glow += 0.014 * exp(-pow((3.14159 - away) * 3.0, 2.0));
          gl_FragColor = vec4(vec3(1.0, 0.86, 0.68) * glow * uStrength, 1.0);
        }`,
      side: THREE.BackSide, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false,
    }));
    this.zodiac.renderOrder = -8;
    this.zodiac.frustumCulled = false;

    this.sunDisc = new THREE.Mesh(new THREE.SphereGeometry(1, 160, 96), new THREE.ShaderMaterial({
      uniforms: { uTint: this.tint, uClose: this.close, uHue: this.hue, uPast: { value: null }, uAt: { value: new THREE.Vector4() } },
      vertexShader: /* glsl */ `
        #include <common>
        #include <logdepthbuf_pars_vertex>
        varying float vFacing; varying vec3 vAt;
        void main() {
          vAt = position;
          vec4 world = modelMatrix * vec4(position, 1.0);
          vFacing = dot(normalize(mat3(modelMatrix) * normal), normalize(-world.xyz));
          gl_Position = projectionMatrix * viewMatrix * world;
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: /* glsl */ `
        #include <common>
        #include <logdepthbuf_pars_fragment>
        varying float vFacing; varying vec3 vAt; uniform vec3 uTint, uHue; uniform float uClose;
        ${NOISE}
        void main() {
          #include <logdepthbuf_fragment>
          float limb = pow(max(vFacing, 0.0), 0.45);
          gl_FragColor = vec4(mix(vec3(1.0, 0.62, 0.28), vec3(1.0, 0.97, 0.9), limb) * mix(uTint, vec3(1.0), 0.15) * mix(uHue, vec3(1.0), 0.35 * limb) * 9.0, 1.0);
          if (uClose > 0.0) {
            // From close by the eye is shielded, and sees the grain of the surface and dark spots.
            vec3 p = normalize(vAt);
            float bend = fbm(p * 14.0, 4), grain = fbm(p * 90.0 + bend * 6.0, 5), broad = fbm(p * 22.0 + 7.0, 4);
            float spot = smoothstep(0.66, 0.76, fbm(p * 9.0 + 31.0, 5));
            vec3 near = mix(vec3(1.0, 0.24, 0.04), vec3(1.0, 0.62, 0.26), limb) * (0.3 + 0.75 * smoothstep(0.3, 0.75, grain)) * (0.5 + 0.8 * broad) * (1.0 - 0.8 * spot);
            // Hot stars are blinding white where the Sun is orange.
            near = mix(near * uHue, uHue * dot(near, vec3(0.5, 0.4, 0.3)) * 1.3, clamp(uHue.b - 1.0, 0.0, 1.0));
            gl_FragColor.rgb = mix(gl_FragColor.rgb, near, uClose);
          }
          #include <colorspace_fragment>
        }`,
    }));
    this.sunDisc.frustumCulled = false;

    // A billboard that faces the camera; its size follows the Sun's apparent size.
    this.glow = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { uCentre: { value: new THREE.Vector3() }, uSize: { value: 1 }, uDisc: { value: 0.1 }, uSeen: { value: 1 }, uClose: { value: 0 }, uTint: this.tint, uHue: this.hue, uPast: { value: null }, uAt: { value: new THREE.Vector4() } },
      vertexShader: /* glsl */ `
        varying vec2 vP; varying vec3 vLook; varying float vPast; uniform vec3 uCentre; uniform float uSize, uClose, uDisc; uniform sampler2D uPast; uniform vec4 uAt;
        void main() {
          vP = position.xy;
          // The glare goes when something stands before the star, by what the last frame found there.
          vPast = 1.0;
          if (uAt.z > 0.0 && uClose <= 0.0) {
            float across = uDisc * uSize * projectionMatrix[1][1] * 0.35; vPast = 0.0;
            for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) vPast += textureLod(uPast, clamp(uAt.xy + vec2(x, y) * across * vec2(uAt.w, 1.0), 0.0, 1.0), 0.0).a / 9.0;
          }
          if (uClose > 0.0) {
            // The Sun fills much of the sky, so the whole view is covered and the angle is worked out for each point.
            gl_Position = vec4(position.xy, 1.0, 1.0);
            vLook = vec3(position.x / projectionMatrix[0][0], position.y / projectionMatrix[1][1], -1.0);
            return;
          }
          vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * uCentre + vec3(position.xy * uSize, 0.0), 1.0);
          gl_Position = p.xyww;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vP; varying vec3 vLook; varying float vPast; uniform float uDisc, uSeen, uClose, uSize; uniform vec3 uTint, uCentre, uHue;
        void main() {
          float r = length(vP);
          if (uClose > 0.0) r = acos(clamp(dot(normalize(vLook), normalize(mat3(viewMatrix) * uCentre)), -1.0, 1.0)) / uSize;
          float edge = smoothstep(1.0, 0.3, r);
          float x = max(r / uDisc, 1.0);
          // From close by it is not a glare in the lens but fire along the limb.
          float corona = mix(0.95 / (x * x) + 0.11 / x, 0.9 * exp(-(x - 1.0) * 30.0) + 0.3 * exp(-(x - 1.0) * 5.0) + 0.012 / x, uClose) * (r < uDisc ? 1.0 - 0.95 * uClose : 1.0);
          float a = atan(vP.y, vP.x);
          float rays = pow(abs(sin(a * 3.0 + 0.4)), 40.0) * 0.16 / x;
          gl_FragColor = vec4(uTint * uHue * vec3(1.0, 0.80, 0.55) * (corona + rays * (1.0 - uClose)) * mix(vec3(1.0), vec3(1.0, 0.72, 0.5), uClose) * edge * uSeen * vPast, 1.0);
          #include <colorspace_fragment>
        }`,
      blending: THREE.AdditiveBlending, transparent: true, depthTest: false, depthWrite: false,
    }));
    this.glow.renderOrder = 5;
    this.glow.frustumCulled = false;
    this.nebula = new NebulaView(renderer, this.stars.uniforms.uDim as { value: number });
    this.group.add(band, points, this.nebula.mesh, this.near, this.zodiac, this.sunDisc, this.glow);
  }

  /** What stood before the star in the last frame, and where it is in the picture. */
  behind(past: THREE.Texture | null, at: { x: number; y: number } | null): void {
    const u = this.glow.material.uniforms, inside = !!past && !!at && at.x > 0 && at.x < 1 && at.y > 0 && at.y < 1;
    u.uPast.value = past;
    u.uAt.value.set(at?.x ?? 0, at?.y ?? 0, inside ? 1 : 0, window.innerHeight / window.innerWidth);
  }

  /** Show the sky of another star, which is `radius` km across the middle to the edge. */
  enter(starId: string, radius: number): void {
    this.sunRadius = radius;
    this.nebula.enter(starId);
    const star = starNamed(starId)!, own = new THREE.Color(star.color), sun = new THREE.Color(starNamed('sol')!.color);
    this.hue.value.setRGB(own.r / sun.r, own.g / sun.g, own.b / sun.b);
    const { r, g, b } = this.hue.value, most = Math.max(r, g, b);
    this.hue.value.multiplyScalar(1 / most ** 0.7);
    // Eyes get used to coloured light, so worlds look less red than their star.
    this.starlight.copy(this.hue.value).lerp(new THREE.Color(1, 1, 1), 0.5);
    this.near.geometry.dispose();
    this.near.geometry = starField((push) => {
      for (const s of STARS) if (s.id !== starId) push(normalize(sub(placeOf(s.id), placeOf(starId))), Math.min(4.6, 4.83 - 2.5 * Math.log10(s.light) + 5 * Math.log10(lightYears(starId, s.id) / 32.616)), WARMTH[s.kind[0]] ?? 0.6);
    });
  }

  /** 1 for a ship that skims the Sun, 0 for one at a planet. */
  private readonly close = { value: 0 };
  private readonly tint = { value: new THREE.Color(1, 1, 1) };

  /** `sunSeen` is the fraction of the Sun's disc that no body covers. `daylight`, 0 to 1, drowns the stars, and `sunlight` is what the air leaves of the Sun's colour. */
  update(camera: Vec3, sunSeen: number, pixelRatio: number, daylight: number, sunlight: THREE.Color): void {
    this.stars.uniforms.uDim.value = (1 - daylight) * (1 - 0.6 * Math.min(1, Math.max(0, this.sunRadius / length(camera) - 0.2) * 3));
    this.tint.value.copy(sunlight);
    const d = length(camera);
    this.sunDisc.position.set(-camera.x, -camera.y, -camera.z);
    const dir = scale(camera, -1 / d);
    // The Sun is always a disc, never just another star, even from Neptune.
    const angular = Math.hypot(this.sunRadius / d, 0.006);
    this.sunDisc.scale.setScalar(angular * d);
    const close = Math.min(1, Math.max(0, (angular - 0.2) / 0.35)), across = Math.asin(Math.min(1, angular));
    const size = Math.max(0.42, across * 9);
    this.zodiac.material.uniforms.uSun.value.set(dir.x, dir.y, dir.z);
    this.zodiac.material.uniforms.uStrength.value = (0.5 + 0.5 * Math.min(1, 1.5e6 / d)) * (1 - daylight) * (1 - close);
    const u = this.glow.material.uniforms;
    u.uCentre.value.set(dir.x, dir.y, dir.z);
    u.uSize.value = size;
    u.uDisc.value = across / size;
    u.uClose.value = this.close.value = close;
    u.uSeen.value = sunSeen;
    this.stars.uniforms.uScale.value = pixelRatio;
  }
}

/** Colour index of each class of star. */
const WARMTH: Record<string, number> = { D: 0, A: 0, F: 0.4, G: 0.65, K: 1.1, M: 1.6 };

type Push = (dir: Vec3, magnitude: number, bv: number) => void;
function starField(fill: (push: Push, count: () => number) => void): THREE.BufferGeometry {
  const position: number[] = [], color: number[] = [], star: number[] = [];
  const push = (dir: Vec3, magnitude: number, bv: number) => {
    position.push(dir.x, dir.y, dir.z);
    const warm = Math.min(1, Math.max(0, (bv + 0.2) / 1.8));
    color.push(0.75 + 0.25 * Math.min(1, warm * 2), 0.86 + 0.08 * Math.sin(warm * 3) - 0.18 * warm, 1.0 - 0.5 * warm);
    const flux = Math.pow(10, -0.4 * (magnitude - 1.6));
    star.push(1.5 + 2.3 * Math.pow(flux, 0.42), 0, 0, 0.2 + 0.95 * Math.pow(flux, 0.45));
  };
  fill(push, () => position.length / 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  g.setAttribute('star', new THREE.Float32BufferAttribute(star, 4));
  return g;
}

const makeStars = (): THREE.BufferGeometry => starField((push, count) => {
  let seed = 12345;
  const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  // Those that are near enough to jump to are drawn apart.
  const near = STARS.filter((s) => s.id !== 'sol').map((s) => normalize(placeOf(s.id)));
  for (const [ra, dec, mag, bv] of BRIGHT_STARS) { const at = equatorialToSim(ra * 15, dec); if (!near.some((n) => dot(n, at) > 0.9998)) push(at, mag, bv); }
  const pole = equatorialToSim(192.86, 27.13);
  while (count() < STAR_COUNT) {
    const y = random() * 2 - 1, a = random() * Math.PI * 2, r = Math.sqrt(1 - y * y);
    const dir = { x: r * Math.cos(a), y, z: r * Math.sin(a) };
    const b = dir.x * pole.x + dir.y * pole.y + dir.z * pole.z;
    // Faint stars crowd towards the galactic plane.
    if (random() > 0.22 + 0.78 * Math.exp(-b * b * 18)) continue;
    push(dir, 6.9 + Math.log10(random() + 1e-4) * 2.1, random() ** 1.4 * 1.9 - 0.3);
  }
});

function bakeMilkyWay(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pole = equatorialToSim(192.86, 27.13), centre = equatorialToSim(266.4, -28.94);
  const target = new THREE.WebGLRenderTarget(4096, 2048, { depthBuffer: false, wrapS: THREE.RepeatWrapping });
  const material = new THREE.ShaderMaterial({
    uniforms: { uPole: { value: new THREE.Vector3(pole.x, pole.y, pole.z) }, uCore: { value: new THREE.Vector3(centre.x, centre.y, centre.z) } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      precision highp float; precision highp int;
      varying vec2 vUv; uniform vec3 uPole, uCore;
      ${NOISE}
      ${UV_TO_DIR}
      void main() {
        vec3 p = uvToDir(vUv);
        float n = fbm(p * 3.0, 5), core = max(dot(p, uCore), 0.0);
        float b = dot(p, uPole) + (n - 0.5) * 0.07;
        float width = 0.10 + 0.12 * core * core * core;
        float band = exp(-pow(b / width, 2.0));
        // Unresolved stars, brightest towards the core and thinning out, in soft clouds.
        float clouds = 0.55 + 0.75 * smoothstep(0.35, 0.72, fbm(p * 9.0 + n * 2.0, 8));
        float glow = band * (0.22 + 0.85 * pow(core, 1.8)) * clouds;
        // Lanes of dust along the middle, with fine threads that branch off them.
        vec3 bend = vec3(fbm(p * 6.0, 5), fbm(p * 6.0 + 5.0, 5), fbm(p * 6.0 + 9.0, 5)) - 0.5;
        float threads = ridged(p * 13.0 + bend * 4.0, 8), mass = fbm(p * 5.5 + bend + 20.0, 8);
        float lane = smoothstep(0.42, 0.60, mass * 0.7 + threads * 0.3) * exp(-pow((b + 0.010) / 0.060, 2.0));
        float wisps = smoothstep(0.62, 0.86, threads) * smoothstep(0.42, 0.60, mass) * exp(-pow(b / 0.13, 2.0));
        glow *= (1.0 - 0.88 * lane) * (1.0 - 0.45 * wisps);
        // Star dust too fine to be points.
        glow *= 0.86 + 0.5 * pow(hash(ivec3(gl_FragCoord.xy, 3)), 9.0) * band;
        vec3 c = mix(vec3(0.13, 0.15, 0.20), vec3(0.33, 0.28, 0.22), smoothstep(0.1, 0.95, core)) * glow * 0.42;
        float ember = smoothstep(0.70, 0.86, fbm(p * 7.0 + 70.0, 7)) * exp(-pow(b / 0.10, 2.0));
        c += vec3(0.075, 0.018, 0.026) * ember;
        c += vec3(0.007, 0.009, 0.015);
        // A little grain hides banding in the dark gradient.
        gl_FragColor = vec4(c + (hash(ivec3(gl_FragCoord.xy, 7)) - 0.5) / 255.0, 1.0);
      }`,
    depthTest: false, depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(quad);
  renderer.setRenderTarget(target);
  renderer.render(scene, new THREE.Camera());
  renderer.setRenderTarget(null);
  quad.geometry.dispose();
  material.dispose();
  return target.texture;
}
