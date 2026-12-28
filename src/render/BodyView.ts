import * as THREE from 'three';
import type { CelestialBody } from '../sim/CelestialBody';
import type { Ephemeris } from '../sim/SolarSystem';
import { type Vec3, conjugate, distance, normalize, rotate, scale, sub } from '../sim/math';
import { NOISE } from './glsl';
import { AIR, AIR_SCALE } from './airShader';
import { grain } from './grain';
import { MAX_PORTS } from './terrainShader';

const MAX_OCCLUDERS = 4;

/** The painted height that lies on the ball itself: about the middle, so that a world grows no larger by its mountains. */
export const LEVEL = '0.55';

export const SURFACE_VERTEX = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec2 vUv; varying vec3 vLocal; varying vec3 vView;
#if defined(CAP) || defined(LUMPY)
uniform sampler2D uMap; uniform float uPainted, uTexel;
#endif
#ifdef CAP
uniform vec3 uCapUp, uCapEast, uCapNorth; uniform float uHorizon;
#endif
void main() {
  vec3 at = position;
  vUv = uv; vLocal = position;
#ifdef CAP
  // Rings round the point below the viewer: few where the ground is seen from above, and most of them at the
  // horizon, where its height shows. Behind that, the highest peaks still look over it.
  float near = uHorizon - 0.10, a = at.x < 0.3 ? near * at.x / 0.3 : near + 0.27 * (at.x - 0.3) / 0.7;
  vec3 dir = uCapUp * cos(a) + (uCapEast * cos(at.y) + uCapNorth * sin(at.y)) * sin(a);
  vec2 on = vec2(atan(-dir.z, dir.x) / 6.28318530718 + 0.5, asin(clamp(dir.y, -1.0, 1.0)) / 3.14159265359 + 0.5);
  at = dir * (1.0 + uPainted * textureLod(uMap, on, max(0.0, log2(0.004 / (6.2831853 * uTexel)))).a - uPainted * ${LEVEL});
  vLocal = dir;
#endif
#ifdef LUMPY
  at *= 1.0 - uPainted * (1.0 - textureLod(uMap, uv, 3.0).a);
#endif
  vec4 world = modelMatrix * vec4(at, 1.0);
  vView = -world.xyz; // the camera sits at the origin
  gl_Position = projectionMatrix * viewMatrix * world;
  #include <logdepthbuf_vertex>
}`;

/** Works in the body's own axes, with the body as a unit sphere. */
export const SURFACE_FRAGMENT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
#ifdef PATCH
varying float vHigh; varying vec3 vNormalLocal; varying vec2 vPlane; uniform bool uGreen, uIcy; flat varying vec3 vInner;
uniform float uFade, uCraggy; uniform vec4 uPorts[${MAX_PORTS}]; uniform int uPortCount;
#else
#ifndef CAP
varying vec2 vUv;
#endif
uniform vec4 uCut;
#endif
varying vec3 vLocal; varying vec3 vView;
uniform vec4 uInside;
uniform sampler2D uMap, uCloudMap, uRingMap; uniform highp sampler3D uGrain;
uniform bool uClouds, uSea, uFire, uCities;
uniform float uRough, uRelief, uTexel, uCloudTurn, uGas, uRings, uAmbient, uGain, uBodyRadius;
uniform vec3 uSun; uniform mat3 uToLocal; uniform vec4 uAir;
uniform vec4 uOccluders[${MAX_OCCLUDERS}]; uniform int uOccluderCount;
uniform int uCast;
${NOISE}
${AIR}
/** The cloud map wraps round, so its steps in longitude are worked out from both sides of the date line. */
float seamless(sampler2D map, vec2 uv) {
  vec2 other = vec2(fract(uv.x + 0.5), uv.y);
  return min(fwidth(uv.x), 1.0) > fwidth(other.x) ? textureGrad(map, uv, dFdx(other), dFdy(other)).r : texture2D(map, uv).r;
}
/**
 * The share of the Sun's disc that shows over the land towards it. Mountains near the edge of the night throw
 * shadows many times longer than they are high, and the curve of the world itself is part of the sum.
 */
float overLand(vec3 n, vec2 uv, float raw, float here, float turn, float sharp) {
  // The height that the bumps in the light stand for.
  float high = uRelief * uTexel * 12.566;
  vec3 way = normalize(uSun - n * raw);
  float rise = raw / max(sqrt(1.0 - raw * raw), 0.05), far = min(sqrt(2.0 * high) * 1.1, high / max(rise, 0.01)), seen = 1.0;
  // A straight line on the map is close enough for so short a way.
  vec3 east = normalize(vec3(n.z, 0.0, -n.x) + 1e-5);
  vec2 along = vec2(dot(way, east) / max(sqrt(1.0 - n.y * n.y), 0.12), dot(way, cross(n, east)) * 2.0) / 6.2831853;
  for (int i = 0; i < uCast && seen > 0.0; i++) {
    float t = (float(i) + turn) / float(uCast), s = uTexel * 9.0 + far * t * t;
    float wide = far * 2.0 * t / float(uCast);
    float over = high * (textureLod(uMap, uv + along * s, max(sharp, log2(wide / (6.2831853 * uTexel) + 1e-4))).a - here) - s * rise - 0.5 * s * s;
    seen = min(seen, 1.0 - smoothstep(-0.006, 0.010, over / s));
  }
  return seen;
}
void main() {
  vec3 n = normalize(vLocal);
#ifdef PATCH
  // The finer grid inside this one covers its middle.
  if (max(abs(vPlane.x - vInner.x), abs(vPlane.y - vInner.y)) < vInner.z) discard;
  float afar = 1.0 - uFade;
#else
  const float afar = 1.0;
  // The detailed ground is drawn separately.
  if (dot(n, uCut.xyz) > uCut.w) discard;
#endif
  #include <logdepthbuf_fragment>
#if defined(PATCH) || defined(CAP)
  vec2 vUv = vec2(atan(-n.z, n.x) / 6.28318530718 + 0.5, asin(clamp(n.y, -1.0, 1.0)) / 3.14159265359 + 0.5);
  // Steps in longitude at the date line would pick the blurriest texture level, so work them out both ways.
  vec2 across = vec2(fract(vUv.x + 0.5), vUv.y);
  bool seam = fwidth(vUv.x) > fwidth(across.x);
  vec2 du_ = seam ? dFdx(across) : dFdx(vUv), dv_ = seam ? dFdy(across) : dFdy(vUv);
  #define onMap(uv) textureGrad(uMap, uv, du_, dv_)
#else
  #define onMap(uv) texture2D(uMap, uv)
#endif
  vec3 view = normalize(uToLocal * vView);
  // Noise at four sizes sharpens what the painted map is too coarse for. Each fades out by itself
  // once it is finer than a pixel.
  vec4 n1 = texture(uGrain, n * 3.1) - 0.5, n2 = texture(uGrain, n.yzx * 9.7 + 0.3) - 0.5;
  vec4 n3 = texture(uGrain, n.zxy * 31.0 + 0.6) - 0.5, n4 = texture(uGrain, n * 97.0 + 0.1) - 0.5;
  // Shift the map a little by the noise: coasts, craters and cloud edges break up instead of blurring.
  vec2 narrow = vec2(1.0 / max(sqrt(1.0 - n.y * n.y), 0.15), 2.0);
  vec2 shift = uGas > 0.0
    ? (n1.xy * 1.2 + n2.xy * 1.5 + n3.yz * 1.2 + n4.xy * 0.8) * vec2(9.0, 1.3) * uTexel * narrow * uGas
    : (n3.xy * 2.6 + n4.yz * 2.0) * uTexel * narrow;
  vec4 texel = onMap(vUv + shift * afar);
  vec3 col = pow(texel.rgb, vec3(2.2));
  bool sea = uSea && texel.a < 0.3;

  vec3 bumped = n;
  if (uRelief > 0.0) {
    vec3 east = normalize(vec3(n.z, 0.0, -n.x) + 1e-5), north = cross(n, east);
    float du = onMap(vUv + vec2(uTexel, 0.0)).a - onMap(vUv - vec2(uTexel, 0.0)).a;
    float dv = onMap(vUv + vec2(0.0, uTexel * 2.0)).a - onMap(vUv - vec2(0.0, uTexel * 2.0)).a;
    bumped = normalize(n - uRelief * (east * du + north * dv));
    if (!sea && afar > 0.0) {
      vec3 g = n2.xyz * 0.10 + n3.xyz * 0.20 + n4.xyz * 0.26;
      bumped = normalize(bumped - (g - n * dot(g, n)) * uRough * afar);
      col *= 1.0 + afar * (n1.a * 0.12 + n2.a * 0.16 + n3.a * 0.22 + n4.a * 0.28) * (uSea ? 1.2 : 1.0);
    }
  }
  if (uGas > 0.0) col *= 1.0 + (n2.a * 0.10 + n3.a * 0.10 + n4.a * 0.07) * uGas;
#ifdef PATCH
  if (uFade > 0.0) {
    vec3 km = n * uBodyRadius; float far = length(vView);
    float slope = 1.0 - clamp(dot(vNormalLocal, n), 0.0, 1.0);
    // One ready-made noise volume at several sizes: height in alpha, slope in rgb.
    float broad = texture(uGrain, km * 0.0047 + 0.2).a - 0.5;
    float coarse = texture(uGrain, km * 0.021).a + 0.6 * texture(uGrain, km.zxy * 0.093 + 0.37).a - 0.8;
    vec4 mid = texture(uGrain, km.zxy * 0.23 + 0.71) - 0.5;
    // A sharper size than the graphics card would choose, as the ground is mostly seen at a shallow angle.
    vec4 fine = texture(uGrain, km.yzx * 0.71 + 0.11, -0.7) - 0.5;
    vec4 clod = (texture(uGrain, km * 2.9 + 0.43, -1.0) - 0.5) * smoothstep(4.0, 0.8, far);
    vec4 grit = (texture(uGrain, km.zxy * 13.0, -1.2) - 0.5) * smoothstep(1.4, 0.2, far) + clod * 0.7;
    vec4 sand = (texture(uGrain, km * 83.0, -1.2) - 0.5) * smoothstep(0.25, 0.03, far);
    if (!sea) {
      float steep = smoothstep(0.02, 0.17, slope + mid.a * 0.05 + fine.a * 0.03);
      col *= exp(uFade * (broad * 0.7 + coarse * 0.6 + mid.a * 0.45 + fine.a * 0.55 + grit.a * 0.5 + sand.a * 0.9));
      float grey = dot(col, vec3(0.33));
      if (uGreen) {
        // Woods in the hollows, thin grass above them, then scree and snow.
        float alive = smoothstep(0.02, 0.0, col.r - col.g);
        float woods = alive * smoothstep(0.02, 0.16, coarse * 0.4 + fine.a * 0.5 + mid.a * 0.5 + 0.12 - vHigh * 0.45) * (1.0 - steep);
        col = mix(col, col * vec3(0.55, 0.70, 0.52) * (1.0 + grit.a * 1.6), uFade * woods * 0.85);
        col = mix(col, col * vec3(1.55, 1.66, 1.2), uFade * alive * (1.0 - woods) * smoothstep(-0.1, 0.2, mid.a) * 0.6);
        col = mix(col, vec3(0.80, 0.84, 0.88) * (1.0 + fine.a * 0.2), uFade * smoothstep(0.62, 0.76, vHigh + fine.a * 0.12 + mid.a * 0.12) * (1.0 - steep * 0.75));
      }
      // Bare rock shows where the ground is steep, in layers. Dust and gravel gather on the flats.
      float layers = 0.5 + 0.5 * sin(vHigh * 70.0 + coarse * 5.0 + mid.a * 5.0);
      vec3 rock = mix(vec3(grey), col, uIcy ? 0.9 : 0.55) * (uIcy ? vec3(0.62, 0.74, 0.82) : vec3(0.62)) * (0.78 + 0.34 * layers + fine.a * 0.9 + grit.a * 0.8);
      col = mix(col, rock, uFade * uCraggy * steep);
      col *= 1.0 + uFade * 0.22 * (1.0 - steep) * smoothstep(0.05, -0.2, mid.a + fine.a * 0.5);
      bumped = normalize(bumped - n + mix(n, vNormalLocal, uFade));
      vec3 g = mid.xyz * 0.20 + fine.yzx * (0.26 + 0.5 * steep) + grit.zxy * (0.2 + 0.5 * steep) + sand.xzy * 0.9;
      bumped = normalize(bumped - (g - n * dot(g, n)) * uFade * (uGreen ? 0.8 : 1.0));
    }
  }
#endif

  float raw = dot(n, uSun);
  float light = max(dot(bumped, uSun), 0.0) * smoothstep(-0.03, 0.06, raw);
  float open = 1.0, sharp = log2(max(length(fwidth(n)) / (6.2831853 * uTexel), 1.0));
  // Slopes that face away from the Sun are dark by themselves.
  if (dot(bumped, uSun) > 0.0 && uCast > 0 && uRelief > 0.0 && !sea && afar > 0.0 && raw > -0.2 && raw < 0.45) {
    float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    open = overLand(n, vUv, raw, texel.a, 0.3 + 0.7 * turn, sharp);
    // Peaks past the edge of the night still catch the Sun.
    float gate = smoothstep(-0.16, -0.02, raw) * open;
    light = mix(light, max(dot(bumped, uSun), 0.0) * mix(gate, open, smoothstep(0.0, 0.35, raw)), afar);
  }
  // Air scatters some light past the terminator.
  if (uAir.a > 0.0) light = mix(light, smoothstep(-0.12, 1.0, raw), 0.35 * uAir.a);

  float shadow = 1.0;
  for (int i = 0; i < uOccluderCount; i++) {
    vec3 to = uOccluders[i].xyz - n; float along = dot(to, uSun);
    if (along <= 0.0) continue;
    float r = uOccluders[i].w, soft = 0.012 * along;
    shadow *= smoothstep(r - soft - r * 0.05, r + soft + r * 0.05, length(to - uSun * along));
  }
  if (uRings > 0.0 && n.y * uSun.y < 0.0) {
    vec3 hit = n - uSun * (n.y / uSun.y);
    float r = length(hit);
    if (r > 1.1 && r < uRings) shadow *= 1.0 - 0.8 * texture2D(uRingMap, vec2((r - 1.1) / (uRings - 1.1), 0.5)).a;
  }
  light *= shadow;

  // Sunlight that has come a long way through the air has lost some of its colour.
  vec3 sunlight = uStar;
  if (uAir.a > 0.0) sunlight = sunThrough(0.0, raw, uAir) * mix(1.12, 1.0, uAir.a);
  vec3 lit = col * (light * sunlight + uAmbient);
  // Molten rock shines by itself.
  if (uFire) lit += col * 2.4 * smoothstep(0.88, 0.95, texel.a);
#ifdef PATCH
  // Eyes get used to the dark down here, and ports light the ground round them.
  lit += col * vec3(0.045, 0.055, 0.075) * uFade * smoothstep(0.25, -0.05, raw);
  for (int i = 0; i < uPortCount; i++) {
    float d = length(n - uPorts[i].xyz) * uBodyRadius;
    lit += (col + 0.06) * vec3(1.0, 0.82, 0.58) * 0.55 * exp(-d * d / 0.05) * smoothstep(0.2, -0.02, raw);
  }
#endif
  if (sea) {
    // Wind roughens the water unevenly, so the Sun's reflection is a broken streak, not a disc.
    float wind = clamp(0.45 + n1.a * 1.3 + n2.a * 0.9, 0.05, 1.0);
    vec3 ripple = (n3.xyz * 0.05 + n4.xyz * 0.07) * (0.4 + wind);
    vec3 water = normalize(n - (ripple - n * dot(ripple, n))), halfway = normalize(uSun + view);
    float facing = max(dot(water, halfway), 0.0), fresnel = 0.03 + 0.97 * pow(1.0 - max(dot(n, view), 0.0), 5.0);
    float glint = mix(1.1 * pow(facing, 1400.0), 0.42 * pow(facing, 260.0), wind) + 0.05 * pow(facing, 40.0);
    lit += sunlight * vec3(1.0, 0.93, 0.80) * glint * shadow * smoothstep(-0.02, 0.1, raw);
    lit += uAir.rgb * uAir.rgb * sunlight * fresnel * 0.35 * shadow * max(raw, 0.0);
    lit *= 1.0 + n2.a * 0.10 + n1.a * 0.12;
  }
  if (uClouds) {
    vec2 cuv = vUv + vec2(uCloudTurn, 0.0);
    // Clouds painted on the ground would look wrong from below them, so they thin out on the way down.
    float overcast = 1.0 - uInside.w;
    vec2 wisp = (n2.xy * 2.0 + n3.xy * 2.4 + n4.xy * 1.8) * uTexel * vec2(1.0, 2.0);
    // The Sun's direction on the map: clouds shade the ground, and each other, away from it.
    vec3 east = normalize(vec3(n.z, 0.0, -n.x) + 1e-5), north = cross(n, east);
    vec2 sunward = vec2(dot(uSun, east) / max(sqrt(1.0 - n.y * n.y), 0.2), dot(uSun, north) * 2.0) / (0.25 + max(raw, 0.0));
    float cloud = 0.0, over = 0.0, beyond = 0.0;
    if (overcast > 0.0) {
      cloud = seamless(uCloudMap, cuv + wisp); beyond = seamless(uCloudMap, cuv + wisp + sunward * 0.0011);
      over = seamless(uCloudMap, cuv + sunward * 0.0022);
      // Thin cloud breaks up into cells and threads.
      cloud = clamp(cloud + (n2.a * 0.22 + n3.a * 0.34 + n4.a * 0.30) * smoothstep(0.02, 0.35, cloud) * (1.15 - cloud), 0.0, 1.0) * overcast;
    }
    lit *= 1.0 - 0.6 * overcast * over * smoothstep(0.0, 0.25, raw);
    // City lights on the night side, on land, away from the ice.
    if (uCities && raw < 0.05 && !sea) {
    float region = smoothstep(0.50, 0.72, fbm(n * 9.0 + 2.0, 5));
    float city = region * (smoothstep(0.72, 0.95, noise(n * 170.0)) + 0.5 * smoothstep(0.70, 0.95, noise(n * 340.0))) + 0.06 * region;
    if (col.g < 0.22) lit += vec3(1.0, 0.62, 0.26) * city * smoothstep(0.02, -0.12, raw) * (1.0 - cloud) * 1.1;
    }
    // Their sunward sides are bright and their far sides grey, most of all under a low Sun.
    float side = clamp((cloud - beyond * overcast) * 2.2, -0.55, 0.5);
    float top = smoothstep(-0.10, 0.55, raw) * shadow * (0.86 + side * (1.1 - 0.6 * max(raw, 0.0)));
    lit = mix(lit, vec3(0.96, 0.97, 1.0) * top * mix(sunlight, vec3(1.0), 0.25) + uAmbient * 0.8, min(cloud * 1.2, 0.97));
  }
  if (uAir.a > 0.0) {
    float rim = pow(1.0 - max(dot(n, view), 0.0), 3.0);
    lit = mix(lit, mix(uAir.rgb * uAir.rgb, uAir.rgb, 0.3) * sunlight * smoothstep(-0.12, 0.45, raw) * shadow, (rim * 0.62 + 0.07) * uAir.a * (1.0 - uInside.w));
    // From inside the air, distance itself turns hazy.
    if (uInside.w > 0.0) {
      vec4 haze = airAlong(uInside.xyz, -view, length(vView) / uBodyRadius, uSun, uAir, 15.0);
      lit = mix(lit, haze.rgb, haze.a * uInside.w);
    }
  }
  // A back-lit world far away keeps a dim disc, or it would vanish.
  lit = lit * uGain + texture2D(uMap, vUv).rgb * 0.22 * (uGain - 1.0);
  gl_FragColor = vec4(min(lit, 5.0), 1.0);
  #include <colorspace_fragment>
}`;

export const AIR_THICKNESS = 1.025;
/** Height of the clouds above the ground, in body radii. */
const CLOUD_HEIGHT = '1.0065';

/** Integrates a thin glowing shell along the view ray, starting at the shell itself for precision. */
const AIR_FRAGMENT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 vLocal; varying vec3 vView;
uniform vec3 uSun; uniform mat3 uToLocal; uniform vec4 uAir, uInside;
uniform bool uClouds; uniform sampler2D uCloudMap; uniform highp sampler3D uGrain; uniform float uCloudTurn;
${AIR}
void main() {
  #include <logdepthbuf_fragment>
  if (uInside.w > 0.0) {
    // Below the top of the air: the sky, seen from here to the far side of the shell.
    vec3 way = -normalize(uToLocal * vView);
    float facing = dot(uInside.xyz, way);
    // The ground is in the way there, and it adds its own haze.
    if (facing < 0.0 && facing * facing > dot(uInside.xyz, uInside.xyz) - 0.999) discard;
    float down = exp(-(length(uInside.xyz) - 1.0) / ${AIR_SCALE});
    vec4 sky = airAlong(uInside.xyz, way, 10.0, uSun, uAir, mix(16.0, 95.0, down));
    if (uClouds) {
      // The cloud layer from below, or from above when looking down past it.
      float b = dot(uInside.xyz, way), c = dot(uInside.xyz, uInside.xyz) - ${CLOUD_HEIGHT} * ${CLOUD_HEIGHT}, d = b * b - c;
      float t = c < 0.0 ? -b + sqrt(max(d, 0.0)) : (b < 0.0 && d > 0.0 ? -b - sqrt(d) : -1.0);
      if (t > 0.0) {
        vec3 p = normalize(uInside.xyz + way * t);
        vec2 uv = vec2(atan(-p.z, p.x) / 6.28318530718 + 0.5 + uCloudTurn, asin(clamp(p.y, -1.0, 1.0)) / 3.14159265359 + 0.5);
        vec4 g1 = texture(uGrain, p * 11.0) - 0.5, g2 = texture(uGrain, p.yzx * 47.0) - 0.5, g3 = texture(uGrain, p.zxy * 190.0) - 0.5;
        float body = textureLod(uCloudMap, uv, 1.0).r * 0.75 + 0.12 + g1.a * 0.9 + g2.a * 0.55 + g3.a * 0.30;
        float cloud = smoothstep(0.30, 0.78, body), high = max(dot(p, uSun), 0.0);
        vec3 light = sunThrough(0.004, dot(p, uSun), uAir);
        // Thick cloud is grey from below; edges near the Sun glow.
        vec3 tone = light * (0.95 - 0.42 * smoothstep(0.45, 1.0, body) + g2.x * 0.5 + pow(max(dot(way, uSun), 0.0), 24.0) * (1.0 - cloud) * 1.2) + 0.012;
        float haze = airAlong(uInside.xyz, way, t, uSun, uAir, 22.0).a;
        sky = vec4(mix(sky.rgb, tone, cloud * (1.0 - haze)), mix(sky.a, 1.0, cloud * (1.0 - haze) * smoothstep(0.0, 0.02, high + 0.02)));
      }
    }
    gl_FragColor = vec4(sky.rgb, sky.a);
    #include <colorspace_fragment>
    return;
  }
  vec3 start = normalize(vLocal) * ${AIR_THICKNESS};
  vec3 dir = -normalize(uToLocal * vView);
  float b = dot(start, dir), chord = max(-2.0 * b, 0.0);
  float disc = b * b - (dot(start, start) - 1.0);
  if (disc > 0.0) chord = min(chord, -b - sqrt(disc));
  float stepLen = chord / 8.0, depth = 0.0; vec3 glow = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    vec3 p = start + dir * stepLen * (float(i) + 0.5);
    float r = length(p), density = exp(-(r - 1.0) / 0.006) * stepLen;
    depth += density; glow += density * sunThrough(max(r - 1.0, 0.0), dot(p / r, uSun), uAir);
  }
  glow /= max(depth, 1e-6);
  float lit = max(glow.r, max(glow.g, glow.b));
  float a = 1.0 - exp(-depth * 16.0 * uAir.a);
  float forward = pow(max(dot(dir, uSun), 0.0), 12.0);
  gl_FragColor = vec4(mix(uAir.rgb * uAir.rgb, uAir.rgb, 0.35 * a) * glow * (1.1 + forward * 1.8), a * smoothstep(0.0, 0.25, lit));
  #include <colorspace_fragment>
}`;

const RING_FRAGMENT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 vLocal; varying vec3 vView;
uniform sampler2D uRingMap; uniform float uRings; uniform vec3 uSun; uniform mat3 uToLocal;
void main() {
  #include <logdepthbuf_fragment>
  float r = length(vLocal);
  float across = (r - 1.1) / (uRings - 1.1);
  // Choose the sharpness by hand: seen nearly edge on, the automatic choice shimmers.
  vec4 t = textureLod(uRingMap, vec2(across, 0.5), log2(max(fwidth(across) * 2048.0, 1.0)));
  t.a *= smoothstep(0.0, 0.004 + fwidth(across), 1.0 - across);
  if (t.a < 0.004) discard;
  vec3 view = normalize(uToLocal * vView);
  float along = dot(-vLocal, uSun), shadow = 1.0;
  if (along > 0.0) shadow = smoothstep(0.985, 1.015, length(-vLocal - uSun * along));
  // Seen from the unlit side, light only filters through the thinner parts.
  float sameSide = step(0.0, view.y * uSun.y);
  float light = mix(0.5 * (1.0 - t.a * 0.7), 0.95, sameSide) * smoothstep(0.0, 0.12, abs(uSun.y) + 0.04);
  gl_FragColor = vec4(pow(t.rgb, vec3(2.2)) * light * (shadow * 0.97 + 0.03), t.a);
  #include <colorspace_fragment>
}`;

/** Steps of the search for the shadows of mountains, or 0 to leave them out. The same for all worlds. */
export const CAST = { value: 0 };
/** From the lowest painted land to the highest, in body radii. Half of that under air, which would lie below the peaks. */
const PAINTED = 0.0135;
/** Mountains stand out on the edge of a world up to this height above it, and rise as one comes nearer. */
const LIFTED = 3;

/** Worlds seen as cloud tops, and how turbulent those look. */
const GAS: Record<string, number> = { venus: 0.5, jupiter: 1, saturn: 0.35, uranus: 0.1, neptune: 0.7, titan: 0.15 };
const gasOf = (body: CelestialBody): number => (body.def.look ? { shroud: 0.45, giant: 0.4 + 0.6 * body.def.look.detail }[body.def.look.style as string] ?? 0 : GAS[body.id] ?? 0);
export const isSea = (body: CelestialBody): boolean => body.id === 'earth' || body.def.look?.style === 'ocean';
export const isIcy = (body: CelestialBody): boolean => body.id === 'europa' || body.id === 'enceladus' || body.def.look?.style === 'ice';

const SPHERE = new THREE.SphereGeometry(1, 128, 80);
/** For worlds that are only a few dozen pixels across. */
const SMALL_SPHERE = new THREE.SphereGeometry(1, 40, 24);

/** Rings by spokes. The shader bends them over the side of the world that faces the viewer. */
function capOf(rings: number, spokes: number): THREE.BufferGeometry {
  const points = new Float32Array((rings + 1) * (spokes + 1) * 3), index: number[] = [];
  for (let i = 0; i <= rings; i++) for (let j = 0; j <= spokes; j++) {
    points.set([i / rings, j === spokes ? 0 : (j / spokes) * Math.PI * 2, 0], (i * (spokes + 1) + j) * 3);
    if (i === rings || j === spokes) continue;
    const a = i * (spokes + 1) + j, b = a + spokes + 1;
    index.push(a, b, b + 1, a, b + 1, a + 1);
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(points, 3)).setIndex(index);
}
const caps = new Map<number, THREE.BufferGeometry>();
const cap = (spokes: number): THREE.BufferGeometry => caps.get(spokes) ?? caps.set(spokes, capOf(12 + spokes / 48, spokes)).get(spokes)!;

/**
 * Smallest apparent radius, in radians. True to scale, every other planet would be a
 * fraction of a pixel. A floor keeps each one a small world with a phase, and Saturn with rings,
 * that grows into its true size on approach.
 */
const LEAST_ANGLE: Record<string, number> = {
  mercury: 0.0030, venus: 0.0046, earth: 0.0046, mars: 0.0040, jupiter: 0.0090, saturn: 0.0074, uranus: 0.0052, neptune: 0.0052,
};

/** Radius to draw a body at. It is the true radius for anything near enough to look at. */
export function drawnRadius(body: CelestialBody, dist: number, toParent: number): number {
  const angle = body.radius / dist;
  let least = LEAST_ANGLE[body.id] ?? (body.def.look && body.kind === 'planet' ? (body.radius > 2000 ? 0.0084 : 0.0044) : 0.0024);
  // A distant moon must stay clear of its planet.
  if (body.kind === 'moon') least = Math.min(least, (0.14 * toParent) / dist);
  return Math.hypot(angle, least * Math.exp(-angle / least)) * dist;
}

export interface BodyTextures { map: THREE.Texture; clouds?: THREE.Texture; texel: number; starlight: THREE.Color }

/** One planet or moon: surface, air and rings. Placed relative to the camera every frame. */
export class BodyView {
  readonly group = new THREE.Group();
  private readonly spin = new THREE.Group();
  private readonly surface: THREE.ShaderMaterial;
  readonly shared: Record<string, THREE.IUniform>;
  readonly surfaceUniforms: Record<string, THREE.IUniform>;
  private readonly globe: THREE.Mesh;
  /** The same surface with its mountains standing up, for a viewer near enough to see them on its edge. */
  private raised: THREE.ShaderMaterial | null = null;
  private readonly solid: boolean;
  private shell: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;
  private rings: THREE.Mesh<THREE.RingGeometry, THREE.ShaderMaterial> | null = null;
  private readonly occluders: THREE.Vector4[] = [];
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpMat = new THREE.Matrix4();

  constructor(readonly body: CelestialBody, textures: BodyTextures) {
    const air = body.def.atmosphere ?? [0, 0, 0, 0];
    const ringOuter = body.def.rings === 'saturn' ? 2.3 : body.def.rings === 'uranus' ? 2.05 : 0;
    const ringMap = body.def.rings ? makeRingTexture(body.def.rings) : null;
    for (let i = 0; i < MAX_OCCLUDERS; i++) this.occluders.push(new THREE.Vector4());
    this.shared = {
      uSun: { value: new THREE.Vector3(1, 0, 0) }, uToLocal: { value: new THREE.Matrix3() },
      uStar: { value: textures.starlight }, uAir: { value: new THREE.Vector4(...air) }, uRingMap: { value: ringMap }, uRings: { value: ringOuter },
      // Camera position in body radii and body axes, and how far it is into the air.
      uInside: { value: new THREE.Vector4() }, uGrain: { value: grain() },
      uCloudMap: { value: textures.clouds ?? null }, uClouds: { value: !!textures.clouds }, uCloudTurn: { value: 0 }, uCut: { value: new THREE.Vector4(0, 1, 0, 2) }, uBodyRadius: { value: body.radius },
    };
    const gas = gasOf(body), sea = isSea(body);
    this.surface = new THREE.ShaderMaterial({
      uniforms: {
        ...this.shared,
        uMap: { value: textures.map }, uSea: { value: sea }, uFire: { value: body.def.look?.style === 'lava' }, uCities: { value: body.children.some((c) => c.isStation) },
        uRelief: { value: gas ? 0 : sea ? 0.7 : 2.2 }, uTexel: { value: textures.texel },
        uGas: { value: gas }, uRough: { value: sea ? 0.7 : isIcy(body) ? 0.5 : 1 }, uGain: { value: 1 }, uAmbient: { value: gas ? 0.005 : 0.009 },
        uOccluders: { value: this.occluders }, uOccluderCount: { value: 0 }, uCast: CAST,
        uPainted: { value: body.def.shape ? 0.14 : 0 }, uCapUp: { value: new THREE.Vector3() }, uCapEast: { value: new THREE.Vector3() }, uCapNorth: { value: new THREE.Vector3() }, uHorizon: { value: 1 },
      },
      defines: body.def.shape ? { LUMPY: 1 } : {},
      vertexShader: SURFACE_VERTEX, fragmentShader: SURFACE_FRAGMENT,
    });
    this.surfaceUniforms = this.surface.uniforms;
    this.solid = !gas && !sea && !body.def.shape;
    const globe = new THREE.Mesh(SPHERE, this.surface);
    if (body.def.shape) globe.scale.set(...body.def.shape);
    this.globe = globe;
    this.spin.add(globe);
    if (body.def.atmosphere) {
      const shell = new THREE.Mesh(SPHERE, new THREE.ShaderMaterial({
        uniforms: this.shared, vertexShader: SURFACE_VERTEX, fragmentShader: AIR_FRAGMENT,
        transparent: true, depthWrite: false,
      }));
      shell.scale.setScalar(AIR_THICKNESS);
      shell.renderOrder = 2;
      this.shell = shell;
      this.spin.add(shell);
    }
    if (ringMap) {
      const geometry = new THREE.RingGeometry(1.1, ringOuter, 192, 1);
      geometry.rotateX(-Math.PI / 2);
      const rings = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
        uniforms: this.shared, vertexShader: SURFACE_VERTEX, fragmentShader: RING_FRAGMENT,
        side: THREE.DoubleSide, transparent: true, depthWrite: false,
      }));
      rings.renderOrder = 1;
      this.rings = rings;
      this.spin.add(rings);
    }
    this.group.add(this.spin);
    this.group.scale.setScalar(body.radius);
    // Positions are camera-relative, so culling is done by angular size in update().
    this.group.traverse((o) => { o.frustumCulled = false; });
  }

  update(eph: Ephemeris, camera: Vec3, pixelsPerRadian: number, neighbours: CelestialBody[], spokes = 0): void {
    const { body } = this;
    const centre = eph.position[body.id];
    const offset = sub(centre, camera);
    const dist = Math.hypot(offset.x, offset.y, offset.z);
    const gap = body.parent ? distance(eph.position[body.parent.id], centre) : 0;
    const radius = drawnRadius(body, dist, gap);
    this.group.scale.setScalar(radius);
    this.group.visible = (radius / dist) * pixelsPerRadian > 0.4;
    if (!this.group.visible) return;
    const sphere = (radius / dist) * pixelsPerRadian < 40 ? SMALL_SPHERE : SPHERE;
    this.globe.geometry = sphere;
    if (this.shell) this.shell.geometry = sphere;
    this.globe.material = this.surface;
    this.group.position.set(offset.x, offset.y, offset.z);

    const toParent = body.parent ? normalize(sub(eph.position[body.parent.id], centre)) : { x: 1, y: 0, z: 0 };
    const q = body.orientation(eph.time, toParent);
    this.spin.quaternion.set(q.x, q.y, q.z, q.w);
    const inverse = conjugate(q);
    const sun = rotate(inverse, normalize(scale(centre, -1)));
    this.shared.uSun.value.set(sun.x, sun.y, sun.z);
    (this.shared.uToLocal.value as THREE.Matrix3).setFromMatrix4(
      this.tmpMat.makeRotationFromQuaternion(this.tmpQuat.set(inverse.x, inverse.y, inverse.z, inverse.w)));

    let count = 0;
    for (const other of neighbours) {
      if (count === MAX_OCCLUDERS) break;
      const o = rotate(inverse, sub(eph.position[other.id], centre));
      this.occluders[count++].set(o.x / body.radius, o.y / body.radius, o.z / body.radius, other.radius / body.radius);
    }
    // Inside the air the far side of the shell becomes the sky.
    const from = rotate(inverse, scale(offset, -1 / body.radius));
    const high = Math.hypot(from.x, from.y, from.z);
    const inside = this.shell && high < AIR_THICKNESS;
    this.shared.uInside.value.set(from.x, from.y, from.z, inside ? Math.min(1, (AIR_THICKNESS - high) / 0.008) : 0);
    if (this.shell) this.shell.material.side = inside ? THREE.BackSide : THREE.FrontSide;
    const u = this.surface.uniforms;
    if (this.solid) {
      const lift = Math.min(1, Math.max(0, LIFTED + 1 - high));
      u.uPainted.value = spokes ? PAINTED * lift * (this.shell ? 0.5 : 1) : 0;
      if (spokes && lift > 0) this.raise(from, high, spokes);
    }
    u.uOccluderCount.value = count;
    // From afar only the lit side matters, so lift it to read as a bright point of colour.
    u.uGain.value = 1 + 0.9 * Math.min(1, Math.max(0, (radius / body.radius - 1.05) * 2));
    u.uCloudTurn.value = (eph.time / (86400 * 9)) % 1;
  }

  /** Lay the rings round the point below the viewer. */
  private raise(from: Vec3, high: number, spokes: number): void {
    const u = this.surface.uniforms, up = u.uCapUp.value.set(from.x, from.y, from.z).normalize() as THREE.Vector3;
    u.uCapEast.value.set(up.z, 0, -up.x);
    if (Math.abs(up.y) > 0.999) u.uCapEast.value.set(1, 0, 0);
    u.uCapEast.value.addScaledVector(up, -up.dot(u.uCapEast.value)).normalize();
    u.uCapNorth.value.crossVectors(up, u.uCapEast.value);
    u.uHorizon.value = Math.max(0.12, Math.acos(Math.min(1, 1 / high)));
    this.raised ??= new THREE.ShaderMaterial({ uniforms: u, defines: { CAP: 1 }, vertexShader: SURFACE_VERTEX, fragmentShader: SURFACE_FRAGMENT });
    this.globe.material = this.raised;
    this.globe.geometry = cap(spokes);
  }

  dispose(): void {
    this.surface.dispose();
    this.raised?.dispose();
    this.shell?.material.dispose();
    this.rings?.geometry.dispose();
    this.rings?.material.dispose();
    this.shared.uRingMap.value?.dispose();
  }
}

/** Radial strip of ring colour and opacity. Radii are in planet radii, from 1.1 outwards. */
function makeRingTexture(kind: 'saturn' | 'uranus'): THREE.Texture {
  const width = 2048;
  const outer = kind === 'saturn' ? 2.3 : 2.05;
  const data = new Uint8Array(width * 4);
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let drift = 0.5;
  for (let i = 0; i < width; i++) {
    const r = 1.1 + ((i + 0.5) / width) * (outer - 1.1);
    drift += (random() - 0.5) * 0.24 + (0.5 - drift) * 0.07;
    const grain = 0.75 + 0.5 * Math.min(1, Math.max(0, drift));
    let a = 0, tone = 0.8;
    if (kind === 'saturn') {
      if (r > 1.24 && r < 1.526) { a = 0.16 * grain; tone = 0.52; }           // C ring
      else if (r < 1.95 && r >= 1.526) { a = 0.88 * grain; tone = 0.92; }      // B ring
      else if (r >= 1.95 && r < 2.027) { a = 0.07 * grain; tone = 0.5; }       // Cassini Division
      else if (r >= 2.027 && r < 2.269) { a = 0.62 * grain; tone = 0.8; }      // A ring
      if (r > 2.21 && r < 2.217) a = 0.02;                                     // Encke Gap
    } else {
      for (const [at, strength] of [[1.64, 0.16], [1.75, 0.16], [1.79, 0.14], [1.87, 0.14], [2.0, 0.5]]) {
        a = Math.max(a, strength * Math.exp(-(((r - at) / 0.004) ** 2)));
      }
      tone = 0.5;
    }
    const shade = tone * (0.86 + 0.14 * grain) * 255;
    data.set([Math.min(255, shade), Math.min(255, shade * 0.9), Math.min(255, shade * (kind === 'saturn' ? 0.74 : 0.95)), Math.min(255, a * 255)], i * 4);
  }
  const texture = new THREE.DataTexture(data, width, 1);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}
