import * as THREE from 'three';
import type { CelestialBody } from '../sim/CelestialBody';
import { type Vec3, cross, normalize, scale, sub } from '../sim/math';
import type { Ephemeris, SolarSystem } from '../sim/SolarSystem';
import { east } from '../sim/Surface';
import { glowSprite } from './ShipView';
import { type Light, Structure } from './Place';
import { Kit } from './structures/Kit';
import type { Bounce } from './structures/Bounce';
import { LAMPS, PORT_DESIGNS, type PortDesign } from './structures/ports';

/** Buildings are under a pixel or two beyond this many km; only the beacon shows. */
const BUILD_WITHIN = 250;

/** How much dust a world's ground gives off. Woomera is tended, and ice does not blow about. */
const SOIL: Record<string, number> = { earth: 0.3, mars: 1, ceres: 0.7, europa: 0.35, callisto: 0.6, titan: 0.6 };

/** A sheet over the ground that shows pools of lamplight, and shade close to the walls. */
function floorLight(): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(720, 720).rotateX(-Math.PI / 2).translate(0, 0.45, 0), new THREE.ShaderMaterial({
    uniforms: {
      uBounce: { value: null }, uLow: { value: new THREE.Vector3() }, uSize: { value: new THREE.Vector3(1, 1, 1) }, uCell: { value: 1 }, uSeen: { value: 0 },
      uSoil: { value: new THREE.Color() }, uLamps: { value: 1 },
    },
    vertexShader: `#include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vAt;
      void main() {
        vAt = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `#include <common>
      #include <logdepthbuf_pars_fragment>
      uniform mediump sampler3D uBounce; uniform vec3 uLow, uSize, uSoil; uniform float uCell, uSeen, uLamps; varying vec3 vAt;
      void main() {
        #include <logdepthbuf_fragment>
        vec4 low = texture(uBounce, (vec3(vAt.x, uCell * 0.9, vAt.z) - uLow) / uSize), high = texture(uBounce, (vec3(vAt.x, uCell * 2.4, vAt.z) - uLow) / uSize);
        float edge = uSeen * smoothstep(360.0, 300.0, max(abs(vAt.x), abs(vAt.z)));
        // Lamplight is added and shade is taken away in one go.
        gl_FragColor = vec4(uSoil * (low.rgb * low.rgb * 0.7 + high.rgb * high.rgb * 0.5) * edge * uLamps, 1.0);
        #include <colorspace_fragment>
        gl_FragColor.a = clamp((low.a - 0.12) * 0.7 + high.a * 0.45, 0.0, 0.62) * edge;
      }`,
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  }));
  mesh.frustumCulled = false;
  mesh.visible = false;
  return mesh;
}

/** One port on the ground, built from its own design in `structures/ports.ts` when it first comes into sight. */
export class PortView {
  readonly group = new THREE.Group();
  /** km from the camera. */
  distance = Infinity;
  private readonly beacon = glowSprite(0xff5a48, 1);
  private readonly lamps: THREE.Sprite[] = [];
  private readonly design: PortDesign;
  private built: Structure | null = null;
  private readonly floor = floorLight();

  constructor(readonly body: CelestialBody, private readonly system: SolarSystem) {
    this.design = PORT_DESIGNS[body.def.design ?? body.id] ?? PORT_DESIGNS.littrow;
    // The ground has its own shader, so the shadows on it are drawn as a sheet just above.
    const shade = new THREE.Mesh(new THREE.PlaneGeometry(720, 720).rotateX(-Math.PI / 2).translate(0, 0.5, 0), new THREE.ShadowMaterial({ opacity: 0.55, depthWrite: false }));
    shade.receiveShadow = true;
    shade.frustumCulled = false;
    this.group.add(shade, this.floor);
    this.beacon.position.set(...this.design.beacon);
    this.group.add(this.beacon);
    for (const [x, z] of LAMPS) {
      const lamp = glowSprite(0xfff0cf, 0.8);
      lamp.position.set(x, 16, z);
      lamp.scale.setScalar(16);
      this.lamps.push(lamp);
      this.group.add(lamp);
    }
    this.group.scale.setScalar(0.001);
  }

  private build(): void {
    const kit = new Kit(50), warm = new THREE.Color(0xfff0cf);
    this.design.draw(kit);
    this.built = new Structure(this.group, kit, { ...this.design.palette, ...this.body.def.paint }, true, LAMPS.map(([x, z]) => ({ at: [x, 13, z], color: warm, power: 11 })));
    const soil = new THREE.Color(this.body.parent!.def.color).multiplyScalar(0.8), airy = !!this.body.parent!.def.atmosphere;
    // Wind carries the dust higher up the walls.
    this.built.around.uniforms.uSoil.value.set(soil.r, soil.g, soil.b, SOIL[this.body.parent!.id] ?? (airy ? 0.6 : 0.8));
    this.built.onLit = (b: Bounce) => {
      const u = this.floor.material.uniforms;
      u.uBounce.value = b.texture; u.uLow.value.copy(b.low); u.uSize.value.copy(b.size); u.uCell.value = b.cell;
      u.uSoil.value.copy(soil);
      this.floor.visible = true;
    };
  }

  dispose(): void { this.built?.dispose(); this.floor.geometry.dispose(); this.floor.material.dispose(); }

  update(eph: Ephemeris, camera: Vec3, pixelsPerRadian: number, seconds: number, light: Light, dt: number): void {
    const at = eph.position[this.body.id];
    const o = sub(at, camera);
    this.distance = Math.hypot(o.x, o.y, o.z);
    // The beacon reads as a spark of light from far off; the rest needs to be close.
    this.group.visible = (0.3 / this.distance) * pixelsPerRadian > 0.6;
    if (!this.group.visible) return;
    if (!this.built && this.distance < BUILD_WITHIN) this.build();
    this.group.position.set(o.x, o.y, o.z);
    const world = this.system.get(this.body.parent!.id);
    const up = normalize(sub(at, eph.position[world.id])), e = east(up, world), south = scale(cross(up, e), -1);
    this.group.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(
      new THREE.Vector3(e.x, e.y, e.z), new THREE.Vector3(up.x, up.y, up.z), new THREE.Vector3(south.x, south.y, south.z)));
    if (this.built) {
      this.built.update(this.group.quaternion, new THREE.Vector3(o.x, o.y, o.z).multiplyScalar(-1000), this.body, eph, light, dt);
      this.floor.material.uniforms.uSeen.value = this.built.around.uniforms.uBounceSeen.value.x;
      this.floor.material.uniforms.uLamps.value = this.built.around.uniforms.uLamps.value;
    }
    this.beacon.scale.setScalar(Math.max(22, this.distance * 9));
    this.beacon.material.opacity = seconds % 1.6 < 0.25 ? 1 : 0.12;
  }
}
