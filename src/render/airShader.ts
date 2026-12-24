/** Scale height of the air, in body radii. */
export const AIR_SCALE = '0.006';

/**
 * Sunlight and haze in a thin shell of air, in body radii and body axes. Each colour is scattered in
 * proportion to its share of the air's own colour. Low sunlight has crossed much more air, so it
 * arrives without that colour: orange on Earth, and bluish under the red dust of Mars.
 */
export const AIR = /* glsl */ `
/** Colour of the star's light. */
uniform vec3 uStar;
/** What is left of sunlight at height \`high\` where the Sun stands at \`up\` (the sine of its height). */
vec3 sunThrough(float high, float up, vec4 air) {
  float dip = up + sqrt(max(2.0 * high, 0.0));
  float column = exp(-high / ${AIR_SCALE}) * 0.10 * air.a / (max(up, 0.0) + 0.035 + 0.5 * max(-dip, 0.0));
  vec3 share = air.rgb / dot(air.rgb, vec3(0.3333));
  // The thick orange haze of Venus and Titan swallows blue instead of scattering it away.
  if (air.a > 0.99 && air.r > air.b) share = (1.0 / share) / dot(1.0 / share, vec3(0.3333));
  return uStar * exp(-column * share * share * 1.15) * smoothstep(-0.10, 0.05, dip);
}
/**
 * Light scattered by the air along a ray that starts inside it. Returns the colour and how much of
 * it covers what lies behind.
 */
vec4 airAlong(vec3 from, vec3 dir, float reach, vec3 sun, vec4 air, float thick) {
  float b = dot(from, dir), rr = dot(from, from);
  // Leave at the top of the air, or stop at the ground.
  float outside = b * b - (rr - 1.050625);
  float chord = min(reach, max(0.0, -b + sqrt(max(outside, 0.0))));
  float ground = b * b - (rr - 1.0);
  if (ground > 0.0 && b < 0.0) { float hit = -b - sqrt(ground); if (hit > 0.0) chord = min(chord, hit); }
  float depth = 0.0, last = 0.0; vec3 glow = vec3(0.0);
  // Steps grow with distance: the air close by matters most.
  for (int i = 1; i <= 7; i++) {
    float t = chord * float(i * i) / 49.0, wide = t - last;
    vec3 p = from + dir * (last + wide * 0.5);
    float r = length(p), density = exp(-max(r - 1.0, 0.0) / ${AIR_SCALE}) * wide;
    depth += density; glow += density * sunThrough(max(r - 1.0, 0.0), dot(p / r, sun), air);
    last = t;
  }
  glow /= max(depth, 1e-7);
  float cover = 1.0 - exp(-depth * thick * air.a);
  float toSun = max(dot(dir, sun), 0.0), lit = max(glow.r, max(glow.g, glow.b));
  // Deep air near the horizon pales towards white, and round the Sun it shines.
  vec3 tint = mix(air.rgb * air.rgb, mix(air.rgb, vec3(0.9), 0.35), 0.15 + 0.5 * cover);
  return vec4((tint * (0.8 + 0.25 * toSun * toSun) + vec3(0.9, 0.85, 0.8) * (0.25 * pow(toSun, 12.0) + 0.5 * pow(toSun, 180.0))) * glow, cover * smoothstep(0.0, 0.2, lit));
}`;
