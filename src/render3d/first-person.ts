/**
 * First-person view: the yard in 3D from the driver's seat, with nearside
 * and offside mirrors rendered from the real mirror heads.
 *
 * The yard floor is the 2D game's own top-down drawing turned into a
 * texture, so bay lines, numbers and hatching match the overhead view
 * exactly. The rig, parked trailers and the yard's props (docks, buffers,
 * fence, lamp posts, scenery) are Blender models; buildings are clad boxes,
 * and cones, bollards and kerbs simple shapes. Everything that never moves
 * is merged once per level so a view takes few draw calls.
 */
import { BRAND, brandLogo } from '../config/brand.ts';
import { theme } from '../config/theme.ts';
import { TRAILER, type VehicleSpec } from '../config/vehicle.ts';
import { DEG, damp, wrapAngle } from '../core/math.ts';
import type { Obstacle } from '../game/obstacles.ts';
import type { Session } from '../game/session.ts';
import type { Bay, YardLayout } from '../game/yard.ts';
import type { Artic } from '../physics/artic.ts';
import { Atmosphere } from '../render/atmosphere.ts';
import { drawYard } from '../render/draw-yard.ts';
import { GL, MAX_LIGHTS, type Environment, type Light, type Mesh, type RGBA } from './gl.ts';
import { frame, lookAt, multiply, ortho, perspective, place, transformDir, transformPoint, type Mat4 } from './mat4.ts';
import { Cluster } from './cluster.ts';
import { VehicleModels } from './vehicle-models.ts';
import { dressYard, FENCE_MARGIN, type Dressing } from './yard-dressing.ts';
import { MeshBuilder, type Built } from './mesh-builder.ts';
import { bake, YardModels, type Batch, type Restyle } from './yard-models.ts';

/** A mirror inset on screen, CSS pixels from the top-left. */
export interface MirrorRect {
  side: -1 | 1; // -1 nearside (left), +1 offside (right, the driver's side)
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FirstPersonFrame {
  viewW: number;
  viewH: number;
  dpr: number;
  /** Where the driver is looking, relative to straight ahead (radians, + = right). */
  lookYaw: number;
  mirrors: MirrorRect[];
  /** Seconds since the last frame (0 while paused), for the dials. */
  dt: number;
  /** -1, 0 or 1: the pedal being pressed. */
  throttle: number;
  /**
   * Where the camera is: the driver's seat (default), a chase camera above
   * and ahead of the rig looking back along it, or a slow orbit round the
   * rig for the briefing and results screens.
   */
  camera?: 'driver' | 'chase' | 'orbit';
  /** The player's swing round, tilt and zoom of the chase camera. */
  chase?: ChaseView;
}

/** The player's adjustments to the chase camera (all 0 / 1 = the default spot). */
export interface ChaseView {
  /** Radians round the rig from the default spot, + = clockwise from above. */
  yaw: number;
  /** Radians up (+) or down (-) from the default height. */
  pitch: number;
  /** Distance multiplier: < 1 closer, > 1 further. */
  zoom: number;
}

const CHASE_PITCH = 27 * DEG;
/** The chase camera's default spot: off to the driver's side, so the trailer's flank shows. */
const CHASE_YAW = 28 * DEG;
const ORBIT_PITCH = 16 * DEG;
const ORBIT_SPEED = 0.3; // radians per second of the sweep's phase
/** How far the sweep swings each side of straight ahead of the cab. */
const ORBIT_SWING = 75 * DEG;

// ---- Vehicle geometry (metres, vehicle frames: +x forwards, +z right) ----------

/** Driver's eye: right-hand seat, about 2.5 m up. */
const DECK = 1.3; // trailer floor height

/**
 * Where things are on this vehicle (cab frame for the eye and mirrors,
 * kingpin frame for the body). Every cab is the same, so the eye and mirror
 * heads sit at the same place relative to the front bumper.
 */
function layout(spec: VehicleSpec) {
  const t = spec.tractor;
  const T = spec.trailer;
  const cabFront = t.wheelbase + t.frontOverhang;
  return {
    cabFront,
    cabRear: cabFront - t.cabLength,
    eye: { x: cabFront - 0.95, y: 2.55, z: 0.55 },
    mirrorX: cabFront - 0.45,
    mirrorZ: t.width / 2 + t.mirrorReach,
    tRear: -(T.length - T.kingpinSetback),
    tFront: T.kingpinSetback,
    /** Floor and roof of the body, for the logo and the simple shapes. */
    floor: spec.kind === 'rigid' ? 1.34 : DECK,
    top: T.height,
  };
}

const BUILDING_HEIGHT = 9;
const POD_HEIGHT = 6.2;
/** The dock model is built for this bay width and stretched to fit each bay. */
const DOCK_MODEL_BAY = 3.8;
/** Cladding texture tile: metres across and up. */
const CLAD_TILE: [number, number] = [2, 4];
const FENCE_HEIGHT = 2.2;
const GROUND_MARGIN = 30;

/**
 * The rig's length and middle (cab front to trailer tail, or to the
 * tractor's tail when the trailer's still parked), and the heading it lies
 * along.
 */
function rigSpan(a: Artic, v: ReturnType<typeof layout>) {
  const cab = frame(a.x, 0, a.y, a.heading);
  const front = transformPoint(cab, v.cabFront, 0, 0);
  const withTrailer = a.coupled || a.rigid;
  const rear = withTrailer
    ? transformPoint(frame(a.kingpin.x, 0, a.kingpin.y, a.trailerHeading), v.tRear, 0, 0)
    : transformPoint(cab, -a.spec.tractor.rearOverhang, 0, 0);
  return {
    spine: withTrailer ? a.trailerHeading : a.heading,
    L: Math.hypot(front[0] - rear[0], front[2] - rear[2]),
    centre: [(front[0] + rear[0]) / 2, 1.6, (front[2] + rear[2]) / 2],
  };
}

function rgb(hex: string, a = 1): RGBA {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.replace(/./g, (c) => c + c) : h.slice(0, 6), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, a];
}

const BLACK: RGBA = [0.06, 0.06, 0.07, 1];
const TYRE: RGBA = [0.08, 0.08, 0.08, 1];
const CHASSIS: RGBA = [0.14, 0.15, 0.16, 1];
const STEEL: RGBA = [0.62, 0.65, 0.68, 1];
const GLASS: RGBA = [0.12, 0.16, 0.2, 1];
const CONE: RGBA = [1, 0.42, 0.05, 1];
const WHITE: RGBA = [0.95, 0.95, 0.95, 1];
const YELLOW: RGBA = [1, 0.8, 0.05, 1];
const DASH: RGBA = [0.11, 0.12, 0.13, 1];
const TRIM: RGBA = [0.2, 0.21, 0.23, 1];
const WALL_CLADDING: RGBA = [0.78, 0.8, 0.82, 1];
const PLINTH: RGBA = [0.6, 0.59, 0.56, 1];
const COPING: RGBA = [0.3, 0.32, 0.35, 1];
const PIPE: RGBA = [0.28, 0.3, 0.33, 1];

/** Per-yard GPU resources, rebuilt when the level changes. */
interface YardAssets {
  yard: YardLayout;
  ground: WebGLTexture;
  signs: Map<string, WebGLTexture>;
  dressing: Dressing;
  /** Buildings, neighbouring units and dock floodlights, merged. */
  blocks: Built[];
  /** Personnel doors on the buildings' yard-facing walls. */
  doors: { x: number; z: number; heading: number }[];
  /** Every prop model in the yard merged (once the models have loaded). */
  props: Batch | null;
}

export class FirstPerson {
  private g: GL;
  private assets: YardAssets | null = null;
  private logo: WebGLTexture | null = null;
  private logoAspect = 3;
  private door: WebGLTexture;
  private cladding: WebGLTexture;
  private skyTex: WebGLTexture;
  private sky: Mesh;
  private models: VehicleModels;
  private yardModels: YardModels;
  private cluster = new Cluster();
  private clusterTex: WebGLTexture | null = null;
  /** Wheel roll angles, from how far each axle has moved. */
  private spinTractor = 0;
  private spinTrailer = 0;
  private lastPos: { x: number; y: number; ax: number; ay: number } | null = null;
  /** The outside cameras' smoothed heading (follows the trailer), and the orbit's angle. */
  private camHeading: number | null = null;
  private orbitAngle = 0;

  /** Throws if WebGL2 isn't available: check `FirstPerson.supported()` first. */
  constructor(readonly canvas: HTMLCanvasElement) {
    this.g = new GL(canvas);
    this.door = this.g.texture(doorTexture());
    this.cladding = this.g.texture(claddingTexture(), true);
    this.skyTex = this.g.texture(skyTexture(), true);
    this.sky = skyDome(this.g);
    this.models = new VehicleModels(this.g);
    this.yardModels = new YardModels(this.g);
  }

  static supported(): boolean {
    try {
      const c = document.createElement('canvas');
      return !!c.getContext('webgl2');
    } catch {
      return false;
    }
  }

  private ensureAssets(yard: YardLayout): YardAssets {
    if (this.assets?.yard === yard) return this.assets;
    if (this.assets) {
      this.g.deleteTexture(this.assets.ground);
      for (const t of this.assets.signs.values()) this.g.deleteTexture(t);
      for (const b of this.assets.blocks) this.g.deleteMesh(b.mesh);
      if (this.assets.props) this.yardModels.freeBatch(this.assets.props);
    }
    const signs = new Map<string, WebGLTexture>();
    for (const b of yard.bays) if (b.buffers) signs.set(b.label, this.g.texture(signTexture(b.label, !!b.target)));
    const dressing = dressYard(yard);
    const mb = new MeshBuilder();
    const doors: YardAssets['doors'] = [];
    const night = !!yard.conditions.night;
    for (const b of yard.buildings) {
      const L = b.w;
      const W = b.h;
      const pod = Math.min(L, W) < 4;
      buildBlock(mb, b.x + b.w / 2, b.y + b.h / 2, L, W, pod ? POD_HEIGHT : BUILDING_HEIGHT, (b.angle ?? 0) * DEG, WALL_CLADDING, pod ? null : yard, doors);
    }
    for (const u of dressing.units) buildBlock(mb, u.x, u.z, u.w, u.d, u.h, 0, u.colour, null, doors);
    // Floodlights on the wall above each dock, lighting the apron.
    for (const bay of yard.bays) {
      if (!bay.buffers) continue;
      const F = frame(bay.x, 0, bay.y, bay.heading * DEG);
      mb.box(place(F, 0.15, 5.75, 0, 0.3, 0.12, 0.45), CHASSIS);
      mb.box(place(F, 0.16, 5.685, 0, 0.26, 0.01, 0.4), [1, 0.96, 0.85, 1], night ? 1.6 : 0.1);
    }
    this.assets = { yard, ground: this.g.texture(groundTexture(yard, dressing)), signs, dressing, blocks: mb.build(this.g), doors, props: null };
    return this.assets;
  }

  private ensureLogo(): void {
    if (this.logo || !BRAND.trailerRoofLogo) return;
    const img = brandLogo('onDark');
    if (!img) return;
    this.logo = this.g.texture(img);
    this.logoAspect = img.naturalWidth / img.naturalHeight;
  }

  render(session: Session, f: FirstPersonFrame): void {
    const g = this.g;
    const { viewW, viewH, dpr } = f;
    const pw = Math.round(viewW * dpr);
    const ph = Math.round(viewH * dpr);
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    const yard = session.yard;
    const artic = session.artic;
    const assets = this.ensureAssets(yard);
    this.ensureLogo();
    const env = environment(yard, artic, session, assets.dressing);
    this.rollWheels(artic);
    const cab = frame(artic.x, 0, artic.y, artic.heading);
    this.models.use(artic.spec);
    const v = layout(artic.spec);
    const camera = f.camera ?? 'driver';
    const rig = rigSpan(artic, v);
    if (camera !== 'driver') {
      // From outside: the whole rig, no mirrors and no cab interior.
      const c = this.outsideCamera(session, f, camera, v);
      this.shadowPass(session, assets, env, rig.centre, Math.max(45, c.dist * 0.75));
      const aspect = pw / ph;
      const fovY = Math.min(62 * DEG, Math.max(38 * DEG, 2 * Math.atan(Math.tan(34 * DEG) / aspect)));
      const vp = multiply(perspective(fovY, aspect, 0.3, 900), lookAt(c.eye, c.target));
      g.beginView(0, 0, pw, ph, vp, c.eye, env);
      this.drawWorld(session, assets, false);
      g.endViews();
      return;
    }
    this.camHeading = null;
    this.updateCluster(session, f);
    this.shadowPass(session, assets, env, rig.centre, 50);

    // Driver's view.
    const eye = transformPoint(cab, v.eye.x, v.eye.y, v.eye.z);
    const yaw = f.lookYaw;
    const pitch = -0.1 + Math.min(0, -Math.abs(yaw) * 0.08);
    const dir = transformDir(cab, Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch), Math.sin(yaw) * Math.cos(pitch));
    const aspect = pw / ph;
    const hfov = 88 * DEG;
    const fovY = Math.min(72 * DEG, Math.max(42 * DEG, 2 * Math.atan(Math.tan(hfov / 2) / aspect)));
    const vp = multiply(perspective(fovY, aspect, 0.05, 600), lookAt(eye, [eye[0] + dir[0], eye[1] + dir[1], eye[2] + dir[2]]));
    g.beginView(0, 0, pw, ph, vp, eye, env);
    this.drawWorld(session, assets, true);

    // Mirrors: look back down the side from each mirror head, reflected.
    for (const m of f.mirrors) {
      const mx = Math.round(m.x * dpr);
      const my = Math.round((viewH - m.y - m.h) * dpr);
      const mw = Math.round(m.w * dpr);
      const mh = Math.round(m.h * dpr);
      if (mw < 8 || mh < 8) continue;
      const head = transformPoint(cab, v.mirrorX, 2.35, m.side * v.mirrorZ);
      const out = 7 * DEG;
      const down = 5 * DEG;
      const look = transformDir(cab, -Math.cos(out), -Math.sin(down), m.side * Math.sin(out));
      const a = mw / mh;
      const mfovY = 2 * Math.atan(Math.tan(13 * DEG) / a);
      const proj = perspective(mfovY, a, 0.1, 400);
      proj[0] = -proj[0]; // mirror image
      const mvp = multiply(proj, lookAt(head, [head[0] + look[0], head[1] + look[1], head[2] + look[2]]));
      g.beginView(mx, my, mw, mh, mvp, head, env);
      this.drawWorld(session, assets, false);
    }
    g.endViews();
  }

  /**
   * The chase and orbit cameras. Both circle a point in the middle of the
   * rig, measured from the trailer's heading (smoothed, so a steering
   * change doesn't swing the view): the chase camera sits high above and
   * ahead of the cab looking back along the trailer, towards the bay when
   * reversing; the orbit sweeps slowly round the front, lower down.
   */
  private outsideCamera(session: Session, f: FirstPersonFrame, camera: 'chase' | 'orbit', v: ReturnType<typeof layout>) {
    const { spine, L, centre } = rigSpan(session.artic, v);

    // Snap at the start of a run (or a restart); otherwise ease round.
    if (this.camHeading === null || session.stepCount === 0) this.camHeading = spine;
    else this.camHeading += wrapAngle(spine - this.camHeading) * damp(1.4, f.dt);

    let yaw: number;
    let pitch: number;
    let dist: number;
    let target = centre;
    if (camera === 'orbit') {
      // A slow sweep round the front of the rig, side to side: a full circle
      // would pass through the dock building when the trailer's on the bay.
      this.orbitAngle += f.dt * ORBIT_SPEED;
      yaw = this.camHeading + ORBIT_SWING * Math.sin(this.orbitAngle);
      pitch = ORBIT_PITCH;
      dist = L * 0.72 + 6;
      target = [centre[0], 1.9, centre[2]];
    } else {
      const c = f.chase ?? { yaw: 0, pitch: 0, zoom: 1 };
      yaw = this.camHeading + CHASE_YAW + c.yaw;
      pitch = Math.min(80 * DEG, Math.max(8 * DEG, CHASE_PITCH + c.pitch));
      dist = (L * 1.05 + 9) * c.zoom;
      // Aim a little behind the middle, so the trailer's tail and the bay get more of the view.
      const back = transformDir(frame(0, 0, 0, this.camHeading), -1, 0, 0);
      target = [centre[0] + back[0] * L * 0.1, 1.2, centre[2] + back[2] * L * 0.1];
    }
    // An upright phone sees less width: stand further back.
    const aspect = f.viewW / Math.max(1, f.viewH);
    if (aspect < 1) dist *= Math.min(1.9, 1 / aspect);
    const dir = transformDir(frame(0, 0, 0, yaw), 1, 0, 0);
    const eye = [
      target[0] + dir[0] * Math.cos(pitch) * dist,
      Math.max(1.2, target[1] + Math.sin(pitch) * dist),
      target[2] + dir[2] * Math.cos(pitch) * dist,
    ];
    return { eye, target, dist };
  }

  /**
   * Draw the sun's view of everything near `focus` into the shadow map, for
   * the views drawn after it (mirrors included). The box is snapped to whole
   * shadow texels so shadow edges don't crawl as the rig moves. No sun (night)
   * means no shadows; overcast rain gets faint ones.
   */
  private shadowPass(session: Session, assets: YardAssets, env: Environment, focus: number[], radius: number): void {
    const g = this.g;
    if (env.sun < 0.2) {
      g.noShadows();
      return;
    }
    const sd = env.sunDir;
    const V = lookAt([sd[0] * 400, sd[1] * 400, sd[2] * 400], [0, 0, 0], Math.abs(sd[1]) > 0.99 ? [0, 0, 1] : [0, 1, 0]);
    const fx = V[0] * focus[0] + V[4] * focus[1] + V[8] * focus[2] + V[12];
    const fy = V[1] * focus[0] + V[5] * focus[1] + V[9] * focus[2] + V[13];
    const fz = V[2] * focus[0] + V[6] * focus[1] + V[10] * focus[2] + V[14];
    const texel = (radius * 2) / g.shadowSize;
    const cx = Math.round(fx / texel) * texel;
    const cy = Math.round(fy / texel) * texel;
    const P = ortho(cx - radius, cx + radius, cy - radius, cy + radius, -fz - 150, -fz + 150);
    g.beginShadow(multiply(P, V), session.yard.conditions.rain ? 0.45 : 1);
    this.drawWorld(session, assets, false);
    g.endShadow();
  }

  /** Move the dials and upload the cluster's picture when it's been redrawn. */
  private updateCluster(session: Session, f: FirstPersonFrame): void {
    if (!this.models.ready) return;
    const a = session.artic;
    if (session.stepCount === 0) this.cluster.reset();
    const redrawn = this.cluster.update({
      dt: f.dt,
      speed: a.speed,
      gear: a.gear,
      throttle: f.throttle,
      handbrake: a.handbrake,
      braking: a.braking,
      coupled: a.coupled,
      pickUp: !!session.yard.pickup,
      night: !!session.yard.conditions.night,
    });
    if (!redrawn) return;
    if (this.clusterTex) this.g.updateTexture(this.clusterTex, this.cluster.canvas);
    else this.clusterTex = this.g.texture(this.cluster.canvas);
  }

  /** Turn the wheels by how far the tractor's rear axle and the trailer's bogie moved. */
  private rollWheels(artic: Artic): void {
    const ax = artic.trailerAxle;
    const now = { x: artic.x, y: artic.y, ax: ax.x, ay: ax.y };
    const last = this.lastPos;
    this.lastPos = now;
    // A big jump is a restart, not driving.
    if (!last || Math.hypot(now.x - last.x, now.y - last.y) > 3 || Math.hypot(now.ax - last.ax, now.ay - last.ay) > 3) return;
    const along = (dx: number, dy: number, h: number) => dx * Math.cos(h) + dy * Math.sin(h);
    this.spinTractor -= along(now.x - last.x, now.y - last.y, artic.heading) / (artic.spec.tractor.wheelDiameter / 2);
    this.spinTrailer -= along(now.ax - last.ax, now.ay - last.ay, artic.trailerHeading) / (artic.spec.trailer.wheelDiameter / 2);
  }

  // ---- Scene -------------------------------------------------------------------

  private drawWorld(session: Session, a: YardAssets, driverView: boolean): void {
    const g = this.g;
    const yard = session.yard;
    const I = frame(0, 0, 0, 0);
    const night = !!yard.conditions.night;

    const props = this.yardModels.ready;
    const d = a.dressing;

    // Sky with clouds and far hills (in rain, just the murk).
    if (!yard.conditions.rain) {
      const tint: RGBA = night ? [0.05, 0.055, 0.07, 1] : [1, 1, 1, 1];
      g.draw(this.sky, place(I, yard.width / 2, 0, yard.height / 2, 1, 1, 1), tint, { texture: this.skyTex, unlit: true });
    }

    // Ground: endless grass, then the yard texture on top, and the road on out.
    g.draw(g.quad, place(I, yard.width / 2, -0.03, yard.height / 2, 3000, 3000, 1, 0, -Math.PI / 2), rgb(theme.yardGrass));
    const gw = yard.width + GROUND_MARGIN * 2;
    const gh = yard.height + GROUND_MARGIN * 2;
    g.draw(g.quad, place(I, yard.width / 2, 0, yard.height / 2, gw, gh, 1, 0, -Math.PI / 2), [1, 1, 1, 1], { texture: a.ground });
    if (d.road) {
      const r = d.road;
      g.draw(g.quad, place(I, (r.x0 + r.x1) / 2, -0.015, (r.z0 + r.z1) / 2, r.x1 - r.x0, r.z1 - r.z0, 1, 0, -Math.PI / 2), rgb(theme.yardTarmac));
    }

    // Buildings, then every prop in the yard (fence, docks, buffers, scenery) in a few merged draws.
    for (const b of a.blocks) g.draw(b.mesh, I, b.colour, { texture: b.textured ? this.cladding : null, emissive: b.emissive });
    if (props && !a.props) a.props = this.bakeProps(session, a);
    if (a.props) this.yardModels.drawBatch(a.props, I);

    for (const o of session.obstacles) this.drawObstacle(o, !!a.props);
    for (const bay of yard.bays) if (bay.buffers) this.drawDock(bay, a, night);
    this.drawRig(session.artic, driverView, night);
    if (driverView && !this.models.ready) this.drawCabInterior(session.artic);
    if (!a.props) this.drawFence(yard);
    this.models.flushGlass();
  }

  private drawObstacle(o: Obstacle, baked: boolean): void {
    const g = this.g;
    const b = o.box;
    const I = frame(b.cx, 0, b.cy, b.angle);
    const L = b.halfLength * 2;
    const W = b.halfWidth * 2;
    switch (o.kind) {
      case 'wall':
        if (o.building) {
          // Merged into the yard's blocks.
        } else {
          g.draw(g.box, place(I, 0, 1.1, 0, L, 2.2, W), [0.62, 0.62, 0.6, 1]);
        }
        break;
      case 'kerb':
        g.draw(g.box, place(I, 0, 0.08, 0, L, 0.16, W), rgb(theme.yardKerb));
        if (Math.min(L, W) > 1.5) g.draw(g.box, place(I, 0, 0.17, 0, L - 0.4, 0.02, W - 0.4), rgb(theme.yardGrass));
        break;
      case 'cone':
        if (o.hit) {
          g.draw(g.cone, place(I, 0, 0.2, 0.25, 0.4, 0.7, 0.4, 0.6, Math.PI / 2), CONE);
        } else {
          g.draw(g.box, place(I, 0, 0.02, 0, 0.44, 0.04, 0.44), BLACK);
          g.draw(g.cone, place(I, 0, 0.4, 0, 0.4, 0.76, 0.4), CONE);
          g.draw(g.cylinder, place(I, 0, 0.45, 0, 0.19, 0.1, 0.19), WHITE);
        }
        break;
      case 'bollard':
        g.draw(g.cylinder, place(I, 0, 0.55, 0, 0.3, 1.1, 0.3), YELLOW);
        g.draw(g.cylinder, place(I, 0, 0.85, 0, 0.31, 0.12, 0.31), BLACK);
        break;
      case 'buffer':
        if (!baked) g.draw(g.box, place(I, 0, 1.15, 0, L, 0.45, W), BLACK);
        break;
      case 'trailer': {
        // Parked trailer: the obstacle box runs rear → front along its heading.
        const kingpin = frame(
          b.cx + Math.cos(b.angle) * (b.halfLength - TRAILER.kingpinSetback),
          0,
          b.cy + Math.sin(b.angle) * (b.halfLength - TRAILER.kingpinSetback),
          b.angle,
        );
        this.drawTrailer(kingpin, rgb(o.colour ?? '#6b6f76'), true, false, false, false, undefined, null);
        break;
      }
      default:
        break;
    }
  }

  private drawDock(bay: Bay, a: YardAssets, night: boolean): void {
    const g = this.g;
    const F = frame(bay.x, 0, bay.y, bay.heading * DEG);
    const dw = bay.width - 0.9;
    const sign = a.signs.get(bay.label);
    if (a.props) {
      // The shelter, leveller and signal are in the merged props; the door and number board are textured.
      const k = bay.width / DOCK_MODEL_BAY;
      g.draw(g.quad, place(F, 0.03, 2.8, 0, 3.0 * k, 3.0, 1, -Math.PI / 2), [1, 1, 1, 1], { texture: this.door });
      g.draw(g.quad, place(F, 0.03, 4.95, 0, 1.3, 0.85, 1, -Math.PI / 2), [1, 1, 1, 1], { texture: sign, emissive: night ? 0.6 : 0 });
      return;
    }
    // Seal, door and leveller at the building face (bay frame: +x out of the bay).
    g.draw(g.box, place(F, 0.02, 2.85, 0, 0.06, 3.5, dw + 0.5), BLACK);
    g.draw(g.quad, place(F, 0.06, 2.85, 0, dw, 3.0, 1, -Math.PI / 2), [1, 1, 1, 1], { texture: this.door });
    g.draw(g.box, place(F, 0.08, 1.2, 0, 0.12, 0.1, dw), [0.3, 0.3, 0.3, 1]);
    // Traffic light beside the door: green on the target bay.
    const lamp: RGBA = bay.target ? [0.2, 1, 0.45, 1] : [1, 0.25, 0.15, 1];
    g.draw(g.box, place(F, 0.1, 2.3, dw / 2 + 0.45, 0.12, 0.5, 0.22), BLACK);
    g.draw(g.box, place(F, 0.17, 2.3, dw / 2 + 0.45, 0.02, 0.16, 0.14), lamp, { emissive: 1.4 });
    // Number board above the door.
    g.draw(g.quad, place(F, 0.07, 4.95, 0, 1.3, 0.85, 1, -Math.PI / 2), [1, 1, 1, 1], { texture: sign, emissive: night ? 0.6 : 0 });
    // Dock lamp on an arm above.
    g.draw(g.box, place(F, 0.35, 5.6, 0, 0.7, 0.08, 0.08), CHASSIS);
    g.draw(g.box, place(F, 0.7, 5.5, 0, 0.3, 0.14, 0.4), [0.9, 0.85, 0.6, 1], { emissive: night ? 1.2 : 0.1 });
  }

  /** Restyle for the yard props: car paint, and lamps lit at night. */
  private propStyle(paint: RGBA | undefined, night: boolean): Restyle {
    return (m) => {
      if (m === 'car_paint' && paint) return { colour: paint };
      if (m === 'lamp_led' || m === 'wall_light') return { colour: [1, 0.96, 0.85, 1], emissive: night ? 1.6 : 0.15 };
      if (m === 'light_head') return night ? { colour: [0.4, 0.4, 0.38, 1] } : undefined;
      return undefined;
    };
  }

  /** Merge every prop model placed in this yard: scenery, fence, docks, buffers and doors. */
  private bakeProps(session: Session, a: YardAssets): Batch {
    const yard = session.yard;
    const night = !!yard.conditions.night;
    const items: { prop: string; M: Mat4; restyle?: Restyle }[] = [];
    for (const p of a.dressing.props) {
      const s = p.scale ?? 1;
      items.push({ prop: p.prop, M: place(frame(p.x, 0, p.z, p.heading), 0, 0, 0, s, s, s), restyle: this.propStyle(p.colour, night) });
    }
    // Palisade panels and posts along each fence run (the gate is a gap between runs).
    const PANEL = 2.75;
    for (const sgm of a.dressing.fence) {
      const len = Math.hypot(sgm.bx - sgm.ax, sgm.bz - sgm.az);
      if (len < 0.5) continue;
      const n = Math.max(1, Math.round(len / PANEL));
      const k = len / (n * PANEL);
      const h = Math.atan2(sgm.bz - sgm.az, sgm.bx - sgm.ax);
      const dx = (sgm.bx - sgm.ax) / n;
      const dz = (sgm.bz - sgm.az) / n;
      for (let i = 0; i <= n; i++) {
        const F = frame(sgm.ax + dx * i, 0, sgm.az + dz * i, h);
        if (i < n) items.push({ prop: 'palisade', M: place(F, 0, 0, 0, k, 1, 1) });
        items.push({ prop: 'palisade_post', M: F });
      }
    }
    // Docks, stretched to each bay; the signal shows green on the bay you're after.
    for (const bay of yard.bays) {
      if (!bay.buffers) continue;
      const F = frame(bay.x, 0, bay.y, bay.heading * DEG);
      items.push({
        prop: 'dock',
        M: place(F, 0, 0, 0, 1, 1, bay.width / DOCK_MODEL_BAY),
        restyle: (m) => {
          if (m === 'signal_red') return bay.target ? { colour: [0.35, 0.08, 0.06, 1] } : { colour: [1, 0.2, 0.12, 1], emissive: 1.4 };
          if (m === 'signal_green') return bay.target ? { colour: [0.2, 1, 0.45, 1], emissive: 1.4 } : { colour: [0.06, 0.25, 0.12, 1] };
          if (m === 'lamp_led') return { colour: [1, 0.96, 0.85, 1], emissive: night ? 1.6 : 0.15 };
          return undefined;
        },
      });
    }
    for (const o of session.obstacles) {
      if (o.kind === 'buffer') items.push({ prop: 'buffer', M: frame(o.box.cx, 0, o.box.cy, o.box.angle) });
    }
    for (const d of a.doors) items.push({ prop: 'door', M: frame(d.x, 0, d.z, d.heading), restyle: this.propStyle(undefined, night) });
    return bake(this.yardModels, items, this.g);
  }

  private drawFence(yard: YardLayout): void {
    const g = this.g;
    const I = frame(0, 0, 0, 0);
    const m = 0.9;
    const x0 = -m;
    const x1 = yard.width + m;
    const z0 = -m;
    const z1 = yard.height + m;
    const post: RGBA = [0.15, 0.26, 0.18, 1];
    const sides: [number, number, number, number][] = [
      [x0, z0, x1, z0],
      [x1, z0, x1, z1],
      [x1, z1, x0, z1],
      [x0, z1, x0, z0],
    ];
    for (const [ax, az, bx, bz] of sides) {
      const len = Math.hypot(bx - ax, bz - az);
      const n = Math.ceil(len / 3);
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        g.draw(g.box, place(I, ax + (bx - ax) * t, FENCE_HEIGHT / 2, az + (bz - az) * t, 0.08, FENCE_HEIGHT, 0.08), post);
      }
      const cx = (ax + bx) / 2;
      const cz = (az + bz) / 2;
      const ang = Math.atan2(bz - az, bx - ax);
      g.draw(g.box, place(I, cx, FENCE_HEIGHT - 0.1, cz, len, 0.06, 0.06, ang), post);
    }
    g.beginTransparent();
    for (const [ax, az, bx, bz] of sides) {
      const len = Math.hypot(bx - ax, bz - az);
      const ang = Math.atan2(bz - az, bx - ax);
      g.draw(g.box, place(I, (ax + bx) / 2, FENCE_HEIGHT / 2, (az + bz) / 2, len, FENCE_HEIGHT, 0.02, ang), [0.16, 0.3, 0.2, 0.35]);
    }
  }

  // ---- The rig -------------------------------------------------------------------

  private drawRig(artic: Artic, driverView: boolean, night: boolean): void {
    const g = this.g;
    const T = frame(artic.x, 0, artic.y, artic.heading);
    const cabColour = rgb(theme.cabColour);
    const spec = artic.spec;
    const TRACTOR = spec.tractor;
    const { cabFront: CAB_FRONT, cabRear: CAB_REAR, mirrorX: MIRROR_X, mirrorZ: MIRROR_Z } = layout(spec);
    const hw = TRACTOR.width / 2;
    const kp = artic.kingpin;
    const K = frame(kp.x, 0, kp.y, artic.trailerHeading);
    const reversing = artic.gear === 'R';

    if (this.models.ready) {
      this.models.drawTractor(T, { steer: artic.steer, spin: this.spinTractor, night, braking: artic.braking, reversing, driverView, cab: cabColour, dash: this.clusterTex });
      if (artic.rigid) {
        this.drawTrailerLogo(K, spec);
        return;
      }
      this.drawTrailer(K, rgb(theme.trailerCurtain), !artic.coupled, artic.coupled && reversing, night, spec.body !== 'lowloader', {
        braking: artic.coupled && artic.braking,
        spin: this.spinTrailer,
      }, spec);
      return;
    }

    // Chassis, fuel tanks, fifth wheel.
    const chassisRear = -TRACTOR.rearOverhang;
    g.draw(g.box, place(T, (chassisRear + CAB_FRONT) / 2, 0.85, 0, CAB_FRONT - chassisRear, 0.45, 1.0), CHASSIS);
    for (const s of [-1, 1]) g.draw(g.cylinder, place(T, TRACTOR.wheelbase * 0.55, 0.7, s * 0.9, 0.55, 1.2, 0.55, Math.PI / 2, Math.PI / 2), STEEL);
    if (!artic.rigid) g.draw(g.cylinder, place(T, TRACTOR.fifthWheelAhead, 1.12, 0, 1.4, 0.1, 1.4), BLACK);

    if (!driverView) {
      // Cab body (from inside, the interior is drawn instead).
      const cabLen = CAB_FRONT - CAB_REAR;
      g.draw(g.box, place(T, CAB_REAR + cabLen / 2, 2.45, 0, cabLen, 2.6, TRACTOR.width), cabColour);
      g.draw(g.box, place(T, CAB_REAR + cabLen / 2 - 0.1, 3.95, 0, cabLen - 0.4, 0.4, TRACTOR.width - 0.2), rgb(theme.cabRoof));
      g.draw(g.box, place(T, CAB_FRONT + 0.005, 2.8, 0, 0.02, 1.1, TRACTOR.width - 0.3), GLASS, { emissive: 0.1 });
      for (const s of [-1, 1]) g.draw(g.box, place(T, CAB_FRONT - 0.65, 2.75, s * (hw + 0.005), 1.0, 0.95, 0.02), GLASS, { emissive: 0.1 });
    }
    // Bumper, headlights.
    g.draw(g.box, place(T, CAB_FRONT - 0.05, 0.85, 0, 0.15, 0.5, TRACTOR.width), BLACK);
    for (const s of [-1, 1]) {
      g.draw(g.box, place(T, CAB_FRONT + 0.03, 1.0, s * 0.95, 0.04, 0.2, 0.36), [1, 0.97, 0.85, 1], { emissive: night ? 2 : 0.4 });
    }
    // Mirror arms and heads.
    for (const s of [-1, 1]) {
      g.draw(g.box, place(T, MIRROR_X + 0.1, 2.9, s * (hw + 0.16), 0.05, 0.05, 0.34), BLACK);
      g.draw(g.box, place(T, MIRROR_X, 2.35, s * MIRROR_Z, 0.1, 0.6, 0.28), BLACK);
    }
    // Wheels: steered fronts, twin rears.
    const r = TRACTOR.wheelDiameter / 2;
    const tw = TRACTOR.track / 2;
    for (const s of [-1, 1]) {
      g.draw(g.cylinder, place(T, TRACTOR.wheelbase, r, s * tw, r * 2, TRACTOR.wheelWidth, r * 2, artic.steer, Math.PI / 2), TYRE);
      g.draw(g.cylinder, place(T, 0, r, s * tw, r * 2, 0.6, r * 2, 0, Math.PI / 2), TYRE);
      g.draw(g.cylinder, place(T, TRACTOR.wheelbase, r, s * (tw + TRACTOR.wheelWidth / 2 + 0.005), r, 0.01, r, artic.steer, Math.PI / 2), STEEL);
      g.draw(g.cylinder, place(T, 0, r, s * (tw + 0.305), r, 0.01, r, 0, Math.PI / 2), STEEL);
    }

    // The trailer sits on the fifth wheel, or stands on its legs waiting to be picked up.
    // A rigid's box body is drawn the same way, without legs or wheels of its own.
    this.drawTrailer(K, rgb(spec.body === 'curtain' ? theme.trailerCurtain : '#e8eaec'), !artic.coupled, artic.coupled && reversing, night, true, undefined, spec);
    if (!artic.coupled) {
      // Kingpin: the pin hanging under the trailer's front.
      g.draw(g.cylinder, place(K, 0, DECK - 0.25, 0, 0.12, 0.3, 0.12), STEEL);
    }
  }

  /**
   * The player's trailer (`spec`), or a parked curtainsider (`spec` null), in
   * its kingpin frame. `parked`: landing legs down. `reversing`: reversing
   * lamps lit.
   */
  private drawTrailer(
    K: Mat4,
    curtain: RGBA,
    parked: boolean,
    reversing: boolean,
    night: boolean,
    logo = false,
    moving: { braking: boolean; spin: number } = { braking: false, spin: 0 },
    spec: VehicleSpec | null = null,
  ): void {
    const g = this.g;
    const TRAILER_ = spec?.trailer ?? TRAILER;
    const { tRear: T_REAR, tFront: T_FRONT, floor, top } = spec ? layout(spec) : { tRear: -(TRAILER.length - TRAILER.kingpinSetback), tFront: TRAILER.kingpinSetback, floor: DECK, top: 4.0 };
    const len = TRAILER_.length;
    const mid = (T_REAR + T_FRONT) / 2;
    const hw = TRAILER_.width / 2;
    const bodyH = top - floor;
    const rigid = spec?.kind === 'rigid';
    if (this.models.ready) {
      this.models.drawTrailer(K, { spin: moving.spin, legsUp: !parked, curtain, roof: rgb(theme.trailerRoof), night, braking: moving.braking, reversing }, !spec);
      if (logo) this.drawTrailerLogo(K, spec);
      return;
    }
    const DECK_ = floor;
    const BODY_TOP = top;
    g.draw(g.box, place(K, mid, DECK_ + bodyH / 2, 0, len, bodyH, TRAILER_.width), curtain);
    g.draw(g.box, place(K, mid, BODY_TOP + 0.03, 0, len, 0.06, TRAILER_.width), rgb(theme.trailerRoof));
    g.draw(g.box, place(K, mid, DECK_ - 0.1, 0, len, 0.2, TRAILER_.width), [0.35, 0.36, 0.38, 1]);
    // Curtain straps: a few vertical lines each side.
    for (let x = T_REAR + 0.9; x < T_FRONT - 0.5; x += 1.1) {
      for (const s of [-1, 1]) g.draw(g.box, place(K, x, DECK_ + bodyH / 2, s * (hw + 0.004), 0.05, bodyH - 0.1, 0.01), [0.3, 0.3, 0.3, 1]);
    }
    // Amber side marker lamps along the bottom rail (they're what you see of it at night).
    for (let x = T_REAR + 1; x < T_FRONT - 1; x += 2.6) {
      for (const s of [-1, 1]) g.draw(g.box, place(K, x, DECK_ - 0.12, s * (hw + 0.01), 0.1, 0.06, 0.02), [1, 0.6, 0.1, 1], { emissive: night ? 3 : 0.4 });
    }
    // Rear doors and lamps.
    g.draw(g.box, place(K, T_REAR - 0.02, DECK_ + bodyH / 2, 0, 0.04, bodyH, TRAILER_.width), [0.8, 0.82, 0.84, 1]);
    g.draw(g.box, place(K, T_REAR - 0.03, DECK_ + bodyH / 2, 0, 0.04, bodyH, 0.04), [0.5, 0.52, 0.55, 1]);
    g.draw(g.box, place(K, T_REAR + 0.3, 0.55, 0, 0.1, 0.12, TRAILER_.width - 0.3), STEEL);
    for (const s of [-1, 1]) {
      g.draw(g.box, place(K, T_REAR - 0.05, 1.0, s * 1.0, 0.04, 0.16, 0.34), [1, 0.1, 0.08, 1], { emissive: night ? 1.2 : 0.3 });
      g.draw(g.box, place(K, T_REAR - 0.05, 1.0, s * 0.72, 0.04, 0.12, 0.14), [1, 1, 0.95, 1], { emissive: reversing ? 2.2 : 0 });
    }
    // Chassis rails and the tri-axle bogie.
    g.draw(g.box, place(K, mid, DECK_ - 0.35, 0, len - 1, 0.3, 1.0), CHASSIS);
    const r = TRAILER_.wheelDiameter / 2;
    const tw = TRAILER_.track / 2;
    for (let i = 0; i < TRAILER_.axleCount; i++) {
      const x = -TRAILER_.kingpinToBogie + (i - (TRAILER_.axleCount - 1) / 2) * TRAILER_.axleSpacing;
      for (const s of [-1, 1]) {
        g.draw(g.cylinder, place(K, x, r, s * tw, r * 2, TRAILER_.wheelWidth, r * 2, 0, Math.PI / 2), TYRE);
        g.draw(g.cylinder, place(K, x, r, s * (tw + TRAILER_.wheelWidth / 2 + 0.005), r, 0.01, r, 0, Math.PI / 2), STEEL);
      }
    }
    // Landing legs behind the kingpin (down to the ground when parked).
    for (const s of rigid ? [] : [-1, 1]) {
      const legH = parked ? DECK_ : 0.7;
      g.draw(g.box, place(K, -2.4, DECK_ - legH / 2, s * 1.0, 0.12, legH, 0.12), STEEL);
    }
    if (parked) g.draw(g.box, place(K, T_FRONT - 0.1, DECK_ + bodyH / 2, 0, 0.2, bodyH, TRAILER_.width), curtain);
    if (logo) this.drawTrailerLogo(K, spec);
  }

  /** The station logo on both sides of the trailer, or of a rigid's box. */
  private drawTrailerLogo(K: Mat4, spec: VehicleSpec | null = null): void {
    if (!this.logo) return;
    const g = this.g;
    const T = spec?.trailer ?? TRAILER;
    const { tRear, tFront, floor, top } = spec ? layout(spec) : { tRear: -(TRAILER.length - TRAILER.kingpinSetback), tFront: TRAILER.kingpinSetback, floor: DECK, top: 4.0 };
    const mid = (tRear + tFront) / 2;
    const hw = T.width / 2;
    const bodyH = top - floor;
    const w = Math.min(6, T.length * 0.55, bodyH * 0.8 * this.logoAspect);
    const h = w / this.logoAspect;
    for (const s of [-1, 1]) {
      g.draw(g.quad, place(K, mid + (spec?.kind === 'rigid' ? 0 : 1), floor + bodyH * 0.55, s * (hw + 0.045), w, h, 1, s > 0 ? 0 : Math.PI), [1, 1, 1, 1], { texture: this.logo });
    }
  }

  /** Inside the cab: dashboard, pillars, roof header and door tops (driver's view only). */
  private drawCabInterior(artic: Artic): void {
    const g = this.g;
    const T = frame(artic.x, 0, artic.y, artic.heading);
    const TRACTOR = artic.spec.tractor;
    const { cabFront: CAB_FRONT, cabRear: CAB_REAR, eye: EYE } = layout(artic.spec);
    const hw = TRACTOR.width / 2 - 0.05;
    const glassX = CAB_FRONT - 0.12;
    // Dashboard, sloping away towards the screen.
    g.draw(g.box, place(T, glassX - 0.3, 2.02, 0, 0.6, 0.22, TRACTOR.width - 0.1), DASH);
    g.draw(g.box, place(T, glassX - 0.62, 1.9, EYE.z, 0.1, 0.3, 0.7), TRIM);
    // A-pillars, roof header and sun visor.
    for (const s of [-1, 1]) g.draw(g.box, place(T, glassX, 2.85, s * hw, 0.14, 1.5, 0.14), TRIM);
    g.draw(g.box, place(T, glassX - 0.15, 3.55, 0, 0.35, 0.18, TRACTOR.width - 0.1), TRIM);
    g.draw(g.box, place(T, glassX - 0.3, 3.38, EYE.z, 0.3, 0.03, 0.8), [0.18, 0.18, 0.2, 1]);
    // Door tops (the side window sills) and the B-pillar / back wall.
    for (const s of [-1, 1]) {
      g.draw(g.box, place(T, (CAB_REAR + glassX) / 2, 1.9, s * hw, glassX - CAB_REAR, 0.25, 0.08), TRIM);
      g.draw(g.box, place(T, CAB_REAR + 0.4, 2.8, s * hw, 0.12, 1.6, 0.12), TRIM);
    }
    g.draw(g.box, place(T, CAB_REAR + 0.1, 2.4, 0, 0.08, 2.2, TRACTOR.width - 0.1), [0.16, 0.16, 0.18, 1]);
    g.draw(g.box, place(T, CAB_REAR + 0.14, 2.9, 0, 0.02, 0.35, 0.9), GLASS);
    // Bonnet edge just visible below the screen.
    g.draw(g.box, place(T, CAB_FRONT - 0.02, 1.75, 0, 0.1, 0.12, TRACTOR.width), rgb(theme.cabColour));
  }
}

// ---- Buildings ------------------------------------------------------------------

/**
 * A clad building into the mesh builder: concrete plinth, ribbed steel walls
 * with a darker band at the top, and a coping round the flat roof. With
 * `yard`, the walls facing into it get downpipes, and personnel doors
 * (returned in `doors`, drawn from the prop models).
 */
function buildBlock(
  mb: MeshBuilder,
  cx: number,
  cz: number,
  L: number,
  W: number,
  h: number,
  angle: number,
  colour: RGBA,
  yard: YardLayout | null,
  doors: { x: number; z: number; heading: number }[],
): void {
  const I = frame(cx, 0, cz, angle);
  const band = Math.min(1.2, h * 0.14);
  const plinth = 1.2;
  const upper = rgb(theme.yardBuilding);
  const faces: { x: number; z: number; len: number; yaw: number; nx: number; nz: number }[] = [
    { x: L / 2, z: 0, len: W, yaw: -Math.PI / 2, nx: 1, nz: 0 },
    { x: -L / 2, z: 0, len: W, yaw: Math.PI / 2, nx: -1, nz: 0 },
    { x: 0, z: W / 2, len: L, yaw: 0, nx: 0, nz: 1 },
    { x: 0, z: -W / 2, len: L, yaw: Math.PI, nx: 0, nz: -1 },
  ];
  const wallH = h - band - plinth;
  for (const f of faces) {
    const ox = f.x + f.nx * 0.01;
    const oz = f.z + f.nz * 0.01;
    mb.quad(place(I, ox, plinth + wallH / 2, oz, f.len, wallH, 1, f.yaw), colour, [f.len / CLAD_TILE[0], wallH / CLAD_TILE[1]]);
    mb.quad(place(I, ox, h - band / 2, oz, f.len, band, 1, f.yaw), upper, [f.len / CLAD_TILE[0], band / CLAD_TILE[1]]);
  }
  mb.box(place(I, 0, plinth / 2, 0, L + 0.06, plinth, W + 0.06), PLINTH);
  mb.box(place(I, 0, h - 0.05, 0, L - 0.02, 0.1, W - 0.02), rgb(theme.yardBuildingRoof));
  mb.box(place(I, 0, h + 0.1, 0, L + 0.08, 0.2, W + 0.08), COPING);
  if (!yard) return;

  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const toWorld = (lx: number, lz: number) => ({ x: cx + c * lx - s * lz, z: cz + s * lx + c * lz });
  const nearDock = (p: { x: number; z: number }, gap: number) =>
    yard.bays.some((bay) => bay.buffers && Math.hypot(bay.x - p.x, bay.y - p.z) < bay.width / 2 + gap);
  const blocked = (p: { x: number; z: number }) =>
    yard.buildings.some((b) => {
      const bx = b.x + b.w / 2;
      const bz = b.y + b.h / 2;
      const ba = -((b.angle ?? 0) * DEG);
      const px = (p.x - bx) * Math.cos(ba) - (p.z - bz) * Math.sin(ba);
      const pz = (p.x - bx) * Math.sin(ba) + (p.z - bz) * Math.cos(ba);
      return Math.abs(px) < b.w / 2 && Math.abs(pz) < b.h / 2;
    });
  for (const f of faces) {
    if (f.len < 10) continue;
    // Only the walls that face into the yard get doors and pipes.
    const mid = toWorld(f.x + f.nx * 2, f.z + f.nz * 2);
    if (mid.x < 0 || mid.x > yard.width || mid.z < 0 || mid.z > yard.height) continue;
    const tx = -f.nz; // along the face
    const tz = f.nx;
    // Downpipes every 14 m or so, missing the dock doors.
    const pipes = Math.max(2, Math.round(f.len / 14) + 1);
    for (let i = 0; i < pipes; i++) {
      const t = -f.len / 2 + 0.4 + (i / (pipes - 1)) * (f.len - 0.8);
      const lp = { x: f.x + tx * t + f.nx * 0.07, z: f.z + tz * t + f.nz * 0.07 };
      if (nearDock(toWorld(lp.x, lp.z), 0.3) || blocked(toWorld(lp.x + f.nx * 0.4, lp.z + f.nz * 0.4))) continue;
      mb.box(place(I, lp.x, h / 2, lp.z, 0.1, h, 0.1), PIPE);
    }
    // A personnel door near each end of the wall, clear of the docks.
    for (const t of [-f.len / 2 + 4, f.len / 2 - 4]) {
      const lp = { x: f.x + tx * t, z: f.z + tz * t };
      const wp = toWorld(lp.x, lp.z);
      if (nearDock(wp, 2) || blocked(toWorld(lp.x + f.nx, lp.z + f.nz))) continue;
      doors.push({ x: wp.x, z: wp.z, heading: angle + Math.atan2(f.nz, f.nx) });
    }
  }
}

// ---- Lighting -------------------------------------------------------------------

function environment(yard: YardLayout, artic: Artic, session: Session, dressing: Dressing): Environment {
  const c = yard.conditions;
  const lights: Light[] = [];
  const T = frame(artic.x, 0, artic.y, artic.heading);
  const kp = artic.kingpin;
  const K = frame(kp.x, 0, kp.y, artic.trailerHeading);
  const fwd = transformDir(T, 1, -0.12, 0);
  const back = transformDir(K, -1, -0.15, 0);
  const { cabFront: CAB_FRONT, tRear: T_REAR } = layout(artic.spec);
  const norm = (v: [number, number, number]): [number, number, number] => {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  };

  if (c.night) {
    for (const s of [-1, 1]) {
      lights.push({ pos: transformPoint(T, CAB_FRONT + 0.1, 1.0, s * 0.95), dir: norm(fwd), cosCut: 0.86, range: 55, colour: [1.3, 1.25, 1.1] });
    }
    if (artic.coupled && artic.gear === 'R' && session.state === 'driving') {
      for (const s of [-1, 1]) {
        lights.push({ pos: transformPoint(K, T_REAR - 0.1, 1.0, s * 0.72), dir: norm(back), cosCut: 0.55, range: 26, colour: [0.95, 0.95, 0.9] });
      }
    }
    lights.push({ pos: transformPoint(K, T_REAR - 0.3, 1.0, 0), dir: [0, 0, 0], cosCut: -1, range: 5, colour: [0.5, 0.05, 0.03] });
    // Dock lamps: the nearest few (and the target bay's always).
    const docks = yard.bays
      .filter((b) => b.buffers)
      .map((b) => ({ b, d: Math.hypot(b.x - artic.x, b.y - artic.y) - (b.target ? 1000 : 0) }))
      .sort((p, q) => p.d - q.d)
      .slice(0, 6);
    for (const { b } of docks) {
      const F = frame(b.x, 0, b.y, b.heading * DEG);
      lights.push({
        pos: transformPoint(F, 0.5, 5.6, 0),
        dir: norm(transformDir(F, 0.5, -1, 0)),
        cosCut: 0.45,
        range: b.target ? 28 : 24,
        colour: b.target ? [1.6, 1.5, 1.15] : [1.2, 1.12, 0.85],
      });
    }
    // Lamp posts: pools of light on the tarmac, the nearest few.
    const lamps = dressing.lamps
      .map((l) => ({ l, d: Math.hypot(l.x - artic.x, l.z - artic.y) }))
      .sort((p, q) => p.d - q.d)
      .slice(0, MAX_LIGHTS - lights.length);
    for (const { l } of lamps) {
      lights.push({ pos: [l.x, l.y, l.z], dir: [0, -1, 0], cosCut: 0.25, range: 32, colour: [1.6, 1.45, 1.1] });
    }
    return {
      sky: [0.02, 0.03, 0.05],
      ambient: 0.14,
      sun: 0,
      sunDir: [0, 1, 0],
      fogColour: [0.02, 0.03, 0.05],
      fogNear: 60,
      fogFar: 220,
      lights,
    };
  }
  if (c.rain) {
    const vis = c.visibility ?? 40;
    const fog: [number, number, number] = [0.52, 0.55, 0.58];
    return { sky: fog, ambient: 0.62, sun: 0.25, sunDir: norm([0.3, 1, 0.2]), fogColour: fog, fogNear: vis * 0.35, fogFar: vis * 1.6, lights };
  }
  return {
    sky: [0.62, 0.74, 0.87],
    ambient: 0.55,
    sun: 0.55,
    sunDir: norm([0.45, 0.8, 0.35]),
    fogColour: [0.7, 0.78, 0.86],
    fogNear: 150,
    fogFar: 700,
    lights,
  };
}

// ---- Textures -------------------------------------------------------------------

/** The yard floor, drawn by the 2D renderer. */
function groundTexture(yard: YardLayout, dressing: Dressing): HTMLCanvasElement {
  const gw = yard.width + GROUND_MARGIN * 2;
  const gh = yard.height + GROUND_MARGIN * 2;
  const k = Math.min(24, 4096 / Math.max(gw, gh));
  const c = document.createElement('canvas');
  c.width = Math.round(gw * k);
  c.height = Math.round(gh * k);
  const ctx = c.getContext('2d')!;
  ctx.scale(k, k);
  ctx.translate(GROUND_MARGIN, GROUND_MARGIN);
  drawYard(ctx, yard);
  drawSurroundings(ctx, dressing);
  Atmosphere.wetTarmac(ctx, yard);
  return c;
}

function signTexture(label: string, target: boolean): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 84;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = target ? '#1f8f4e' : '#f2f2f2';
  ctx.fillRect(0, 0, 128, 84);
  ctx.strokeStyle = '#111';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 122, 78);
  ctx.fillStyle = target ? '#fff' : '#111';
  ctx.font = `900 58px ${theme.uiFontDisplay}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 64, 46);
  return c;
}

/** Sectional dock door: horizontal panels. */
function doorTexture(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = theme.yardDockDoor;
  ctx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 21) {
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(0, y, 128, 3);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(0, y + 3, 128, 2);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(56, 112, 16, 6);
  return c;
}

/** The road out of the gate and the staff car park, on the grass round the yard. */
function drawSurroundings(ctx: CanvasRenderingContext2D, d: Dressing): void {
  ctx.fillStyle = theme.yardTarmac;
  if (d.road) {
    const r = d.road;
    // Start the road on the yard's side of the fence so the two meet under the gate.
    const pad = FENCE_MARGIN + 0.2;
    ctx.fillRect(r.x0, r.z0 - (r.z0 < 0 ? 0 : pad), r.x1 - r.x0, r.z1 - r.z0 + pad);
    ctx.fillRect(r.x0 - (r.x0 < 0 ? 0 : pad), r.z0, r.x1 - r.x0 + pad, r.z1 - r.z0);
    // Centre line.
    ctx.strokeStyle = 'rgba(242,242,242,0.8)';
    ctx.lineWidth = 0.12;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    if (r.x1 - r.x0 < r.z1 - r.z0) {
      ctx.moveTo((r.x0 + r.x1) / 2, r.z0 + 2);
      ctx.lineTo((r.x0 + r.x1) / 2, r.z1);
    } else {
      ctx.moveTo(r.x0 + 2, (r.z0 + r.z1) / 2);
      ctx.lineTo(r.x1, (r.z0 + r.z1) / 2);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (d.carPark) {
    const r = d.carPark.rect;
    ctx.fillStyle = theme.yardTarmac;
    ctx.fillRect(r.x0, r.z0, r.x1 - r.x0, r.z1 - r.z0);
    ctx.strokeStyle = '#e8e8e2';
    ctx.lineWidth = 0.1;
    ctx.beginPath();
    for (const s of d.carPark.spaces) {
      ctx.moveTo(s.ax, s.az);
      ctx.lineTo(s.bx, s.bz);
    }
    ctx.stroke();
  }
}

/** Ribbed steel cladding, one 2 m × 4 m tile (greys: the draw colour tints it). */
function claddingTexture(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e9ebed';
  ctx.fillRect(0, 0, 128, 256);
  const ribs = 6;
  const pitch = 128 / ribs;
  for (let i = 0; i < ribs; i++) {
    const x = i * pitch;
    // Trapezoidal rib: a lit crown with a shaded flank either side.
    ctx.fillStyle = '#c9ccd0';
    ctx.fillRect(x + pitch * 0.18, 0, pitch * 0.1, 256);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x + pitch * 0.28, 0, pitch * 0.22, 256);
    ctx.fillStyle = '#b4b8bd';
    ctx.fillRect(x + pitch * 0.5, 0, pitch * 0.1, 256);
  }
  // Sheet end lap at the top of the tile, and a little weathering.
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  ctx.fillRect(0, 0, 128, 2);
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(60,55,45,0.08)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 256);
  return c;
}

const SKY_RADIUS = 520;
const SKY_TOP = 180;
const SKY_BOTTOM = -12;
const SKY_REPEAT = 3;

/** An open cylinder round the yard, textured with the sky (its top meets the clear colour). */
function skyDome(g: GL): Mesh {
  const n = 48;
  const pos: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * Math.PI * 2;
    const x = Math.cos(t) * SKY_RADIUS;
    const z = Math.sin(t) * SKY_RADIUS;
    pos.push(x, SKY_TOP, z, x, SKY_BOTTOM, z);
    normal.push(-Math.cos(t), 0, -Math.sin(t), -Math.cos(t), 0, -Math.sin(t));
    uv.push((i / n) * SKY_REPEAT, 0, (i / n) * SKY_REPEAT, 1);
    if (i < n) {
      const k = i * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  return g.meshFromArrays(new Float32Array(pos), new Float32Array(normal), new Float32Array(uv), new Uint16Array(idx));
}

/** Sky band: blue fading to haze at the horizon, soft clouds, and low hills. */
function skyTexture(): HTMLCanvasElement {
  const W = 1024;
  const H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  const horizon = Math.round(((SKY_TOP - 0) / (SKY_TOP - SKY_BOTTOM)) * H);
  // Top row matches the clear colour (0.62, 0.74, 0.87) so the band's edge doesn't show.
  const grad = ctx.createLinearGradient(0, 0, 0, horizon);
  grad.addColorStop(0, 'rgb(158,189,222)');
  grad.addColorStop(0.7, 'rgb(182,204,226)');
  grad.addColorStop(1, 'rgb(205,216,226)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // Clouds: clusters of soft blobs, flatter and smaller towards the horizon. Drawn
  // three times across so they wrap round the seam.
  for (let i = 0; i < 26; i++) {
    const cx = rnd() * W;
    const cy = 40 + rnd() * (horizon - 90);
    const scale = 0.4 + (cy / horizon) * 0.5;
    const blobs = 4 + Math.floor(rnd() * 5);
    for (let j = 0; j < blobs; j++) {
      const bx = cx + (rnd() - 0.5) * 90 * scale;
      const by = cy + (rnd() - 0.5) * 14 * scale;
      const r = (18 + rnd() * 26) * scale;
      for (const off of [-W, 0, W]) {
        const g2 = ctx.createRadialGradient(bx + off, by, 0, bx + off, by, r);
        g2.addColorStop(0, 'rgba(255,255,255,0.75)');
        g2.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g2;
        ctx.beginPath();
        ctx.ellipse(bx + off, by, r, r * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  // Two rows of hills, the far one paler. Heights are sums of sines with whole
  // numbers of waves, so they meet up across the seam.
  const ridge = (amp: number, base: number, colour: string, phase: number) => {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += 4) {
      const t = (x / W) * Math.PI * 2;
      const y = base - amp * (0.55 + 0.25 * Math.sin(t * 2 + phase) + 0.15 * Math.sin(t * 5 + phase * 2) + 0.08 * Math.sin(t * 11 + phase * 3));
      ctx.lineTo(x, y);
    }
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();
  };
  ridge(22, horizon, 'rgb(160,178,182)', 0.7);
  ridge(12, horizon + 1, 'rgb(128,150,140)', 2.1);
  return c;
}
