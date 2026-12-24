import * as THREE from 'three';
import type { FleetDesk } from '../core/FleetDesk';
import type { RockFix } from '../core/MinerDesk';
import type { GameState } from '../core/GameState';
import type { Snapshot } from '../core/Simulation';
import { FONT, textWidth } from '../cockpit/CockpitScreens';
import { INK } from '../cockpit/config';
import type { SolarSystem } from '../sim/SolarSystem';
import { type Vec3, distance, dot, length, normalize, rotate, sub } from '../sim/math';
import { formatDistance } from '../ui/format';
import { drawnRadius } from './BodyView';
import type { ScreenPoint } from './Renderer';

type Mark = THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
const SHARP = 2;

/** A flat picture in pixels, drawn once on a small canvas. */
function mark(width: number, height: number, paint: (c: CanvasRenderingContext2D) => void): Mark {
  const canvas = document.createElement('canvas');
  canvas.width = width * SHARP; canvas.height = height * SHARP;
  const c = canvas.getContext('2d')!;
  c.scale(SHARP, SHARP);
  paint(c);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = false;
  map.minFilter = THREE.LinearFilter;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map, transparent: true, depthTest: false, depthWrite: false }));
  m.visible = false;
  return m;
}

function writing(text: string, color: string, size = 13): Mark {
  const w = Math.ceil(textWidth(text, size)) + 10;
  return mark(w, size + 8, (c) => {
    c.font = `${size}px ${FONT}`;
    c.textBaseline = 'middle';
    c.shadowColor = '#000'; c.shadowBlur = 5;
    c.fillStyle = color;
    for (let i = 0; i < 2; i++) c.fillText(text, 5, (size + 8) / 2);
  });
}

/**
 * Sighting marks projected on the windshield: the nose, the direction of travel, the destination and names.
 * They are drawn after space and before the cabin, so window frames cover them like anything else outside.
 */
export class SightView {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);
  private width = 1;
  private height = 1;
  private readonly reticle: Mark;
  private readonly stick: Mark;
  private readonly prograde: Mark;
  private readonly arrow: Mark;
  private readonly corners: Mark[];
  private readonly others: Record<'friend' | 'police' | 'foe', Mark[]>;
  private readonly names = new Map<string, Mark>();
  private readonly caption: Mark;
  private readonly captionCtx: CanvasRenderingContext2D;
  private captionText = '';

  constructor(private readonly system: SolarSystem) {
    const line = (c: CanvasRenderingContext2D, color: string, points: number[][], width = 1.6) => {
      c.strokeStyle = color; c.lineWidth = width;
      for (const [x1, y1, x2, y2] of points) { c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); }
    };
    this.reticle = mark(44, 44, (c) => {
      line(c, INK.cyan, [[2, 22, 14, 22], [30, 22, 42, 22], [22, 2, 22, 14], [22, 30, 22, 42]]);
      c.fillStyle = INK.cyan; c.beginPath(); c.arc(22, 22, 1.5, 0, 7); c.fill();
    });
    this.stick = mark(12, 12, (c) => { c.fillStyle = INK.cyan; c.beginPath(); c.arc(6, 6, 3.4, 0, 7); c.fill(); });
    this.prograde = mark(34, 34, (c) => {
      c.strokeStyle = INK.green; c.lineWidth = 2; c.beginPath(); c.arc(17, 17, 7, 0, 7); c.stroke();
      line(c, INK.green, [[17, 10, 17, 3], [10, 17, 3, 17], [24, 17, 31, 17]], 2);
    });
    this.arrow = mark(28, 28, (c) => { c.fillStyle = INK.amber; c.beginPath(); c.moveTo(25, 14); c.lineTo(6, 4); c.lineTo(10, 14); c.lineTo(6, 24); c.fill(); });
    this.corners = [0, 1, 2, 3].map((i) => mark(16, 16, (c) => {
      const x = i % 2 ? 14 : 2, y = i < 2 ? 2 : 14;
      line(c, INK.amber, [[x, y, 16 - x, y], [x, y, x, 16 - y]], 2.4);
    }));
    // Other ships get a small open wedge under them, in the colour of what they are.
    const wedges = (color: string, n: number) => Array.from({ length: n }, () => mark(16, 12, (c) => line(c, color, [[2, 10, 8, 3], [8, 3, 14, 10]], 2)));
    this.others = { friend: wedges(INK.cyan, 8), police: wedges('#8fb8ff', 4), foe: wedges(INK.red, 6) };
    this.scene.add(...this.others.friend, ...this.others.police, ...this.others.foe, this.reticle, this.stick, this.prograde, this.arrow, ...this.corners);
    this.enter();
    const captionCanvas = document.createElement('canvas');
    captionCanvas.width = 480 * SHARP; captionCanvas.height = 22 * SHARP;
    this.captionCtx = captionCanvas.getContext('2d')!;
    this.captionCtx.scale(SHARP, SHARP);
    const captionMap = new THREE.CanvasTexture(captionCanvas);
    captionMap.colorSpace = THREE.SRGBColorSpace;
    captionMap.generateMipmaps = false;
    captionMap.minFilter = THREE.LinearFilter;
    this.caption = new THREE.Mesh(
      new THREE.PlaneGeometry(480, 22),
      new THREE.MeshBasicMaterial({ map: captionMap, transparent: true, depthTest: false, depthWrite: false }),
    );
    this.caption.visible = false;
    this.scene.add(this.caption);
  }

  /** Write out the names of this system, in place of those of the last. */
  enter(): void {
    for (const m of this.names.values()) { m.removeFromParent(); m.geometry.dispose(); m.material.map?.dispose(); m.material.dispose(); }
    this.names.clear();
    for (const body of this.system.bodies) {
      const name = writing(body.name, body.isStation ? '#8fd9e0' : '#a9bfc4');
      this.names.set(body.id, name);
      this.scene.add(name);
    }
  }

  resize(width: number, height: number): void {
    this.width = width; this.height = height;
    Object.assign(this.camera, { right: width, top: height });
    this.camera.updateProjectionMatrix();
  }

  /** Whole pixels, so that thin strokes stay crisp. */
  private put(m: Mark, x: number, y: number): void { m.visible = true; m.position.set(Math.round(x), Math.round(this.height - y), 0); }

  update(state: GameState, rock: RockFix | null, fleet: FleetDesk, frame: Snapshot, project: (direction: { x: number; y: number; z: number }) => ScreenPoint, fov: number, goal: { name: string; way: Vec3 } | null,
    view: { labels: boolean; external: boolean; stick: { x: number; y: number } | null; bottom: number }): void {
    for (const m of this.scene.children) m.visible = false;
    const { system, width, height } = this;
    const taken: { x: number; y: number }[] = [];
    const inSight = (p: ScreenPoint) => p.onScreen && p.y < view.bottom;
    const focal = height / 2 / Math.tan((fov * Math.PI) / 360);

    // A rock that was picked out takes the brackets while it is close.
    const contact = fleet.contact;
    const used = { friend: 0, police: 0, foe: 0 };
    for (const c of fleet.all) {
      const to = sub(c.ship.position, state.ship.position), d = length(to), way = normalize(to), at = project(way);
      if (c === contact) {
        if (inSight(at)) { this.bracket(at, (0.014 / d) * focal, `${c.name}  ${formatDistance(d)}`); taken.push(at); } else this.point(at, view.bottom);
        continue;
      }
      const kind = fleet.isHostile(c) || c.kind === 'pirate' ? 'foe' : c.kind === 'patrol' ? 'police' : 'friend';
      if ((d > 40 && kind !== 'foe') || !inSight(at) || (!view.labels && kind !== 'foe')) continue;
      const wedge = this.others[kind][used[kind]++];
      if (wedge) this.put(wedge, at.x, at.y + Math.max(12, (0.02 / d) * focal));
    }

    const picked = rock && !state.autopilot && !contact ? rock : null;
    if (picked) {
      const to = sub(picked.rock.at, frame.shipPosition), at = project(normalize(to));
      if (inSight(at)) { this.bracket(at, (picked.rock.size / length(to)) * focal, `${picked.rock.name}  ${formatDistance(picked.gap)}`); taken.push(at); } else this.point(at, view.bottom);
    }

    // The star that the next jump leads to.
    if (goal && !contact && !picked && !state.targetId) { const at = project(goal.way); if (inSight(at)) { this.bracket(at, 10, goal.name); taken.push(at); } else this.point(at, view.bottom); }

    // Destination first, then nearest first, so that crowded labels drop the least useful one.
    const order = system.bodies.map((body) => { const offset = sub(frame.eph.position[body.id], frame.shipPosition), d = length(offset); return { body, offset, d, way: normalize(offset) }; })
      .sort((a, b) => Number(b.body.id === state.targetId) - Number(a.body.id === state.targetId) || a.d - b.d);
    for (const { body, d, way } of order) {
      const at = project(way), isTarget = body.id === state.targetId;
      const gap = body.kind === 'moon' ? distance(frame.eph.position[body.parent!.id], frame.eph.position[body.id]) : 0;
      const radius = ((body.kind === 'planet' || body.kind === 'moon' ? drawnRadius(body, d, gap) : body.radius) / d) * focal;
      if (isTarget && !picked && !contact) {
        if (inSight(at)) { this.bracket(at, radius, `${body.name}  ${formatDistance(d)}`); taken.push(at); }
        else if (body.id !== state.docked) this.point(at, view.bottom);
        continue;
      }
      if (!view.labels || !inSight(at) || radius >= 60 || body.id === state.docked) continue;
      // A moon is only worth naming from within its planet's neighbourhood.
      const useful = body.kind === 'planet' || body.kind === 'star' || d < (body.kind === 'moon' ? 400_000 : body.kind === 'port' ? 2500 : 60_000);
      if (!useful || taken.some((t) => Math.abs(t.x - at.x) < 90 && Math.abs(t.y - at.y) < 18)) continue;
      if (order.some((o) => o.body !== body && o.d < d && Math.acos(Math.min(1, dot(o.way, way))) < o.body.radius / o.d)) continue;
      const name = this.names.get(body.id)!;
      this.put(name, at.x + (body.kind === 'star' ? Math.max(30, radius + 14) : Math.max(6, radius + 6)) + name.geometry.parameters.width / 2, at.y);
      taken.push(at);
    }

    const nose = project(rotate(frame.attitude, { x: 0, y: 0, z: -1 }));
    if (!view.external && nose.onScreen) this.put(this.reticle, nose.x, nose.y);
    if (view.stick) this.put(this.stick, (view.external ? width / 2 : nose.x) + view.stick.x * 60, (view.external ? height / 2 : nose.y) + view.stick.y * 60);
    const v = state.ship.velocity;
    if (length(v) > 0.02) { const heading = project(normalize(v)); if (inSight(heading)) this.put(this.prograde, heading.x, heading.y); }
  }

  private bracket(at: ScreenPoint, radius: number, text: string): void {
    const half = Math.min(this.height * 0.3, Math.max(14, radius * 1.08));
    this.corners.forEach((c, i) => this.put(c, at.x + (i % 2 ? half - 6 : 6 - half), at.y + (i < 2 ? 6 - half : half - 6)));
    // Close in, the name would sit on top of the place; the instruments show it anyway.
    if (half > 120) return;
    if (text !== this.captionText) {
      this.captionText = text;
      const c = this.captionCtx;
      c.clearRect(0, 0, 480, 22);
      c.font = `14px ${FONT}`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.shadowColor = '#000'; c.shadowBlur = 5;
      c.fillStyle = INK.amber;
      for (let i = 0; i < 2; i++) c.fillText(text, 240, 11);
      this.caption.material.map!.needsUpdate = true;
    }
    this.put(this.caption, at.x, at.y + half + 14);
  }

  /** At the edge of the view, point the way to a destination that is out of sight. */
  private point(at: ScreenPoint, bottom: number): void {
    const cx = this.width / 2, cy = bottom / 2 + 10;
    const angle = Math.atan2(at.y - this.height / 2, at.x - cx);
    this.put(this.arrow, cx + Math.cos(angle) * Math.min(this.width * 0.3, 420), cy + Math.sin(angle) * bottom * 0.33);
    this.arrow.rotation.z = -angle;
  }
}
