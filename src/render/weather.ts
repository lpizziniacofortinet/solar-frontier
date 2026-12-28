import * as THREE from 'three';
import { takesShade } from './ContactShade';
import { cutsOut } from './cutouts';
import { grain } from './grain';
import type { Bounce } from './structures/Bounce';

/** What stands round a ship or a structure, in its own axes and metres. All its finishes share one of these. */
export class Surroundings {
  readonly uniforms = {
    uGrain: { value: grain() },
    uEye: { value: new THREE.Vector3() },
    uSunAt: { value: new THREE.Vector3(0, 1, 0) },
    /** Towards the nearest world; w is the sine of its apparent radius. */
    uWorldAt: { value: new THREE.Vector4(0, -1, 0, 0) },
    uWorldLight: { value: new THREE.Color(0, 0, 0) },
    uAirLight: { value: new THREE.Color(0, 0, 0) },
    /** Dust of the place, and how much of it lies about. */
    uSoil: { value: new THREE.Vector4(0.5, 0.45, 0.4, 0) },
    uBounce: { value: null as THREE.Data3DTexture | null },
    uBounceLow: { value: new THREE.Vector3() },
    uBounceSize: { value: new THREE.Vector3(1, 1, 1) },
    /** How far the light map has faded in, and its cell in metres. */
    /** How strong lamps look: by day the eye hardly sees their light, at night it is all there is. */
    uLamps: { value: 1 },
    uBounceSeen: { value: new THREE.Vector2(0, 1) },
  };

  light(b: Bounce): void {
    this.uniforms.uBounce.value = b.texture;
    this.uniforms.uBounceLow.value.copy(b.low);
    this.uniforms.uBounceSize.value.copy(b.size);
    this.uniforms.uBounceSeen.value.y = b.cell;
  }

  /** `turn` carries the thing's own axes to the world's. Everything else is given in the world's axes; `eye` is in metres from the thing. */
  look(turn: THREE.Quaternion, eye: THREE.Vector3, sun: THREE.Vector3, world: THREE.Vector3, worldSize: number, worldLight: THREE.Color, air: THREE.Color): void {
    const back = turn.clone().invert(), u = this.uniforms;
    u.uEye.value.copy(eye).applyQuaternion(back);
    u.uSunAt.value.copy(sun).applyQuaternion(back);
    const w = world.clone().applyQuaternion(back);
    u.uWorldAt.value.set(w.x, w.y, w.z, worldSize);
    u.uWorldLight.value.copy(worldLight);
    u.uAirLight.value.copy(air);
  }
}

export interface Finish {
  /** How much dirt gathers on it, 0 to 1. */
  grime?: number;
  /** Relief of its own, as rock and ice have. */
  rough?: number;
  /** It was cut from smooth plate or glass, so it mirrors what is round it. */
  mirror?: number;
  /** Dust settles on it. */
  dusty?: boolean;
}

const HEAD = /* glsl */ `
  varying vec3 vOwn;
  uniform mediump sampler3D uGrain; uniform mediump sampler3D uBounce;
  uniform vec3 uEye, uSunAt, uWorldLight, uAirLight, uBounceLow, uBounceSize;
  uniform float uLamps; uniform vec4 uWorldAt, uSoil; uniform vec2 uBounceSeen;
  vec3 ownNormal; float grime, closed, sheen; vec3 spill;
  /** What a mirror would show in a direction: the lit world, the air above the ground, or empty space. */
  vec3 around(vec3 d, float blur) {
    float world = smoothstep(-blur, blur, dot(d, uWorldAt.xyz) - sqrt(max(0.0, 1.0 - uWorldAt.w * uWorldAt.w)));
    float bands = 0.72 + 0.56 * texture(uGrain, d * vec3(0.35, 1.1, 0.35)).a;
    vec3 sky = uAirLight * (0.65 + 0.9 * pow(1.0 - clamp(-dot(d, uWorldAt.xyz), 0.0, 1.0), 3.0)) + vec3(0.006, 0.007, 0.010);
    return mix(sky, uWorldLight * bands, world * step(0.001, uWorldAt.w));
  }`;

/**
 * Adds to a standard material what makes a big thing look used and present: finer plates, streaks
 * of dirt, dust at its foot, shaded corners, lamplight on the walls, and reflections of the sky
 * and the nearest world.
 */
export function weathered<M extends THREE.MeshStandardMaterial>(material: M, around: Surroundings, finish: Finish = {}): M {
  const { grime = 0.6, rough = 0, mirror = 0, dusty = true } = finish;
  material.customProgramCacheKey = () => `weathered ${grime} ${rough} ${mirror} ${dusty} ${!!material.alphaMap}`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, around.uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOwn;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOwn = position;');
    takesShade(shader);
    if (material.alphaMap) cutsOut(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${HEAD}`)
      .replace('#include <map_fragment>', /* glsl */ `
        ownNormal = normalize(cross(dFdx(vOwn), dFdy(vOwn)));
        #ifdef USE_MAP
          // The large plates are softened, and the same sheet laid again much smaller gives them detail close by.
          vec3 broad = texture2D(map, vMapUv).rgb, small = texture2D(map, vMapUv * 5.0 + 0.31).rgb;
          float bare = dot(broad, vec3(0.333));
          diffuseColor.rgb *= mix(broad, vec3(0.62), 0.30) * (0.55 + 0.72 * small.g);
          sheen = small.g;
        #else
          sheen = 0.6;
        #endif
        // Dirt runs down the walls in streaks and gathers in blotches.
        vec4 cloud = texture(uGrain, vOwn * 0.013), run = texture(uGrain, vOwn * vec3(0.23, 0.012, 0.23) + 0.4);
        vec4 speck = texture(uGrain, vOwn * 0.19);
        float wall = 1.0 - abs(ownNormal.y);
        grime = clamp(smoothstep(0.42, 0.80, run.a) * wall * 0.7 + smoothstep(0.45, 0.95, cloud.a * 0.8 + speck.a * 0.25) * 0.5, 0.0, 1.0) * ${grime.toFixed(3)};
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.50, 0.45, 0.40), grime);
        diffuseColor.rgb *= 0.90 + 0.22 * cloud.a;
        // Dust from the ground lies on the lower walls and on whatever faces up.
        float dust = ${dusty ? 'uSoil.w' : '0.0'} * clamp(exp(-max(vOwn.y, 0.0) / 9.0) * (0.35 + 0.8 * speck.a) + max(ownNormal.y, 0.0) * 0.45 * smoothstep(0.35, 0.7, cloud.a), 0.0, 0.85);
        diffuseColor.rgb = mix(diffuseColor.rgb, uSoil.rgb * (0.7 + 0.5 * speck.a), dust);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor * (0.72 + 0.42 * sheen + 0.7 * grime) + dust * 0.4, 0.06, 1.0);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        ${rough ? `{
          vec3 slope = (texture(uGrain, vOwn * 0.035).rgb - 0.5) + (texture(uGrain, vOwn * 0.14).rgb - 0.5) * 0.8 + (texture(uGrain, vOwn * 0.61).rgb - 0.5) * 0.6;
          slope -= ownNormal * dot(slope, ownNormal);
          ownNormal = normalize(ownNormal - slope * ${rough.toFixed(3)});
          // From the thing's own axes to the view's, by way of the screen, which both are known on.
          normal = normalize(normal - ${rough.toFixed(3)} * (ownToView * slope));
        }` : ''}`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        ${rough ? `vec3 ownX = normalize(dFdx(vOwn)), viewX = normalize(dFdx(-vViewPosition));
        mat3 ownToView = mat3(viewX, normal, cross(viewX, normal)) * transpose(mat3(ownX, ownNormal, cross(ownX, ownNormal)));` : ''}`)
      .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
        closed = 0.0; spill = vec3(0.0);
        if (uBounceSeen.x > 0.0) {
          vec3 near = (vOwn + ownNormal * uBounceSeen.y * 1.3 - uBounceLow) / uBounceSize, wide = (vOwn + ownNormal * uBounceSeen.y * 3.2 - uBounceLow) / uBounceSize;
          vec4 a = texture(uBounce, near), b = texture(uBounce, wide);
          closed = clamp((a.a - 0.10) * 0.9 + b.a * 0.8, 0.0, 0.88) * uBounceSeen.x;
          spill = (a.rgb * a.rgb * 0.65 + b.rgb * b.rgb * 0.35) * uBounceSeen.x * uLamps;
        }
        float open = 1.0 - closed;
        reflectedLight.indirectDiffuse *= open * open;
        reflectedLight.directDiffuse *= 1.0 - closed * 0.35;
        reflectedLight.directSpecular *= 1.0 - closed * 0.6;
        // Light from the world below, wrapped round as from something large.
        float facing = clamp(dot(ownNormal, uWorldAt.xyz) * 0.6 + 0.4 * uWorldAt.w, 0.0, 1.0);
        reflectedLight.indirectDiffuse += diffuseColor.rgb * (uWorldLight * facing * uWorldAt.w * uWorldAt.w * 0.55 * open + spill * 1.7);
        // Each plate is a little out of true, so that a wall never mirrors as one sheet.
        vec3 bent = normalize(ownNormal + (texture(uGrain, vOwn * 0.021).rgb - 0.5) * 0.10 + (sheen - 0.75) * 0.05);
        vec3 toEye = normalize(uEye - vOwn);
        float grazing = pow(1.0 - clamp(dot(bent, toEye), 0.0, 1.0), 5.0), gloss = 1.0 - roughnessFactor;
        vec3 base = mix(vec3(0.04), diffuseColor.rgb, metalnessFactor) + ${mirror.toFixed(3)};
        vec3 mirrored = around(reflect(-toEye, bent), 0.06 + 0.7 * roughnessFactor);
        reflectedLight.indirectSpecular += mirrored * (base + (1.0 - base) * grazing * gloss) * (0.35 + 0.65 * gloss) * open + spill * base * gloss;`);
  };
  return material;
}

/** Lamps and windows: brighter than white, each a little different, so that they glow. */
export function lit(color: number, power: number, varied = false): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power) });
  if (varied) {
    material.customProgramCacheKey = () => 'varied';
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float seed; varying float vSeed;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSeed = seed;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vSeed;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          diffuseColor.rgb *= 0.35 + 1.1 * fract(vSeed * 7.31);
          diffuseColor.rgb *= mix(vec3(1.08, 0.94, 0.76), vec3(0.88, 1.0, 1.16), step(0.72, fract(vSeed * 3.17)));`);
    };
  }
  return material;
}
