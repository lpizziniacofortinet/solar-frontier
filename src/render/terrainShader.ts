import { PORT_EDGE, PORT_LEVEL } from '../sim/Terrain';
import { NOISE } from './glsl';

/** Maximum ground ports per world passed to the terrain shader. */
export const MAX_PORTS = 4;

/** The ground's height for the graphics card: the same function as sim/Terrain.ts, less detail far away. */
export const TERRAIN_GLSL = /* glsl */ `
${NOISE}
uniform float uRadius, uRelief2, uRegion, uHills, uCraters, uCraterSize;
uniform bool uHasSea; uniform sampler2D uCoast;
uniform vec4 uPorts[${MAX_PORTS}]; uniform int uPortCount;
vec3 finer(vec3 p) { return TURN * p * 2.03 + 7.1; }
float craterSum(vec3 p) {
  ivec3 base = ivec3(floor(p - 0.5)); float sum = 0.0;
  for (int i = 0; i < 8; i++) {
    ivec3 c = base + ivec3(i & 1, (i >> 1) & 1, i >> 2);
    uint a = pcg(uint(c.x) + pcg(uint(c.y) + pcg(uint(c.z)))), b = pcg(a), d = pcg(b), e = pcg(d);
    float size = float(e) / 4294967296.0, radius = 0.08 + 0.27 * size * size;
    float r = length(p - vec3(c) - vec3(a, b, d) / 4294967296.0) / radius;
    if (r > 1.9) continue;
    sum += radius * ((r < 1.0 ? r * r - 1.0 : 0.0) + 0.32 * exp(-pow((r - 1.0) * 3.4, 2.0)));
  }
  return sum;
}
/** Height in km at a unit direction. Features smaller than about two \`grain\` km are left out. */
float terrain(vec3 dir, float grain) {
  vec3 p = dir * uRadius, q = p / uRegion + 11.3;
  float broad = 0.0, amp = 0.5;
  for (int i = 0; i < 3; i++) { broad += amp * noise(q); q = finer(q); amp *= 0.5; }
  q = p / uHills + 3.7;
  float ridge = 0.0, size = uHills; amp = 0.5;
  for (int i = 0; i < 8; i++) {
    float seen = smoothstep(1.6, 4.0, size / grain);
    ridge += amp * (seen > 0.0 ? mix(0.62, 1.0 - abs(noise(q) * 2.0 - 1.0), seen) : 0.62);
    q = finer(q); amp *= 0.5; size /= 2.03;
  }
  float h = uRelief2 * (0.12 * ridge + smoothstep(0.40, 0.60, broad / 0.875) * ridge * ridge);
  if (uHasSea) {
    vec2 uv = vec2(atan(-dir.z, dir.x) / 6.28318530718 + 0.5, asin(clamp(dir.y, -1.0, 1.0)) / 3.14159265359 + 0.5);
    h *= smoothstep(0.55, 0.9, textureLod(uCoast, uv, 0.0).r);
  }
  if (uCraters > 0.0) {
    float c = uCraterSize, bowls = 0.0;
    float big = smoothstep(0.25, 0.08, grain / c), small = smoothstep(0.25, 0.08, grain * 4.7 / c);
    if (big > 0.0) bowls += big * craterSum(p / c + 5.1) * c;
    if (small > 0.0) bowls += small * craterSum(p * 4.7 / c + 9.3) * c / 4.7;
    h += uCraters * (0.05 * c + 0.22 * bowls);
  }
  h = max(h, 0.0);
  for (int i = 0; i < uPortCount; i++) h = mix(uPorts[i].w, h, smoothstep(${PORT_LEVEL.toFixed(4)}, ${PORT_EDGE.toFixed(4)}, length(dir - uPorts[i].xyz) * uRadius));
  return h;
}`;
