import * as THREE from 'three';

/**
 * Glossy surfaces near the viewer show what stands beside them (screen-space reflections). A ray is followed over
 * the half-size picture of depths that the contact shade has drawn already, and where it meets something, the colour
 * comes from the last frame. A ray that leaves the picture finds nothing, and the surface then shows the sky and the
 * nearest world as it always did.
 */
const MIRROR = {
  uPicture: { value: null as THREE.Texture | null },
  /** From this view's axes to the place in the last frame's picture. */
  uPast: { value: new THREE.Matrix4() },
  /** Half the width and height of the view at a distance of one. */
  uSpread: { value: new THREE.Vector2(1, 1) },
  /** The depths of what the other scene holds, so that a deck mirrors the ship on it, and by how much its units differ. 0 leaves it out. */
  uOther: { value: null as THREE.Texture | null }, uOtherScale: { value: 0 },
  /** Steps along each ray. None at all turns it off. */
  uRays: { value: 0 },
};

/** Lets a shader that takes the contact shade call `glimpse`. */
export function takesReflections(shader: { uniforms: Record<string, THREE.IUniform>; fragmentShader: string }): void {
  Object.assign(shader.uniforms, MIRROR);
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', /* glsl */ `#include <common>
    uniform sampler2D uPicture; uniform highp mat4 uPast; uniform vec2 uSpread; uniform int uRays; uniform highp sampler2D uOther; uniform float uOtherScale;
    /** What a ray from a point meets, both in the view's axes: its colour, and in alpha how sure that is. */
    vec4 glimpse(vec3 from, vec3 way, float rough);`)
    .replace('void main() {', /* glsl */ `
    /** How far off the first solid thing is where a point appears; 0 if there is none, and less outside the picture. */
    float inFront(vec3 p) {
      vec2 at = p.xy / (-p.z * uSpread) * 0.5 + 0.5;
      if (at.x < 0.0 || at.x > 1.0 || at.y < 0.0 || at.y > 1.0) return -1.0;
      float d = textureLod(uShade, at, 0.0).g, other = uOtherScale > 0.0 ? textureLod(uOther, at, 0.0).g * uOtherScale : 0.0;
      return other > 0.0 && (d <= 0.0 || other < d) ? other : max(d, 0.0);
    }
    vec4 glimpse(vec3 from, vec3 way, float rough) {
      float far = -from.z, reach = far * 0.9;
      // A ray that comes back never passes the eye.
      if (way.z > 0.0) reach = min(reach, far * 0.9 / way.z);
      float before = 0.0, t = 0.0, met = -1.0;
      for (int i = 1; i <= uRays; i++) {
        t = reach * pow(float(i) / float(uRays), 1.7);
        vec3 p = from + way * t; float d = inFront(p), under = -p.z - d;
        if (d < 0.0) break;
        // Whatever the ray has gone far behind may be thin, so it goes on.
        if (d > 0.0 && under > 0.0 && under < (t - before) * 1.2 + far * 0.004) { met = t; break; }
        before = t;
      }
      if (met < 0.0) return vec4(0.0);
      for (int i = 0; i < 5; i++) {
        float middle = (before + met) * 0.5; vec3 p = from + way * middle; float d = inFront(p);
        if (d > 0.0 && -p.z > d) met = middle; else before = middle;
      }
      vec3 p = from + way * met; float d = inFront(p);
      if (d <= 0.0 || abs(-p.z - d) > far * 0.012) return vec4(0.0);
      vec4 past = uPast * vec4(p, 1.0); vec2 at = past.xy / past.w * 0.5 + 0.5;
      vec2 edge = smoothstep(vec2(0.0), vec2(0.12), at) * smoothstep(vec2(0.0), vec2(0.12), 1.0 - at);
      // The further off, the more a rough surface blurs it.
      float blur = rough * met / (far * uSpread.y) * float(textureSize(uPicture, 0).y) * 0.2;
      vec3 c = textureLod(uPicture, at, clamp(log2(max(blur, 1.0)), 0.0, 5.0)).rgb;
      return vec4(pow(clamp(c, 0.0, 3.0), vec3(2.2)), edge.x * edge.y * smoothstep(1.0, 0.6, met / reach));
    }
    void main() {`);
}

/** Keeps the last frame, and knows where each scene's views were in it. */
export class Reflections {
  readonly uniforms = MIRROR;
  private rays = 0;
  /** From the world's axes to the last picture, for whatever is far and for whatever is near. */
  private readonly past = new Map<THREE.PerspectiveCamera, THREE.Matrix4>();

  /** `picture` is the last frame, or null if there is none to use. */
  begin(picture: THREE.Texture | null, rays: number): void {
    MIRROR.uPicture.value = picture;
    this.rays = picture ? rays : 0;
    MIRROR.uRays.value = 0;
  }

  /** What is drawn next is seen through this camera. `other` holds the depths of the other scene, whose units are `scale` of this one's. */
  use(camera: THREE.PerspectiveCamera, other: THREE.Texture | null = null, scale = 0): void {
    MIRROR.uOther.value = other;
    MIRROR.uOtherScale.value = other ? scale : 0;
    camera.updateMatrixWorld();
    const past = this.past.get(camera), m = camera.projectionMatrix.elements;
    MIRROR.uRays.value = past ? this.rays : 0;
    if (past) MIRROR.uPast.value.multiplyMatrices(past, camera.matrixWorld);
    MIRROR.uSpread.value.set(1 / m[0], 1 / m[5]);
  }

  /** The frame is done: remember how these cameras saw it. */
  keep(cameras: THREE.PerspectiveCamera[]): void {
    for (const c of cameras) {
      let m = this.past.get(c);
      if (!m) this.past.set(c, m = new THREE.Matrix4());
      m.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    }
  }
}
