import * as THREE from 'three';
import { EARTH_LAND } from '../data/earthLand';
import type { Style } from '../data/looks';
import type { CelestialBody } from '../sim/CelestialBody';
import { LAND_HEIGHT, LAND_WIDTH, landField } from '../sim/Terrain';
import { NOISE, UV_TO_DIR } from './glsl';

const STYLES = [
  'mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune',
  'moon', 'phobos', 'deimos', 'europa', 'ganymede', 'callisto', 'titan', 'enceladus', 'ceres',
];
/** Made-up worlds are painted by kind, with colours and a seed of their own. */
const MADE_UP: Style[] = ['rock', 'desert', 'ocean', 'ice', 'lava', 'shroud', 'giant'];
const CLOUDS = 99;

/**
 * Colour is stored sRGB-encoded in rgb. Alpha is height, used for relief shading;
 * on Earth, alpha below 0.3 is sea.
 */
const FRAGMENT = /* glsl */ `
precision highp float;
precision highp int;
varying vec2 vUv;
uniform sampler2D uLand;
uniform vec3 uDark, uLight, uAccent, uTurn; uniform float uDetail; uniform int uSeed;
${NOISE}
${UV_TO_DIR}

// Crater field: rgb-independent height in x, bright ejecta in y.
vec2 craters(vec3 p, float freq, float density) {
  vec3 q = p * freq; ivec3 cell = ivec3(floor(q)); vec2 sum = vec2(0.0);
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
    ivec3 c = cell + ivec3(x, y, z); vec3 h = hash3(c);
    float seed = hash(c + ivec3(91, 17, 53));
    if (seed > density) continue;
    vec3 centre = normalize((vec3(c) + h) / freq);
    float radius = (0.12 + 0.4 * h.x * h.x) / freq;
    float d = length(p - centre) / radius;
    float bowl = d < 1.0 ? -0.8 * (1.0 - d * d) : 0.0;
    float rim = exp(-pow((d - 1.0) * 5.0, 2.0)) * 0.5;
    sum.x += (bowl + rim) * (0.4 + 0.6 * h.y);
    sum.y += exp(-d * 1.1) * step(0.88, h.z) * step(0.25, h.x);
  }
  return sum;
}
vec2 craterField(vec3 p, float base, float density) {
  vec2 s = craters(p, base, density) + craters(p, base * 2.3, density) * 0.7
         + craters(p, base * 5.1, density) * 0.45 + craters(p, base * 11.0, density) * 0.3;
  return s;
}
vec4 rocky(vec3 p, vec3 dark, vec3 light, float base, float density, float mottle) {
  float n = fbm(p * 2.2 + 4.0, 7);
  vec2 c = craterField(p, base, density);
  float tone = clamp(0.5 + (n - 0.5) * mottle + c.x * 0.22 + c.y * 0.5 + (fbm(p * 24.0, 4) - 0.5) * 0.25, 0.0, 1.0);
  return vec4(mix(dark, light, tone), clamp(0.55 + c.x * 0.22 + (n - 0.5) * 0.3, 0.0, 1.0));
}
float spot(vec3 p, float lonDeg, float latDeg, vec2 size) {
  float lat = asin(clamp(p.y, -1.0, 1.0)), lon = atan(-p.z, p.x);
  float dl = mod(lon - radians(lonDeg) + 3.14159, 6.28318) - 3.14159;
  return length(vec2(dl * cos(lat), lat - radians(latDeg)) / size);
}

void main() {
  vec3 p = uvToDir(vUv);
  float lat = asin(clamp(p.y, -1.0, 1.0));
  vec3 col = vec3(0.5); float h = 0.5;

#if STYLE == 99 // clouds of Earth
    // Weather systems: the air turns round each low, the other way south of the equator.
    vec3 q = p;
    float eyes = 0.0;
    for (int i = 0; i < 16; i++) {
      vec3 h = hash3(ivec3(i, 3, 11 + uSeed)); float side = i % 2 == 0 ? 1.0 : -1.0;
      float la = side * (0.42 + 0.55 * h.x), lo = h.y * 6.2832, size = 0.13 + 0.17 * h.z;
      vec3 c = vec3(cos(la) * cos(lo), sin(la), cos(la) * sin(lo));
      float d = length(p - c) / size, turn = side * 3.4 * exp(-d * 1.5);
      if (d > 4.0) continue;
      q = mix(q * cos(turn) + cross(c, q) * sin(turn) + c * dot(c, q) * (1.0 - cos(turn)), q, smoothstep(2.5, 4.0, d));
      // Spiral arms round a small clear eye.
      vec3 e = normalize(cross(vec3(0.0, 1.0, 0.0), c)), away = p - c;
      float angle = atan(dot(away, cross(c, e)), dot(away, e));
      eyes += (0.20 * exp(-d * d * 1.4) + 0.13 * exp(-d * 1.1) * sin(angle * 2.0 * side + log(d + 0.05) * 5.0)) * smoothstep(0.03, 0.12, d);
    }
    vec3 w = vec3(fbm(q * 2.2 + float(uSeed), 5), fbm(q * 2.2 + 9.0, 5), fbm(q * 2.2 + 17.0, 5)) - 0.5;
    float belt = 0.11 * cos(lat * 6.0) - 0.05 * exp(-pow((abs(lat) - 0.42) * 6.0, 2.0)) + 0.05 * smoothstep(0.7, 1.2, abs(lat));
    float bank = fbm(q * vec3(2.6, 4.6, 2.6) + w * 1.1 + 5.0 + float(uSeed), 9) + belt + eyes;
    float streaks = ridged(q * vec3(6.0, 15.0, 6.0) + w * 5.0 + 30.0, 6);
    float thick = smoothstep(0.52, 0.76, bank), thin = smoothstep(0.44, 0.66, bank) * smoothstep(0.55, 0.85, streaks);
    // Fair-weather cloud over the tropics: fields of small puffs.
    float puffs = smoothstep(0.56, 0.72, fbm(p * 46.0, 5)) * smoothstep(0.50, 0.62, fbm(p * 4.0 + 60.0, 4)) * (1.0 - smoothstep(0.5, 0.9, abs(lat)));
    float c = max(thick * (0.62 + 0.45 * fbm(q * 22.0, 5)), max(thin * 0.45, puffs * 0.6));
    col = vec3(c); h = 1.0;
#elif STYLE == 0 // Mercury
    vec4 r = rocky(p, vec3(0.32, 0.29, 0.27), vec3(0.72, 0.67, 0.61), 5.0, 0.6, 1.2); col = r.rgb; h = r.a;
#elif STYLE == 1 // Venus: chevron-shaped cloud bands
    vec3 q = p; q.y += 0.28 * abs(p.y) * fbm(p * 1.5, 3); 
    float n = fbm(vec3(q.x * 1.4, q.y * 5.0, q.z * 1.4) + 1.6 * fbm(p * 2.0 + 3.0, 5), 7);
    col = mix(vec3(0.72, 0.56, 0.34), vec3(0.96, 0.89, 0.72), smoothstep(0.25, 0.75, n)); 
#elif STYLE == 2 // Earth
    vec2 wob = (vec2(fbm(p * 22.0, 5), fbm(p * 22.0 + 31.0, 5)) - 0.5) * vec2(0.010 / max(cos(lat), 0.2), 0.020);
    float land = smoothstep(0.42, 0.58, texture2D(uLand, vUv + wob).r);
    float n = fbm(p * 4.0, 7), fine = fbm(p * 26.0, 5);
    float mount = pow(ridged(p * 5.0 + 2.0, 6), 3.0);
    float al = abs(lat) + (n - 0.5) * 0.35;
    vec3 forest = mix(vec3(0.13, 0.25, 0.10), vec3(0.24, 0.35, 0.15), fine);
    vec3 desert = mix(vec3(0.62, 0.50, 0.33), vec3(0.78, 0.67, 0.47), fine);
    vec3 taiga = mix(vec3(0.20, 0.27, 0.17), vec3(0.38, 0.39, 0.27), fine);
    float lon = degrees(atan(-p.z, p.x)), ld = degrees(lat);
    // Deserts follow the dry belts, then the Sahara, Arabia, central Asia and Australia by position.
    float dry = smoothstep(0.17, 0.32, abs(lat)) * (1.0 - smoothstep(0.52, 0.72, abs(lat))) * smoothstep(0.42, 0.62, n);
    dry = max(dry, smoothstep(14.0, 18.5, ld) * (1.0 - smoothstep(31.0, 36.0, ld)) * smoothstep(-20.0, -14.0, lon) * (1.0 - smoothstep(55.0, 74.0, lon)));
    dry = max(dry, 0.8 * smoothstep(1.0, 0.3, length(vec2((lon - 95.0) / 28.0, (ld - 41.0) / 7.0))));
    dry = max(dry, 0.9 * smoothstep(1.1, 0.4, length(vec2((lon - 131.0) / 17.0, (ld + 25.0) / 7.5))));
    vec3 ground = mix(forest, desert, clamp(dry, 0.0, 1.0));
    ground = mix(ground, taiga, smoothstep(0.75, 1.0, al));
    ground = mix(ground, vec3(0.42, 0.36, 0.28), smoothstep(0.4, 0.75, mount) * 0.7);
    float ice = smoothstep(1.08, 1.2, al);
    ice = max(ice, smoothstep(-60.0, -65.0, ld));
    ice = max(ice, smoothstep(1.0, 0.75, length(vec2((lon + 41.0) / 17.0, (ld - 73.0) / 12.0))));
    ground = mix(ground, vec3(0.90, 0.93, 0.95), ice);
    float shelf = texture2D(uLand, vUv + wob, 4.0).r;
    vec3 sea = mix(vec3(0.025, 0.075, 0.19), vec3(0.06, 0.24, 0.36), smoothstep(0.05, 0.7, shelf));
    sea = mix(sea, vec3(0.82, 0.88, 0.92), smoothstep(1.32, 1.40, al));
    col = mix(sea, ground, land);
    h = land > 0.5 ? 0.45 + 0.5 * mount : 0.1;
#elif STYLE == 3 // Mars
    vec3 drift = vec3(fbm(p * 2.4, 5), fbm(p * 2.4 + 7.0, 5), fbm(p * 2.4 + 15.0, 5)) - 0.5;
    float n = fbm(p * 2.0 + 1.0, 8), m = fbm(p * 2.7 + drift * 1.6 + 12.0, 9), fine = fbm(p * 17.0 + drift * 3.0, 6);
    col = mix(vec3(0.62, 0.36, 0.22), vec3(0.84, 0.62, 0.43), smoothstep(0.25, 0.75, n * 0.75 + fine * 0.25));
    // Dark basalt plains in the south and along the equator, with dust blown across them in streaks.
    float dark = smoothstep(0.47, 0.62, m + 0.13 * exp(-pow((lat + 0.38) * 2.6, 2.0)) - 0.06 * smoothstep(0.2, 0.9, lat));
    float dust = fbm(vec3(p.x * 6.0, p.y * 20.0, p.z * 6.0) + drift * 6.0, 6);
    dark *= 0.35 + 0.65 * smoothstep(0.62, 0.38, dust);
    col = mix(col, mix(vec3(0.22, 0.15, 0.125), vec3(0.40, 0.25, 0.18), fine), dark * 0.85);
    vec2 c = craterField(p, 9.0, 0.30 + 0.25 * smoothstep(0.1, -0.5, p.y)) + craters(p, 60.0, 0.4) * 0.35;
    col *= 1.0 + c.x * 0.13;
    float rock = ridged(p * 7.0 + drift * 2.0, 7);
    h = 0.5 + c.x * 0.12 + (n - 0.5) * 0.35 + (rock - 0.6) * 0.18 * smoothstep(0.35, -0.2, p.y);
    // Hellas, a wide pale basin.
    float hellas = spot(p, 70.0, -42.0, vec2(0.30, 0.22));
    col = mix(col, vec3(0.80, 0.58, 0.40), smoothstep(1.05, 0.7, hellas) * 0.7); h += 0.10 * exp(-pow((hellas - 1.0) * 6.0, 2.0)) - 0.08 * smoothstep(1.0, 0.8, hellas);
    // Valles Marineris: a main trench with side canyons, then the Tharsis volcanoes and Olympus Mons.
    float wander = fbm(p * 9.0, 5) - 0.5, side = fbm(p * 34.0, 5) - 0.5;
    float d = spot(p, -65.0, -9.0 + 7.0 * wander, vec2(0.46, 0.030 + 0.022 * side));
    float d2 = spot(p, -72.0, -5.5 + 5.0 * wander, vec2(0.20, 0.014 + 0.012 * side));
    float cut = max(smoothstep(1.12, 0.75, d), 0.8 * smoothstep(1.15, 0.7, d2));
    col = mix(col, mix(vec3(0.30, 0.15, 0.10), vec3(0.50, 0.29, 0.19), fine), cut * 0.85); h -= cut * 0.30;
    float vol = 0.0;
    for (int i = 0; i < 4; i++) {
      vec3 v = i == 0 ? vec3(-134.0, 18.0, 0.115) : i == 1 ? vec3(-104.0, 11.0, 0.07) : i == 2 ? vec3(-113.0, 1.0, 0.07) : vec3(-120.0, -9.0, 0.07);
      float r = spot(p, v.x, v.y, vec2(v.z)) + 0.12 * (fbm(p * 30.0, 4) - 0.5);
      float cone = smoothstep(1.0, 0.0, r) - 0.5 * smoothstep(0.17, 0.10, r);
      vol += cone; h += 0.10 * smoothstep(1.02, 0.94, r);
      col = mix(col, vec3(0.70, 0.47, 0.33) * (0.9 + 0.25 * fine), smoothstep(1.05, 0.85, r) * 0.6);
    }
    h += vol * 0.32;
    // Layered polar ice, cut by spiral troughs.
    float lon = atan(-p.z, p.x), pole = abs(lat) + (m - 0.5) * 0.16 * step(0.0, lat) + (fine - 0.5) * 0.05;
    float trough = smoothstep(0.35, 0.75, sin(lon * 2.0 + (1.5708 - abs(lat)) * 55.0 + wander * 4.0));
    float cap = max(smoothstep(1.33, 1.37, pole) * step(0.0, lat), smoothstep(1.42, 1.46, pole) * step(lat, 0.0));
    col = mix(col, mix(vec3(0.95, 0.94, 0.92), vec3(0.74, 0.52, 0.40), trough * 0.55 * smoothstep(1.55, 1.42, pole)), cap); h += cap * 0.08;
#elif STYLE == 4 // Jupiter
    // Jet streams shear the cloud decks: noise is stretched along the belts and folded where they meet.
    float shear = sin(lat * 21.0 + 0.6);
    vec3 f = vec3(p.x, p.y * 3.0, p.z);
    float a1 = fbm(f * 5.0, 6) - 0.5, a2 = fbm(f * 11.0 + a1 * 2.5 + 8.0, 6) - 0.5;
    float grs = spot(p, 60.0, -22.0, vec2(0.23, 0.115)), swirl = exp(-grs * grs * 0.6);
    float y = lat + a1 * 0.055 + a2 * 0.038 * (0.6 + 0.4 * shear) + 0.05 * swirl * sin(grs * 6.0);
    float bands = 0.5 + 0.5 * sin(y * 21.0 + 1.2 * sin(y * 8.0) + 0.6);
    float fine = fbm(vec3(p.x * 3.5, y * 60.0, p.z * 3.5) + a2 * 4.0, 7), threads = ridged(vec3(p.x * 7.0, y * 46.0, p.z * 7.0) + a2 * 7.0, 6);
    col = mix(vec3(0.66, 0.50, 0.37), vec3(0.93, 0.89, 0.81), smoothstep(0.1, 0.9, bands * 0.55 + fine * 0.5));
    float belt = exp(-pow((y - 0.23) * 11.0, 2.0)) + 0.95 * exp(-pow((y + 0.19) * 13.0, 2.0)) + 0.4 * exp(-pow((y - 0.52) * 20.0, 2.0)) + 0.35 * exp(-pow((y + 0.55) * 18.0, 2.0));
    col = mix(col, mix(vec3(0.47, 0.27, 0.17), vec3(0.72, 0.49, 0.33), fine), clamp(belt, 0.0, 1.0) * (0.45 + threads * 0.5));
    // Blue-grey hot spots along the northern edge of the equator, with plumes trailing from them.
    float hot = smoothstep(0.55, 0.8, noise(vec3(p.x * 4.0, 3.0, p.z * 4.0) + a1)) * exp(-pow((y - 0.115) * 34.0, 2.0));
    col = mix(col, vec3(0.40, 0.43, 0.49), hot * 0.7);
    // Strings of small white and brown ovals.
    for (int i = 0; i < 22; i++) {
      vec3 h = hash3(ivec3(i, 5, 2)); float row = i < 9 ? -0.66 : i < 16 ? 0.60 : -0.50;
      float o = spot(p + 0.006 * a2, h.x * 360.0, degrees(row + (h.y - 0.5) * 0.07), vec2(0.030, 0.019) * (0.6 + h.z));
      col = mix(col, i % 5 == 0 ? vec3(0.45, 0.28, 0.19) : vec3(0.95, 0.92, 0.86), smoothstep(1.0, 0.55, o) * 0.8);
      col *= 1.0 - 0.10 * exp(-pow((o - 1.2) * 4.0, 2.0));
    }
    col = mix(col, mix(vec3(0.50, 0.47, 0.45), vec3(0.68, 0.62, 0.55), fbm(p * 13.0 + a2 * 4.0, 6)), smoothstep(0.85, 1.2, abs(lat)) * 0.85);
    col = mix(col, vec3(0.94, 0.88, 0.80), smoothstep(1.45, 1.1, grs) * 0.75);
    // The wake of the Great Red Spot.
    float wake = smoothstep(0.0, 0.25, spot(p, 60.0, -22.0, vec2(1.0))) * smoothstep(0.9, 0.2, spot(p, 28.0, -18.0, vec2(0.55, 0.075)));
    col = mix(col, mix(vec3(0.60, 0.40, 0.28), vec3(0.95, 0.90, 0.82), smoothstep(0.35, 0.7, fbm(p * vec3(16.0, 30.0, 16.0) + a2 * 12.0, 6))), wake * 0.7);
    vec3 storm = mix(vec3(0.70, 0.30, 0.18), vec3(0.83, 0.50, 0.34), smoothstep(0.3, 0.7, fbm(vec3(grs * 7.0, atan(p.y + 0.37, dot(p.xz, vec2(-0.87, -0.5))) * 0.6, 2.0) + a2, 5)));
    col = mix(col, storm, smoothstep(1.02, 0.88, grs));
#elif STYLE == 5 // Saturn
    float warp = fbm(p * vec3(3.0, 9.0, 3.0), 5) - 0.5;
    float y = lat + warp * 0.02;
    float b = fbm(vec3(3.0, y * 17.0, 1.0), 5) * 0.8 + 0.2 * (0.5 + 0.5 * sin(y * 26.0));
    col = mix(vec3(0.79, 0.68, 0.49), vec3(0.93, 0.86, 0.68), smoothstep(0.2, 0.8, b));
    col = mix(col, vec3(0.60, 0.61, 0.54), smoothstep(1.0, 1.4, abs(lat)) * 0.7);
#elif STYLE == 6 // Uranus
    float b = fbm(vec3(1.0, lat * 7.0, 2.0) + 0.1 * fbm(p * 3.0, 3), 4);
    col = mix(vec3(0.56, 0.78, 0.82), vec3(0.72, 0.90, 0.91), b) + 0.05 * smoothstep(0.6, 1.3, lat);
#elif STYLE == 7 // Neptune
    float warp = fbm(p * vec3(3.0, 8.0, 3.0), 5) - 0.5;
    float b = fbm(vec3(p.x, lat * 9.0 + warp, p.z), 5);
    col = mix(vec3(0.16, 0.28, 0.64), vec3(0.36, 0.53, 0.86), smoothstep(0.2, 0.8, b));
    float s = spot(p, 20.0, -20.0, vec2(0.23, 0.11));
    col = mix(col, vec3(0.11, 0.18, 0.44), smoothstep(1.1, 0.6, s) * 0.8);
    float streak = smoothstep(0.62, 0.80, fbm(vec3(p.x * 2.5, lat * 42.0, p.z * 2.5) + 3.0, 5)) * exp(-pow((abs(lat) - 0.5) * 4.0, 2.0));
    col = mix(col, vec3(0.92, 0.95, 1.0), clamp(streak * 1.1 + smoothstep(0.35, 0.0, abs(s - 1.25)) * step(lat, -0.37) * 0.5, 0.0, 1.0));
#elif STYLE == 8 // Moon: maria gather on the near side, which is local +X
    vec4 r = rocky(p, vec3(0.42, 0.41, 0.40), vec3(0.82, 0.81, 0.78), 6.0, 0.55, 0.7); col = r.rgb; h = r.a;
    float mare = smoothstep(0.50, 0.60, fbm(p * 1.9 + 21.0, 6) + 0.16 * p.x + 0.06 * p.y - 0.04);
    col = mix(col, vec3(0.31, 0.31, 0.33) * (0.85 + 0.3 * fbm(p * 20.0, 4)), mare * 0.8); h = mix(h, 0.5, mare * 0.7);
    float tycho = spot(p, -11.0, -43.0, vec2(1.0));
    float ang = atan(p.y + 0.682, p.z - 0.14);
    col += exp(-tycho * 4.5) * (0.12 + 0.35 * pow(noise(vec3(ang * 7.0, 1.0, 4.0)), 3.0));
#elif STYLE == 9 // Phobos
    vec4 r = rocky(p, vec3(0.25, 0.22, 0.20), vec3(0.52, 0.47, 0.42), 1.8, 0.6, 0.6); col = r.rgb; h = r.a;
    float groove = smoothstep(0.6, 1.0, sin((p.y + p.z * 0.35 + 0.05 * noise(p * 4.0)) * 46.0)); col *= 1.0 - groove * 0.16; h -= groove * 0.05;
#elif STYLE == 10 // Deimos
    vec4 r = rocky(p, vec3(0.36, 0.31, 0.27), vec3(0.60, 0.54, 0.47), 2.2, 0.35, 0.5); col = r.rgb; h = r.a;
#elif STYLE == 11 // Europa: ice crossed by rust-coloured cracks
    float n = fbm(p * 3.0, 6);
    col = mix(vec3(0.70, 0.62, 0.51), vec3(0.93, 0.92, 0.88), smoothstep(0.3, 0.62, n));
    vec3 q = p + 0.12 * vec3(fbm(p * 2.0, 4), fbm(p * 2.0 + 5.0, 4), fbm(p * 2.0 + 11.0, 4));
    // Cracks run along great arcs for a third of the way round the world, many of them double.
    float line = 0.0, ridge = 0.0;
    for (int i = 0; i < 64; i++) {
      vec3 h = hash3(ivec3(i, 9, 4)), k = hash3(ivec3(i, 2, 8)); float big = i < 14 ? 1.0 : 0.45;
      vec3 axis = normalize(h - 0.5), start = normalize(cross(axis, k - 0.5));
      float off = dot(q, axis) - (k.x - 0.5) * 0.5, wide = (0.0035 + 0.006 * k.y) * big;
      float along = smoothstep(0.1 + k.z * 0.6, 0.5 + k.z * 0.5, dot(p, start));
      line += along * exp(-pow(off / wide, 2.0)) * (0.5 + 0.5 * big) * (0.6 + 0.5 * noise(p * 40.0));
      ridge += along * (exp(-pow((abs(off) - wide) / (wide * 0.5), 2.0)) - exp(-pow(off / (wide * 0.5), 2.0)));
    }
    float web = pow(1.0 - abs(noise(q * 17.0 + 8.0) * 2.0 - 1.0), 14.0) + pow(1.0 - abs(noise(q * 33.0 + 3.0) * 2.0 - 1.0), 12.0);
    line = clamp(line + web * 0.22, 0.0, 1.0);
    // Chaos regions, where the ice has broken up and frozen again.
    float chaos = smoothstep(0.58, 0.70, fbm(p * 3.6 + 30.0, 7));
    col = mix(col, vec3(0.62, 0.45, 0.33), chaos * 0.45);
    col = mix(col, vec3(0.44, 0.26, 0.17), line * 0.72);
    h = 0.5 + clamp(ridge, -1.0, 1.0) * 0.07 + chaos * (fbm(p * 60.0, 4) - 0.5) * 0.35;
#elif STYLE == 12 // Ganymede: old dark plains split by pale grooved ice
    vec4 r = rocky(p, vec3(0.36, 0.32, 0.28), vec3(0.64, 0.58, 0.51), 7.0, 0.4, 0.8);
    float pale = smoothstep(0.47, 0.54, fbm(p * 2.6 + 40.0, 6));
    float groove = 0.5 + 0.5 * sin(fbm(p * 4.0, 4) * 90.0);
    col = mix(r.rgb * 0.8, vec3(0.72, 0.68, 0.61) * (0.88 + 0.12 * groove), pale * 0.75); h = r.a;
    col = mix(col, vec3(0.86, 0.87, 0.87), smoothstep(0.95, 1.3, abs(lat)) * 0.6);
#elif STYLE == 13 // Callisto: dark, peppered with bright ice
    vec4 r = rocky(p, vec3(0.23, 0.20, 0.17), vec3(0.50, 0.45, 0.38), 7.0, 0.8, 0.6); col = r.rgb; h = r.a;
    float d = spot(p, 56.0, 15.0, vec2(1.0)); // the Valhalla ring basin
    col += vec3(0.24, 0.23, 0.21) * (exp(-d * 9.0) + 0.3 * exp(-d * 4.0) * (0.5 + 0.5 * sin(d * 85.0)));
    vec2 fresh = craters(p, 34.0, 0.35); col += clamp(fresh.x + 0.1, 0.0, 1.0) * 0.55 + fresh.y * 0.5;
#elif STYLE == 14 // Titan
    float n = fbm(p * vec3(1.5, 3.0, 1.5), 5);
    col = mix(vec3(0.74, 0.49, 0.18), vec3(0.89, 0.66, 0.31), n * 0.6 + 0.2 + 0.2 * p.y);
#elif STYLE == 16 // Ceres: dark clay, with bright salt in one crater and flecks elsewhere
    vec4 r = rocky(p, vec3(0.27, 0.26, 0.25), vec3(0.53, 0.51, 0.47), 5.0, 0.75, 0.7); col = r.rgb; h = r.a;
    float bowl = spot(p, -120.7, 19.8, vec2(0.17)), salt = spot(p + 0.02 * (fbm(p * 40.0, 4) - 0.5), -120.7, 19.8, vec2(0.036));
    h += 0.16 * exp(-pow((bowl - 1.0) * 7.0, 2.0)) - 0.16 * smoothstep(1.0, 0.7, bowl);
    vec2 fresh = craters(p, 22.0, 0.18);
    col = mix(col, vec3(0.93, 0.94, 0.95), clamp(smoothstep(1.3, 0.5, salt) * 0.9 + clamp(fresh.y, 0.0, 1.0) * 0.4, 0.0, 1.0));
#elif STYLE >= 20
    // Made-up worlds. The pattern is looked up on a globe turned some other way for each.
    float c1 = cos(uTurn.x), s1 = sin(uTurn.x), c2 = cos(uTurn.y), s2 = sin(uTurn.y);
    vec3 q = vec3(c1 * p.x + s1 * p.z, p.y, c1 * p.z - s1 * p.x); q = vec3(q.x, c2 * q.y - s2 * q.z, s2 * q.y + c2 * q.z);
    vec3 off = uTurn * 3.0;
    vec3 drift = vec3(fbm(q * 2.4 + off, 5), fbm(q * 2.4 + 7.0, 5), fbm(q * 2.4 + 15.0 + off, 5)) - 0.5;
#if STYLE == 20 // bare rock
    vec4 r = rocky(q, uDark, uLight, 4.5 + 3.5 * uDetail, 0.45 + 0.3 * uDetail, 0.9); col = r.rgb; h = r.a;
    // Old lava has filled the lowlands of some.
    float mare = smoothstep(0.50, 0.60, fbm(q * 1.9 + off, 7) + 0.08 * (uDetail - 0.5));
    col = mix(col, uDark * (0.85 + 0.35 * fbm(q * 20.0, 4)), mare * 0.75); h = mix(h, 0.5, mare * 0.6);
    vec2 fresh = craters(q, 9.0, 0.10); col = mix(col, uAccent * 1.1, clamp(fresh.y, 0.0, 1.0) * 0.6);
#elif STYLE == 21 // dust and dry sea beds
    float n = fbm(q * 2.0 + off, 8), m = fbm(q * 2.7 + drift * 1.6 + 12.0, 9), fine = fbm(q * 17.0 + drift * 3.0, 6);
    col = mix(mix(uDark, uLight, 0.55), uLight, smoothstep(0.25, 0.75, n * 0.75 + fine * 0.25));
    float dust = fbm(vec3(q.x * 6.0, q.y * 20.0, q.z * 6.0) + drift * 6.0, 6);
    float dark = smoothstep(0.47, 0.62, m) * (0.35 + 0.65 * smoothstep(0.62, 0.38, dust));
    col = mix(col, uDark * (0.8 + 0.5 * fine), dark * 0.85);
    vec2 c = craterField(q, 9.0, 0.35) + craters(q, 60.0, 0.4) * 0.35; col *= 1.0 + c.x * 0.13;
    // Long canyons where the crust has pulled apart.
    float cut = pow(1.0 - abs(noise(q * 2.3 + drift * 0.8 + off) * 2.0 - 1.0), 30.0) * smoothstep(0.45, 0.6, fbm(q * 2.0 + 41.0, 4));
    col = mix(col, uDark * 0.7, clamp(cut * 1.2, 0.0, 0.85));
    h = clamp(0.5 + c.x * 0.12 + (n - 0.5) * 0.4 + (ridged(q * 7.0 + drift * 2.0, 7) - 0.6) * 0.2 - cut * 0.3, 0.0, 1.0);
    float cap = smoothstep(1.30, 1.36, abs(lat) + (m - 0.5) * 0.3 - 0.12 * uDetail);
    col = mix(col, uAccent, cap); h += cap * 0.08;
#elif STYLE == 22 // seas and living land
    vec2 wob = (vec2(fbm(p * 22.0, 5), fbm(p * 22.0 + 31.0, 5)) - 0.5) * vec2(0.010 / max(cos(lat), 0.2), 0.020);
    float land = smoothstep(0.42, 0.58, texture2D(uLand, vUv + wob).r), shelf = texture2D(uLand, vUv + wob * 0.5, 3.0).r;
    float n = fbm(q * 4.0 + off, 7), fine = fbm(q * 26.0, 5), mount = pow(ridged(q * 5.0 + off, 6), 3.0), al = abs(lat) + (n - 0.5) * 0.35;
    vec3 green = mix(uDark, uDark * 1.7 + 0.03, fine), sand = mix(uLight * 0.82, uLight * 1.05, fine);
    float dry = smoothstep(0.10, 0.30, abs(lat)) * (1.0 - smoothstep(0.55, 0.8, abs(lat))) * smoothstep(0.62 - 0.25 * uDetail, 0.75 - 0.2 * uDetail, n + 0.1);
    vec3 ground = mix(green, sand, dry);
    ground = mix(ground, mix(uDark, vec3(0.38, 0.38, 0.30), 0.6), smoothstep(0.75, 1.0, al));
    ground = mix(ground, vec3(0.42, 0.36, 0.30), smoothstep(0.4, 0.75, mount) * 0.7);
    ground = mix(ground, vec3(0.90, 0.93, 0.95), smoothstep(1.10, 1.22, al));
    vec3 sea = mix(uAccent, uAccent * 2.2 + vec3(0.0, 0.10, 0.10), smoothstep(0.05, 0.7, shelf));
    sea = mix(sea, vec3(0.82, 0.88, 0.92), smoothstep(1.28, 1.36, al));
    col = mix(sea, ground, land); h = land > 0.5 ? 0.45 + 0.5 * mount : 0.1;
#elif STYLE == 23 // ice crossed by cracks
    float n = fbm(q * 3.0 + off, 6); vec2 c = craterField(q, 6.0, 0.30 * uDetail);
    col = mix(uDark, uLight, smoothstep(0.28, 0.62, n)) * (1.0 + c.x * 0.08);
    vec3 w = q + 0.14 * drift;
    float web = pow(1.0 - abs(noise(w * 4.0 + off) * 2.0 - 1.0), 24.0) + 0.7 * pow(1.0 - abs(noise(w * 9.0 + 8.0) * 2.0 - 1.0), 20.0) + 0.4 * pow(1.0 - abs(noise(w * 23.0 + 3.0) * 2.0 - 1.0), 14.0);
    float chaos = smoothstep(0.56, 0.68, fbm(q * 3.6 + 30.0 + off, 7));
    col = mix(col, mix(uAccent, uDark, 0.5), chaos * 0.45); col = mix(col, uAccent, clamp(web * (0.75 - 0.3 * uDetail), 0.0, 0.85));
    h = clamp(0.55 + c.x * 0.15 - web * 0.12 + chaos * (fbm(q * 60.0, 4) - 0.5) * 0.35, 0.0, 1.0);
#elif STYLE == 24 // a crust that floats on fire
    float n = fbm(q * 3.0 + off, 7), fine = fbm(q * 24.0 + drift * 4.0, 6); vec2 c = craterField(q, 8.0, 0.2);
    col = mix(uDark, uLight, smoothstep(0.3, 0.75, n * 0.6 + fine * 0.4)) * (1.0 + c.x * 0.12);
    vec3 w = q + 0.22 * drift;
    float cracks = pow(1.0 - abs(noise(w * 6.0 + off) * 2.0 - 1.0), 16.0) + 0.6 * pow(1.0 - abs(noise(w * 15.0) * 2.0 - 1.0), 14.0);
    float pools = smoothstep(0.62, 0.70, fbm(q * 5.0 + 50.0 + off, 6));
    float hot = clamp(cracks * smoothstep(0.38, 0.6, fbm(q * 2.4 + 9.0 + off, 5)) + pools * (0.5 + 0.7 * fine), 0.0, 1.0);
    col = mix(col, mix(uAccent * vec3(0.8, 0.5, 0.4), uAccent + vec3(0.0, 0.25, 0.08), hot), smoothstep(0.1, 0.6, hot));
    // Heights near the top mark what glows by itself.
    h = mix(clamp(0.5 + c.x * 0.15 + (n - 0.5) * 0.4, 0.0, 0.85), 0.9 + 0.1 * hot, smoothstep(0.25, 0.6, hot));
#elif STYLE == 25 // cloud from pole to pole
    vec3 k = p; k.y += 0.28 * abs(p.y) * fbm(p * 1.5 + off, 3);
    float n = fbm(vec3(k.x * 1.4, k.y * (4.0 + 3.0 * uDetail), k.z * 1.4) + 1.6 * fbm(p * 2.0 + off, 5) + off, 7);
    col = mix(uDark, uLight, smoothstep(0.25, 0.75, n)); h = 0.5;
#else // a giant's belts and storms
    float rows = 13.0 + 14.0 * uDetail, shear = sin(lat * rows + off.x);
    vec3 f = vec3(p.x, p.y * 3.0, p.z) + off;
    float a1 = fbm(f * 5.0, 6) - 0.5, a2 = fbm(f * 11.0 + a1 * 2.5, 6) - 0.5;
    float place = mix(-0.6, 0.6, fract(off.y)), size = 0.08 + 0.10 * fract(off.z * 1.7), storm = spot(p, off.x * 57.0, degrees(place), vec2(size * 2.0, size));
    float y = lat + a1 * 0.05 + a2 * 0.035 * (0.6 + 0.4 * shear) + 0.05 * exp(-storm * storm * 0.6) * sin(storm * 6.0);
    float bands = 0.5 + 0.5 * sin(y * rows + 1.2 * sin(y * 8.0 + off.y) + off.x);
    float fine = fbm(vec3(p.x * 3.5, y * 60.0, p.z * 3.5) + a2 * 4.0, 7), threads = ridged(vec3(p.x * 7.0, y * 46.0, p.z * 7.0) + a2 * 7.0, 6);
    col = mix(mix(uDark, uLight, 0.45), uLight, smoothstep(0.1, 0.9, bands * 0.55 + fine * 0.5));
    float belt = smoothstep(0.35, 0.75, fbm(vec3(off.x, y * 6.0, 1.0), 4)) * (1.0 - smoothstep(0.7, 1.1, abs(lat)));
    col = mix(col, mix(uDark, uAccent, 0.35 * fine), belt * (0.35 + threads * 0.5));
    for (int i = 0; i < 14; i++) {
      vec3 e = hash3(ivec3(i, 5, uSeed)); float row = (e.x - 0.5) * 1.8;
      float o = spot(p + 0.006 * a2, e.y * 360.0, degrees(row), vec2(0.032, 0.019) * (0.6 + e.z));
      col = mix(col, i % 3 == 0 ? uDark * 0.8 : uLight * 1.05, smoothstep(1.0, 0.55, o) * 0.7);
    }
    col = mix(col, mix(uDark, uLight, 0.4 + 0.3 * fbm(p * 13.0 + a2 * 4.0, 6)), smoothstep(0.85, 1.25, abs(lat)) * 0.8);
    col = mix(col, uLight, smoothstep(1.45, 1.1, storm) * 0.6); col = mix(col, uAccent * (0.85 + 0.35 * fine), smoothstep(1.02, 0.86, storm)); h = 0.5;
#endif
#else // Enceladus
    float n = fbm(p * 3.0, 6); vec2 c = craterField(p, 6.0, 0.35 * smoothstep(-0.2, 0.5, p.y));
    col = mix(vec3(0.80, 0.86, 0.90), vec3(0.97, 0.98, 0.99), n) * (1.0 + c.x * 0.08);
    float crack = pow(1.0 - abs(noise(p * 4.0 + 0.4 * fbm(p * 3.0, 4)) * 2.0 - 1.0), 18.0);
    float tiger = smoothstep(0.75, 1.0, sin(p.x * 34.0 + 2.0 * noise(p * 4.0))) * smoothstep(-0.88, -0.96, p.y);
    col = mix(col, vec3(0.42, 0.66, 0.76), clamp(crack * 0.5 + tiger * 0.8, 0.0, 1.0)); h = 0.5 + c.x * 0.15 - crack * 0.12;
#endif
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), clamp(h, 0.0, 1.0));
}`;

/** The coasts that the ground of such a world follows too. */
function madeUpLand(id: string): THREE.DataTexture {
  const t = new THREE.DataTexture(landField(id), LAND_WIDTH, LAND_HEIGHT, THREE.RedFormat);
  t.wrapS = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** A finished picture of a world. `free` gives its memory back. */
export interface Painted { map: THREE.Texture; texel: number; free: () => void }

/** Draws every planet's surface once, on arrival, on the GPU, so nothing is downloaded. */
export class PlanetBaker {
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly scene = new THREE.Scene();
  private readonly quad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly land: THREE.CanvasTexture;

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly width: number) {
    this.land = new THREE.CanvasTexture(drawLand());
    this.land.wrapS = THREE.RepeatWrapping;
    this.land.generateMipmaps = true;
    this.land.minFilter = THREE.LinearMipmapLinearFilter;
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  bake(body: CelestialBody, clouds = false): Painted {
    const { id, def: { look } } = body, isMoon = body.kind === 'moon';
    const width = clouds
      ? Math.min(this.width * 2, this.renderer.capabilities.maxTextureSize)
      : isMoon && id !== 'moon' ? this.width / 2 : this.width;
    const turn = look ? [0.13, 0.29, 0.41].map((k) => (look.seed * k) % 6.28) : [0, 0, 0], land = look?.style === 'ocean' && !clouds ? madeUpLand(id) : null, [dark, light, accent] = look?.colors ?? [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    const target = new THREE.WebGLRenderTarget(width, width / 2, {
      depthBuffer: false, generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping, anisotropy: 8, format: clouds ? THREE.RedFormat : THREE.RGBAFormat,
    });
    // One small shader per world compiles far faster than a single shader with every branch.
    this.quad.material = new THREE.ShaderMaterial({
      defines: { STYLE: clouds ? CLOUDS : look ? 20 + MADE_UP.indexOf(look.style) : STYLES.indexOf(id) },
      uniforms: {
        uLand: { value: land ?? this.land }, uSeed: { value: look?.seed ?? 0 }, uTurn: { value: new THREE.Vector3(...turn) }, uDetail: { value: look?.detail ?? 0 },
        uDark: { value: new THREE.Vector3(...dark) }, uLight: { value: new THREE.Vector3(...light) }, uAccent: { value: new THREE.Vector3(...accent) },
      },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: FRAGMENT,
      depthTest: false, depthWrite: false,
    });
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    this.quad.material.dispose();
    land?.dispose();
    return { map: target.texture, texel: 1 / width, free: () => target.dispose() };
  }

  dispose(): void {
    this.quad.geometry.dispose();
    this.land.dispose();
  }
}

function drawLand(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 2048; canvas.height = 1024;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#000';
  c.fillRect(0, 0, 2048, 1024);
  c.fillStyle = '#fff';
  c.beginPath();
  // Shapes that cross the date line run past the edge, so each is drawn one turn either side too.
  for (const ring of EARTH_LAND) for (const turn of [-1, 0, 1]) {
    const n = ring.split(',');
    for (let i = 0; i < n.length; i += 2) {
      const x = (Number(n[i]) / 720 + 0.5 + turn) * 2048, y = (0.5 - Number(n[i + 1]) / 360) * 1024;
      if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
    }
    c.closePath();
  }
  c.fill('nonzero');
  return canvas;
}
