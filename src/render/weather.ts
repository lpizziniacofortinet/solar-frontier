import * as THREE from 'three';
import { takesShade } from './ContactShade';
import { cutsOut } from './cutouts';
import { grain } from './grain';
import { takesReflections } from './Reflections';
import type { Bounce } from './structures/Bounce';

/** Whether surfaces show their finest wear. Low leaves it out. */
export const FINE = { value: 1 };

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
    /** The way it flies through air, and how close its hull is to burning: 0 is cool, 1 is all it stands. */
    uBurn: { value: new THREE.Vector4(0, 0, -1, 0) },
    uFine: FINE,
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
  /** How far its paint is chipped and scratched down to the metal, 0 to 1. */
  chips?: number;
  /** Ceramic tiles against the heat of entry cover what faces down. */
  tiles?: boolean;
  /** Crinkled foil, as blankets against sunlight are made of. */
  foil?: boolean;
  /** The hull glows when the air burns it. */
  burns?: boolean;
  /** Metal coloured by its own heat. The attribute `along` is 0 where it is hottest and 1 where it is coolest; the number, how hot it runs now. */
  bell?: { value: number };
  /** Pipes that carry waste heat, and how hot they run now. */
  pipes?: { value: number };
  /** Grown and not built: ribbed, pearly and veined. */
  grown?: boolean;
}

const HEAD = /* glsl */ `
  varying vec3 vOwn;
  uniform mediump sampler3D uGrain; uniform mediump sampler3D uBounce;
  uniform vec3 uEye, uSunAt, uWorldLight, uAirLight, uBounceLow, uBounceSize;
  uniform float uLamps, uFine; uniform vec4 uBurn; float metal, chip; vec3 ember;
  /** The colour of something that glows with heat, from dull red to nearly white. */
  vec3 heatGlow(float t) { return vec3(1.0, 0.09, 0.012) * smoothstep(0.0, 0.5, t) * 0.8 + vec3(1.2, 0.55, 0.12) * smoothstep(0.35, 0.9, t) + vec3(1.0, 1.1, 0.9) * smoothstep(0.8, 1.3, t); }
  uniform vec4 uWorldAt, uSoil; uniform vec2 uBounceSeen; uniform mat3 normalMatrix;
  vec3 ownNormal; float grime, closed, sheen; vec3 spill;
  /** What a mirror would show in a direction: the lit world, the air above the ground, or empty space. */
  vec3 around(vec3 d, float blur) {
    float world = smoothstep(-blur, blur, dot(d, uWorldAt.xyz) - sqrt(max(0.0, 1.0 - uWorldAt.w * uWorldAt.w)));
    float bands = 0.72 + 0.56 * texture(uGrain, d * vec3(0.35, 1.1, 0.35)).a;
    vec3 sky = uAirLight * (0.65 + 0.9 * pow(1.0 - clamp(-dot(d, uWorldAt.xyz), 0.0, 1.0), 3.0)) + vec3(0.006, 0.007, 0.010);
    return mix(sky, uWorldLight * bands, world * step(0.001, uWorldAt.w));
  }`;

/** Bare metal along the seams of the plates and in long scratches. Both fade out where they are finer than the pixels. */
const CHIPS = /* glsl */ `
  if (uFine > 0.5 && close < 0.4) {
    vec4 flake = texture(uGrain, vOwn * 0.83), fleck = texture(uGrain, vOwn * 3.9 + 0.3);
    #ifdef USE_MAP
      float seam = smoothstep(0.62, 0.40, bare);
    #else
      float seam = 0.3;
    #endif
    float worn = smoothstep(0.73, 0.77, flake.a * 0.42 + fleck.a * 0.58 + 0.13 * seam + (CHIPS - 0.5) * 0.12 + 0.16 * (cloud.a - 0.5));
    // Scratches run aft, as whatever makes them comes from ahead.
    vec4 line = texture(uGrain, vOwn * vec3(5.3, 5.3, 0.17) + 0.7);
    float scratch = smoothstep(0.80, 0.86, line.a + 0.12 * (speck.a - 0.5)) * smoothstep(0.012, 0.004, close) * CHIPS;
    chip = max(worn * smoothstep(0.4, 0.12, close), scratch * 0.7) * (1.0 - dust);
    // Primer shows round the edge of a chip, and metal in the middle.
    metal = chip * smoothstep(0.45, 0.9, chip);
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.21, 0.16, 0.12), vec3(0.47, 0.48, 0.50), metal), chip);
  }`;

/** Each tile was made by itself, so each is a little darker or lighter, and here and there one is new. */
const TILES = /* glsl */ `
  float under = smoothstep(-0.45, -0.62, ownNormal.y);
  if (under > 0.0) {
    vec2 grid = vOwn.xz / 0.42; grid.x += 0.5 * mod(floor(grid.y), 2.0);
    vec2 cell = floor(grid), in01 = abs(fract(grid) - 0.5); float own = fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
    float gap = smoothstep(0.455, 0.485, max(in01.x, in01.y)) * smoothstep(0.12, 0.03, close);
    vec3 tile = mix(vec3(0.030, 0.031, 0.034), vec3(0.075, 0.072, 0.068), own * own) * (0.7 + 0.6 * speck.a);
    tile = mix(tile, vec3(0.30, 0.29, 0.27), step(0.975, own));
    diffuseColor.rgb = mix(diffuseColor.rgb, tile * (1.0 - 0.75 * gap), under); metal *= 1.0 - under; sheen = mix(sheen, 1.15 - 0.3 * own, under);
  }`;

/** Hot metal keeps the colours that its heat gave it: straw, then purple, then blue. */
const BELL = /* glsl */ `
  float stain = clamp(1.0 - vAlong + (cloud.a - 0.5) * 0.3 + (speck.a - 0.5) * 0.25, 0.0, 1.0);
  vec3 temper = mix(vec3(1.0), vec3(1.05, 0.82, 0.52), smoothstep(0.12, 0.34, stain));
  temper = mix(temper, vec3(0.66, 0.44, 0.62), smoothstep(0.34, 0.54, stain));
  temper = mix(temper, vec3(0.40, 0.50, 0.80), smoothstep(0.54, 0.74, stain));
  temper = mix(temper, vec3(0.44, 0.42, 0.40), smoothstep(0.78, 0.98, stain));
  diffuseColor.rgb *= temper; metal = 0.8;
  ember = heatGlow(uHot * (0.95 - 0.95 * vAlong) + (speck.a - 0.5) * 0.12 * uHot) * (gl_FrontFacing ? 0.14 : 0.45);`;

const PIPES = /* glsl */ `
  float across = abs(fract(vOwn.z * 2.6) - 0.5) * 2.0, pipe = smoothstep(0.55, 0.1, across), detail = smoothstep(0.16, 0.05, close);
  pipe = mix(0.4, pipe, detail);
  diffuseColor.rgb *= 0.75 + 0.6 * pipe;
  ember = heatGlow(uHot * (0.12 + 0.30 * pipe + 0.45 * (speck.a - 0.5))) * 0.09;`;

const BURNS = /* glsl */ `
  if (uBurn.w > 0.0) {
    // What meets the air is hottest; the rest is warmed through the hull.
    float facingAir = clamp(dot(ownNormal, uBurn.xyz), 0.0, 1.0);
    ember += heatGlow(uBurn.w * (0.02 + 1.0 * pow(facingAir, 0.8) + 0.25 * (speck.a - 0.5) + 0.1 * (sheen - 0.7))) * 0.6;
    diffuseColor.rgb *= 1.0 - 0.5 * uBurn.w * facingAir;
  }`;

/** Ribs, mother-of-pearl that changes with the angle, and veins with a faint light in them. */
const GROWN = /* glsl */ `
  vec4 flesh = texture(uGrain, vOwn * 0.0061 + 0.2), pore = texture(uGrain, vOwn * 0.052);
  float rib = 0.5 + 0.5 * sin((vOwn.y * 0.55 + (vOwn.x + vOwn.z) * 0.09) + flesh.a * 9.0);
  float turned = abs(dot(ownNormal, normalize(uEye - vOwn)));
  vec3 pearl = 0.5 + 0.5 * cos(6.2832 * (turned * 0.9 + flesh.a * 1.3) + vec3(0.0, 2.1, 4.2));
  vec3 hue = diffuseColor.rgb;
  diffuseColor.rgb = mix(hue * 0.30, hue * 0.95, rib * rib) * mix(vec3(1.0), pearl * 1.6, 0.15) * (0.65 + 0.7 * pore.a);
  float vein = smoothstep(0.013, 0.0, abs(flesh.a - 0.52)) * smoothstep(0.5, 0.75, pore.a);
  ember = vec3(0.10, 0.52, 0.42) * vein * 0.3;
  sheen = 0.4 + 0.5 * rib; metal = 0.18;`;

/** Foil has creases of a hand's breadth, with flat faces between them. */
const FOLDS = '(floor(texture(uGrain, vOwn * 0.55).rgb * 6.0) / 6.0 - 0.42) * 1.1 + (texture(uGrain, vOwn * 1.9).rgb - 0.5) * 1.1';

/**
 * Adds to a standard material what makes a big thing look used and present: finer plates, streaks
 * of dirt, dust at its foot, shaded corners, lamplight on the walls, and reflections of the sky
 * and the nearest world.
 */
export function weathered<M extends THREE.MeshStandardMaterial>(material: M, around: Surroundings, finish: Finish = {}): M {
  const { grime = 0.6, rough = 0, mirror = 0, dusty = true, chips = 0, tiles = false, foil = false, burns = false, bell, pipes, grown = false } = finish;
  // Paint scatters what it reflects until nothing is left to see in it, and it covers most of what there is.
  const gleams = material.roughness < 0.5 && !material.alphaMap && !grown;
  material.customProgramCacheKey = () => `weathered ${gleams} ${grime} ${rough} ${mirror} ${dusty} ${!!material.alphaMap} ${chips} ${tiles} ${foil} ${burns} ${!!bell} ${!!pipes} ${grown}`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, around.uniforms);
    if (bell ?? pipes) shader.uniforms.uHot = bell ?? pipes!;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vOwn;${bell ? ' attribute float along; varying float vAlong;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvOwn = position;${bell ? ' vAlong = along;' : ''}`);
    takesShade(shader);
    if (gleams) takesReflections(shader);
    if (material.alphaMap) cutsOut(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${HEAD}\n${bell ? 'varying float vAlong;' : ''} ${bell ?? pipes ? 'uniform float uHot;' : ''}`)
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
        diffuseColor.rgb = mix(diffuseColor.rgb, uSoil.rgb * (0.7 + 0.5 * speck.a), dust);
        metal = 0.0; chip = 0.0; ember = vec3(0.0);
        float close = max(length(dFdx(vOwn)), length(dFdy(vOwn)));
        ${chips ? CHIPS.replaceAll('CHIPS', chips.toFixed(3)) : ''}
        ${tiles ? TILES : ''}
        ${foil ? `diffuseColor.rgb *= 0.72 + 0.5 * texture(uGrain, vOwn * 0.9).a; sheen = 0.9;` : ''}
        ${bell ? BELL : ''}
        ${pipes ? PIPES : ''}
        ${grown ? GROWN : ''}
        ${burns ? BURNS : ''}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = mix(metalnessFactor, 0.85, metal);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += ember;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor * (0.72 + 0.42 * sheen + 0.7 * grime) + dust * 0.4, 0.06, 1.0);
        roughnessFactor = mix(roughnessFactor, 0.34, metal);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        ${rough ? `{
          vec3 slope = ${foil ? FOLDS : '(texture(uGrain, vOwn * 0.035).rgb - 0.5) + (texture(uGrain, vOwn * 0.14).rgb - 0.5) * 0.8 + (texture(uGrain, vOwn * 0.61).rgb - 0.5) * 0.6'};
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
        vec3 bent = normalize(ownNormal + (texture(uGrain, vOwn * 0.021).rgb - 0.5) * ${mirror >= 0.08 ? '0.025' : '0.10 + (sheen - 0.75) * 0.05'});
        vec3 toEye = normalize(uEye - vOwn);
        float grazing = pow(1.0 - clamp(dot(bent, toEye), 0.0, 1.0), 5.0), gloss = 1.0 - roughnessFactor;
        vec3 base = mix(vec3(0.04), diffuseColor.rgb, metalnessFactor) + ${mirror.toFixed(3)};
        vec3 mirrored = around(reflect(-toEye, bent), 0.06 + 0.7 * roughnessFactor);
        vec3 share = (base + (1.0 - base) * grazing * gloss) * (0.35 + 0.65 * gloss);
        ${gleams ? `float worth = uShadeSeen * smoothstep(0.03, 0.055, max(share.r, max(share.g, share.b)));
        if (uRays > 0 && worth > 0.0) {
          vec3 lean = normalMatrix * (bent - ownNormal), from = -vViewPosition, facing = normalize(normal + lean * length(bent - ownNormal) / max(length(lean), 1e-9));
          vec4 seen = glimpse(from + normal * vViewPosition.z * 0.002, reflect(normalize(from), facing), roughnessFactor);
          reflectedLight.indirectSpecular += seen.rgb * share * seen.a * worth;
          mirrored *= 1.0 - seen.a * worth;
        }` : ''}
        reflectedLight.indirectSpecular += mirrored * share * open + spill * base * gloss;`);
  };
  return material;
}

/** Lamps and windows: brighter than white, each a little different, so that they glow. */
export function lit(color: number, power: number, varied = false): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power) });
  material.userData.solid = true;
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
