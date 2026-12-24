import * as THREE from 'three';
import { CockpitCamera } from '../cockpit/CockpitCamera';

export type CameraMode = 'cockpit' | 'external';

/** The pilot's eye, in metres from the middle of the ship. */
export const SEAT = new THREE.Vector3(0, 1.2, -13);

/** Places the camera, in metres, relative to the ship. */
export class CameraRig {
  mode: CameraMode = 'external';
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.04, 5000);
  readonly head = new CockpitCamera();
  /** Orbit angles and distance of the external camera. */
  private yaw = 0;
  private pitch = 0.2;
  private zoom = 52;
  private smoothZoom = 52;
  /** Half the length of the ship that the distance was chosen for. */
  private reach = 21;
  private readonly lag = new THREE.Quaternion();
  private started = false;
  private rough = 0;
  private readonly jolt = new THREE.Quaternion();

  orbit(dx: number, dy: number): void {
    this.yaw -= dx * 0.005;
    this.pitch = Math.min(1.5, Math.max(-1.5, this.pitch + dy * 0.005));
  }
  /** Stand back as far as a ship of this half length needs. */
  fit(reach: number): void {
    this.zoom *= reach / this.reach;
    this.reach = reach;
  }
  zoomBy(steps: number): void {
    if (this.mode === 'cockpit') this.head.zoomBy(steps);
    else this.zoom = Math.min(400, Math.max(this.reach * 1.4, this.zoom * Math.pow(1.12, steps)));
  }
  recentre(): void {
    if (this.mode === 'cockpit') this.head.recentre();
    else { this.yaw = 0; this.pitch = 0.2; }
  }

  /** `rough` is how much the air throws the ship about, 0 to 1. */
  update(attitude: THREE.Quaternion, dt: number, rough = 0, seconds = 0): void {
    const { camera, head } = this;
    if (!this.started) { this.lag.copy(attitude); this.started = true; }
    if (this.mode === 'cockpit') {
      // The cabin turns with the ship; the head turns inside the cabin.
      this.lag.copy(attitude);
      head.update(camera.aspect, dt);
      camera.fov = head.fov;
      camera.quaternion.copy(attitude).multiply(head.quaternion);
      camera.position.copy(SEAT).add(head.position).applyQuaternion(attitude);
    } else {
      camera.fov = 55;
      // The chase view trails turns slightly, which makes the ship's motion readable.
      this.lag.slerp(attitude, 1 - Math.exp(-dt * 6));
      this.smoothZoom += (this.zoom - this.smoothZoom) * (1 - Math.exp(-dt * 8));
      const orbit = new THREE.Quaternion().setFromEuler(new THREE.Euler(-this.pitch, this.yaw, 0, 'YXZ'));
      camera.quaternion.copy(this.lag).multiply(orbit);
      camera.position.set(0, this.smoothZoom * 0.06, this.smoothZoom).applyQuaternion(camera.quaternion);
    }
    this.rough += (rough - this.rough) * (1 - Math.exp(-dt * 2));
    if (this.rough > 0.005) {
      // A slow heave with a quick rattle on it. The head feels it more than a camera outside.
      const wave = (a: number, b: number) => Math.sin(seconds * a) * 0.5 + Math.sin(seconds * b + a) * 0.3 + Math.sin(seconds * (a + b) * 1.9) * 0.2;
      const k = this.rough * (this.mode === 'cockpit' ? 0.011 : 0.006), gust = 0.55 + 0.45 * Math.sin(seconds * 0.7) * Math.sin(seconds * 1.13);
      camera.quaternion.multiply(this.jolt.setFromEuler(new THREE.Euler(wave(7.1, 12.7) * k * gust, wave(5.3, 9.1) * k * 0.6 * gust, wave(4.1, 10.9) * k * gust)));
    }
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }
}
