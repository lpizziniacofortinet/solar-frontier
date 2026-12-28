import * as THREE from 'three';

/**
 * Shadows that are sharp where things touch and soften with distance, as those of a Sun that is a disc and not a
 * point (percentage-closer soft shadows). Three.js has none, so this takes the place of its plainest kind.
 *
 * Its shaders offer one number for each light, the radius. It carries two here: the whole part is how many samples
 * to take, with 100 added for each one spent on finding what casts the shadow, and the fraction is how fast the edge
 * widens, as a share of the shadow map for the whole depth of the map.
 */
const SOFT = /* glsl */ `
#if defined( USE_SHADOWMAP ) && defined( SHADOWMAP_TYPE_BASIC )
  vec2 softDisk(int i, int count, float turn) {
    float r = sqrt((float(i) + 0.5) / float(count)), a = float(i) * 2.399963 + turn;
    return vec2(cos(a), sin(a)) * r;
  }
  /** Nine squares of the map, weighed so that the edge runs smoothly from one to the next. */
  float softSquare(sampler2D map, vec2 size, vec2 at, float z, vec2 slope) {
    vec2 p = at * size - 0.5, base = floor(p), f = p - base; ivec2 most = ivec2(size) - 1;
    float sum = 0.0;
    for (int y = -1; y <= 2; y++) for (int x = -1; x <= 2; x++) {
      vec2 w = vec2(x == -1 ? 1.0 - f.x : x == 2 ? f.x : 1.0, y == -1 ? 1.0 - f.y : y == 2 ? f.y : 1.0);
      vec2 off = (base + vec2(x, y) - p) / size;
      sum += w.x * w.y * step(z + dot(slope, off), texelFetch(map, clamp(ivec2(base) + ivec2(x, y), ivec2(0), most), 0).r);
    }
    return sum / 9.0;
  }
  float softShadow(sampler2D map, vec2 size, float intensity, float bias, float radius, vec4 coord) {
    vec3 at = coord.xyz / coord.w;
    // How the surface itself leans in the map, so that a wide search does not find the surface it started from.
    vec3 dx = dFdx(at), dy = dFdy(at);
    float det = dx.x * dy.y - dx.y * dy.x;
    vec2 slope = abs(det) > 1e-14 ? vec2(dy.y * dx.z - dx.y * dy.z, dx.x * dy.z - dy.x * dx.z) / det : vec2(0.0);
    slope *= min(1.0, 3.0 / max(length(slope), 1e-6));
    at.z += bias;
    if (at.x < 0.0 || at.x > 1.0 || at.y < 0.0 || at.y > 1.0 || at.z > 1.0) return 1.0;
    int work = int(radius), search = work / 100, taps = work - search * 100;
    float widen = fract(radius), texel = 1.0 / size.x, wide = texel * 1.5;
    float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
    if (search > 0) {
      float reach = clamp(widen * at.z, texel * 2.0, 0.03), sum = 0.0, found = 0.0;
      for (int i = 0; i < search; i++) {
        vec2 off = softDisk(i, search, turn) * reach;
        float d = textureLod(map, at.xy + off, 0.0).r;
        if (d < at.z + dot(slope, off)) { sum += d; found += 1.0; }
      }
      // Open all round, or shut all round: only the edge between the two needs the finer look.
      if (found == 0.0) return 1.0;
      if (int(found) == search) return 1.0 - intensity;
      wide = clamp((at.z - sum / found) * widen, texel, 0.03);
    }
    float lit = 0.0;
    if (wide < texel * 2.0) lit = softSquare(map, size, at.xy, at.z, slope);
    else {
      for (int i = 0; i < taps; i++) {
        vec2 off = softDisk(i, taps, turn) * wide;
        lit += step(at.z + dot(slope, off), textureLod(map, at.xy + off, 0.0).r);
      }
      lit /= float(taps);
    }
    return mix(1.0, lit, intensity);
  }
  #define getShadow softShadow
#endif
`;

/** Use these shadows from now on. */
export function softShadows(gl: THREE.WebGLRenderer): void {
  gl.shadowMap.enabled = true;
  gl.shadowMap.type = THREE.BasicShadowMap;
  if (!THREE.ShaderChunk.shadowmap_pars_fragment.includes('softShadow')) {
    THREE.ShaderChunk.shadowmap_pars_fragment += SOFT;
    // What faces away from the light is dark by itself, so there is no need to look for what stands in the way.
    THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin
      .replaceAll('( directLight.visible && receiveShadow )', '( directLight.visible && receiveShadow && dot( geometryNormal, directLight.direction ) > 0.0 )');
  }
}

/** The two numbers in one, for a shadow map that is `deep` from front to back and `across` from side to side. */
export const softness = (angle: number, deep: number, across: number, taps: number, search: number): number =>
  taps + search * 100 + Math.min(0.95, (deep * Math.tan(angle)) / across);

/** `angle` is the apparent radius of the Sun, in radians. */
export function soften(light: THREE.DirectionalLight, angle: number, taps: number, search: number): void {
  const { near, far, left, right } = light.shadow.camera;
  // Nearly two squares of the map, so that rounding never puts a surface in its own shade.
  light.shadow.bias = -(1.8 * (right - left)) / light.shadow.mapSize.x / (far - near);
  light.shadow.radius = softness(angle, far - near, right - left, taps, search);
}
