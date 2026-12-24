/** Shared GLSL. Hashes use integers, so textures come out the same on every GPU. */
export const NOISE = /* glsl */ `
uint pcg(uint v) { uint s = v * 747796405u + 2891336453u; uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u; return (w >> 22u) ^ w; }
float hash(ivec3 p) { return float(pcg(uint(p.x) + pcg(uint(p.y) + pcg(uint(p.z))))) / 4294967295.0; }
vec3 hash3(ivec3 p) { uint a = pcg(uint(p.x) + pcg(uint(p.y) + pcg(uint(p.z)))); uint b = pcg(a); uint c = pcg(b); return vec3(a, b, c) / 4294967295.0; }
float noise(vec3 p) {
  ivec3 i = ivec3(floor(p)); vec3 f = fract(p); vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(
    mix(mix(hash(i), hash(i + ivec3(1,0,0)), u.x), mix(hash(i + ivec3(0,1,0)), hash(i + ivec3(1,1,0)), u.x), u.y),
    mix(mix(hash(i + ivec3(0,0,1)), hash(i + ivec3(1,0,1)), u.x), mix(hash(i + ivec3(0,1,1)), hash(i + ivec3(1,1,1)), u.x), u.y),
    u.z);
}
const mat3 TURN = mat3(0.0, 0.8, 0.6, -0.8, 0.36, -0.48, -0.6, -0.48, 0.64);
float fbm(vec3 p, int octaves) {
  float sum = 0.0, amp = 0.5, norm = 0.0;
  for (int i = 0; i < octaves; i++) { sum += amp * noise(p); norm += amp; p = TURN * p * 2.03 + 7.1; amp *= 0.5; }
  return sum / norm;
}
float ridged(vec3 p, int octaves) {
  float sum = 0.0, amp = 0.5, norm = 0.0;
  for (int i = 0; i < octaves; i++) { sum += amp * (1.0 - abs(noise(p) * 2.0 - 1.0)); norm += amp; p = TURN * p * 2.05 + 3.7; amp *= 0.5; }
  return sum / norm;
}`;

/** Unit sphere direction for an equirectangular uv, matching THREE.SphereGeometry. */
export const UV_TO_DIR = /* glsl */ `
vec3 uvToDir(vec2 uv) {
  float phi = uv.x * 6.28318530718, theta = (1.0 - uv.y) * 3.14159265359;
  return vec3(-cos(phi) * sin(theta), cos(theta), sin(phi) * sin(theta));
}`;
