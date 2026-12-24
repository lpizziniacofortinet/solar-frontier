import * as THREE from 'three';
import type { CelestialBody } from '../sim/CelestialBody';
import { type Vec3, sub } from '../sim/math';
import { positionAtAnomaly } from '../sim/OrbitalMechanics';
import type { Ephemeris, SolarSystem } from '../sim/SolarSystem';

const POINTS = 720;

/** Faint orbits drawn in space itself: the quickest way to see where you are and where things go. */
export class OrbitLines {
  readonly group = new THREE.Group();
  private readonly lines: { body: CelestialBody; line: THREE.LineLoop<THREE.BufferGeometry, THREE.ShaderMaterial> }[] = [];

  constructor(system: SolarSystem) {
    for (const body of system.bodies) {
      if (!body.orbit || body.kind === 'station') continue;
      const points = new Float32Array(POINTS * 3);
      for (let i = 0; i < POINTS; i++) {
        const p = body.orbitToSim(positionAtAnomaly(body.orbit, (i / POINTS) * 2 * Math.PI));
        points.set([p.x, p.y, p.z], i * 3);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(points, 3));
      const size = body.orbit.semiMajorAxis;
      const line = new THREE.LineLoop(geometry, new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(body.def.color) }, uAlpha: { value: 0 },
          uFade: { value: new THREE.Vector2(size * 0.004, size * 0.08) },
        },
        vertexShader: /* glsl */ `
          #include <common>
          #include <logdepthbuf_pars_vertex>
          varying float vNear; uniform vec2 uFade;
          void main() {
            vec4 world = modelMatrix * vec4(position, 1.0);
            // Fade out close by, where a straight segment would give the curve away.
            vNear = smoothstep(uFade.x, uFade.y, length(world.xyz));
            gl_Position = projectionMatrix * viewMatrix * world;
            #include <logdepthbuf_vertex>
          }`,
        fragmentShader: /* glsl */ `
          #include <common>
          #include <logdepthbuf_pars_fragment>
          varying float vNear; uniform vec3 uColor; uniform float uAlpha;
          void main() {
            #include <logdepthbuf_fragment>
            gl_FragColor = vec4(uColor, uAlpha * vNear);
            #include <colorspace_fragment>
          }`,
        transparent: true, depthWrite: false,
      }));
      line.frustumCulled = false;
      line.renderOrder = -1;
      this.lines.push({ body, line });
      this.group.add(line);
    }
  }

  dispose(): void { for (const { line } of this.lines) { line.geometry.dispose(); line.material.dispose(); } }

  update(eph: Ephemeris, camera: Vec3, targetId: string | null): void {
    for (const { body, line } of this.lines) {
      const o = sub(eph.position[body.parent!.id], camera);
      line.position.set(o.x, o.y, o.z);
      let alpha = body.id === targetId ? 0.5 : 0.2;
      if (body.kind === 'moon') {
        // Moon orbits belong to their planet's neighbourhood.
        const d = Math.hypot(o.x, o.y, o.z) / body.orbit!.semiMajorAxis;
        alpha *= Math.min(1, Math.max(0, (12 - d) / 6));
      }
      line.visible = alpha > 0.005;
      line.material.uniforms.uAlpha.value = alpha;
    }
  }
}
