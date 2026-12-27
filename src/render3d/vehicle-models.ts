/**
 * The vehicle models made in Blender (art/build_*.py), drawn in the
 * first-person view. Parts are found by name: wheels steer and roll, the
 * trailer's landing legs wind up once it's coupled, and lamps light up from
 * their material names. Only the models a level needs are fetched (once
 * each). Until they have loaded (or if they can't be), `ready` is false and
 * the caller draws its simple shapes instead.
 */
import type { VehicleSpec } from '../config/vehicle.ts';
import fridgeUrl from '../assets/models/fridge.glb?url';
import lowloaderUrl from '../assets/models/lowloader.glb?url';
import rigidUrl from '../assets/models/rigid.glb?url';
import tractorUrl from '../assets/models/tractor.glb?url';
import trailerUrl from '../assets/models/trailer.glb?url';
import type { GL, Mesh, RGBA } from './gl.ts';
import { parseGlb } from './gltf.ts';
import { identity, multiply, type Mat4 } from './mat4.ts';

interface Part {
  name: string;
  matrix: Mat4;
  origin: [number, number, number];
  /** Landing legs: how far they wind up when coupled (metres). */
  travel: number;
  prims: { mesh: Mesh; material: string; colour: RGBA }[];
}

interface Lamps {
  night: boolean;
  braking: boolean;
  reversing: boolean;
}

export interface TractorLook extends Lamps {
  /** Road-wheel angle, radians (as Artic.steer). */
  steer: number;
  /** Wheel roll angle, radians. */
  spin: number;
  /** From the driver's seat: the glass isn't drawn. */
  driverView: boolean;
  cab: RGBA;
  /** The instrument cluster's picture, for the dash_screen face. */
  dash: WebGLTexture | null;
}

export interface TrailerLook extends Lamps {
  spin: number;
  legsUp: boolean;
  curtain: RGBA;
  roof: RGBA;
}

const URLS = { tractor: tractorUrl, rigid: rigidUrl, trailer: trailerUrl, fridge: fridgeUrl, lowloader: lowloaderUrl };
type ModelName = keyof typeof URLS;

/** Which models draw a vehicle: the cab unit, and its trailer (none on a rigid). */
/**
 * A model's bytes. Normal builds fetch the .glb file; a preview build for a
 * host that won't serve .glb files has them inlined as data: URLs, which are
 * decoded here rather than fetched.
 */
export async function fetchModel(url: string): Promise<ArrayBuffer> {
  if (url.startsWith('data:')) {
    const bin = atob(url.slice(url.indexOf(',') + 1));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  }
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.arrayBuffer();
}

function modelsFor(spec: VehicleSpec): { cab: ModelName; trailer: ModelName | null } {
  if (spec.kind === 'rigid') return { cab: 'rigid', trailer: null };
  return { cab: 'tractor', trailer: spec.body === 'fridge' ? 'fridge' : spec.body === 'lowloader' ? 'lowloader' : 'trailer' };
}

export class VehicleModels {
  private loaded = new Map<ModelName, Part[] | 'loading' | 'failed'>();
  private tractor: Part[] | null = null;
  private trailer: Part[] | null = null;
  /** Parked trailers in the yard are always curtainsiders. */
  private parked: Part[] | null = null;
  private wanted: { cab: ModelName; trailer: ModelName | null } = { cab: 'tractor', trailer: 'trailer' };
  /** Glass waits for the transparent pass at the end of each view. */
  private glass: { mesh: Mesh; model: Mat4; colour: RGBA }[] = [];

  constructor(private g: GL) {}

  /** Choose the vehicle to draw; fetches its models the first time they're needed. */
  use(spec: VehicleSpec): void {
    const w = modelsFor(spec);
    if (w.cab === this.wanted.cab && w.trailer === this.wanted.trailer && this.loaded.has(w.cab)) return;
    this.wanted = w;
    for (const n of [w.cab, w.trailer, 'trailer' as const]) if (n && !this.loaded.has(n)) void this.load(n);
    this.pick();
  }

  get ready(): boolean {
    return !!(this.tractor && (this.trailer || !this.wanted.trailer) && this.parked);
  }

  private pick(): void {
    const get = (n: ModelName | null) => {
      const m = n ? this.loaded.get(n) : undefined;
      return Array.isArray(m) ? m : null;
    };
    this.tractor = get(this.wanted.cab);
    this.trailer = get(this.wanted.trailer);
    this.parked = get('trailer');
  }

  private async load(name: ModelName): Promise<void> {
    this.loaded.set(name, 'loading');
    try {
      this.loaded.set(name, this.upload(await fetchModel(URLS[name])));
    } catch (e) {
      this.loaded.set(name, 'failed');
      console.warn(`Vehicle model "${name}" unavailable – using simple shapes`, e);
    }
    this.pick();
  }

  /**
   * GPU meshes for a model. Parts that move (wheels, landing legs) stay
   * separate; everything else is merged, one mesh per material, so a vehicle
   * draws in a few dozen calls rather than a hundred.
   */
  private upload(buf: ArrayBuffer): Part[] {
    const nodes = parseGlb(buf);
    const travelOf = (n: (typeof nodes)[number]) => (typeof n.extras.travel === 'number' ? n.extras.travel : 0);
    const moves = (n: (typeof nodes)[number]) => n.name.startsWith('wheel_') || travelOf(n) !== 0;
    const parts: Part[] = nodes.filter(moves).map((n) => ({
      name: n.name,
      matrix: n.matrix,
      origin: n.origin,
      travel: travelOf(n),
      prims: n.prims.map((p) => ({ mesh: this.g.meshFromArrays(p.pos, p.normal, p.uv, p.index), material: p.material, colour: p.colour })),
    }));
    type Acc = { colour: RGBA; pos: number[]; normal: number[]; uv: number[]; index: number[] };
    const byMaterial = new Map<string, Acc>();
    for (const n of nodes) {
      if (moves(n)) continue;
      const M = n.matrix;
      for (const p of n.prims) {
        let acc = byMaterial.get(p.material);
        if (!acc) byMaterial.set(p.material, (acc = { colour: p.colour, pos: [], normal: [], uv: [], index: [] }));
        const base = acc.pos.length / 3;
        const count = p.pos.length / 3;
        for (let i = 0; i < count; i++) {
          const x = p.pos[i * 3];
          const y = p.pos[i * 3 + 1];
          const z = p.pos[i * 3 + 2];
          acc.pos.push(M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13], M[2] * x + M[6] * y + M[10] * z + M[14]);
          const a = p.normal[i * 3];
          const b = p.normal[i * 3 + 1];
          const c = p.normal[i * 3 + 2];
          const nx = M[0] * a + M[4] * b + M[8] * c;
          const ny = M[1] * a + M[5] * b + M[9] * c;
          const nz = M[2] * a + M[6] * b + M[10] * c;
          const l = Math.hypot(nx, ny, nz) || 1;
          acc.normal.push(nx / l, ny / l, nz / l);
          acc.uv.push(p.uv[i * 2] ?? 0, p.uv[i * 2 + 1] ?? 0);
        }
        if (p.index) for (let i = 0; i < p.index.length; i++) acc.index.push(base + p.index[i]);
        else for (let i = 0; i < count; i++) acc.index.push(base + i);
      }
    }
    const prims: Part['prims'] = [];
    for (const [material, acc] of byMaterial) {
      const verts = acc.pos.length / 3;
      const index = verts > 65535 ? new Uint32Array(acc.index) : new Uint16Array(acc.index);
      prims.push({ mesh: this.g.meshFromArrays(new Float32Array(acc.pos), new Float32Array(acc.normal), new Float32Array(acc.uv), index), material, colour: acc.colour });
    }
    parts.push({ name: 'body', matrix: identity(), origin: [0, 0, 0], travel: 0, prims });
    return parts;
  }

  /** Tractor in its frame T (origin at the rear axle). */
  drawTractor(T: Mat4, look: TractorLook): void {
    if (!this.tractor) return;
    for (const part of this.tractor) {
      let local = part.matrix;
      if (part.name.startsWith('wheel_front_')) local = multiply(turn(part.origin, look.steer, look.spin), part.matrix);
      else if (part.name.startsWith('wheel_')) local = multiply(turn(part.origin, 0, look.spin), part.matrix);
      this.drawPart(part, multiply(T, local), (m, c) => {
        if (m === 'cab_paint') return { colour: look.cab };
        if (m === 'dash_screen' && look.dash) return { colour: [1, 1, 1, 1], emissive: 0.9, texture: look.dash };
        if (m === 'glass') return look.driverView ? null : 'glass';
        return lamp(m, c, look);
      });
    }
  }

  /** The player's trailer (or a parked curtainsider: `parked`) in its kingpin frame K. */
  drawTrailer(K: Mat4, look: TrailerLook, parked = false): void {
    const parts = parked ? this.parked : this.trailer;
    if (!parts) return;
    for (const part of parts) {
      let local = part.matrix;
      if (part.name.startsWith('wheel_')) local = multiply(turn(part.origin, 0, look.spin), part.matrix);
      else if (part.travel && look.legsUp) local = multiply(lift(part.travel), part.matrix);
      this.drawPart(part, multiply(K, local), (m, c) => {
        if (m === 'curtain') return { colour: look.curtain };
        if (m === 'trailer_roof') return { colour: look.roof };
        if (m === 'glass') return 'glass';
        return lamp(m, c, look);
      });
    }
  }

  /** Draw the glass queued during this view (call once the opaque parts are down). */
  flushGlass(): void {
    if (!this.glass.length) return;
    this.g.beginTransparent();
    for (const q of this.glass) this.g.draw(q.mesh, q.model, q.colour, { emissive: 0.15 });
    this.glass.length = 0;
  }

  private drawPart(
    part: Part,
    model: Mat4,
    style: (material: string, colour: RGBA) => Style | 'glass' | null,
  ): void {
    for (const p of part.prims) {
      const s = style(p.material, p.colour);
      if (!s) continue;
      if (s === 'glass') {
        this.glass.push({ mesh: p.mesh, model, colour: [p.colour[0], p.colour[1], p.colour[2], 0.45] });
        continue;
      }
      this.g.draw(p.mesh, model, s.colour, { emissive: s.emissive ?? 0, texture: s.texture });
    }
  }
}

interface Style {
  colour: RGBA;
  emissive?: number;
  texture?: WebGLTexture;
}

/** How bright each kind of lamp is: by day a hint, at night (or in use) properly lit. */
function lamp(material: string, colour: RGBA, l: Lamps): Style {
  switch (material) {
    case 'light_head':
      return { colour, emissive: l.night ? 2 : 0.4 };
    case 'light_tail':
      return { colour, emissive: l.night ? 1.2 : 0.3 };
    case 'light_brake':
      return { colour, emissive: l.braking ? 2.2 : l.night ? 0.5 : 0.15 };
    case 'light_reverse':
      return { colour, emissive: l.reversing ? 2.2 : 0 };
    case 'light_indicator':
      return { colour, emissive: 0.25 };
    case 'light_fog':
      return { colour, emissive: l.night ? 0.8 : 0.1 };
    case 'light_marker':
      return { colour, emissive: l.night ? 3 : 0.4 };
    case 'light_marker_front':
      return { colour, emissive: l.night ? 1.5 : 0.3 };
    case 'marker_red':
    case 'marker_yellow':
      // Retro-reflective: they light up in headlights.
      return { colour, emissive: l.night ? 0.5 : 0.05 };
    case 'mirror_glass':
      return { colour, emissive: 0.35 };
    case 'dash_display':
      return { colour, emissive: 0.7 };
    case 'dash_hazard':
      return { colour, emissive: 0.15 };
    default:
      return { colour };
  }
}

/**
 * Turn a wheel about its own centre `o`: `steer` about the vertical (as
 * frame()/place() yaw), then `spin` about its axle (+z, right).
 */
function turn(o: [number, number, number], steer: number, spin: number): Mat4 {
  const c = Math.cos(steer);
  const s = Math.sin(steer);
  const ca = Math.cos(spin);
  const sa = Math.sin(spin);
  const m = new Float32Array(16);
  // R = Ryaw · Rspin; columns are the rotated x, y and z axes.
  m[0] = c * ca;
  m[1] = sa;
  m[2] = s * ca;
  m[4] = -c * sa;
  m[5] = ca;
  m[6] = -s * sa;
  m[8] = -s;
  m[9] = 0;
  m[10] = c;
  // Translation keeps the centre where it is: o − R·o.
  m[12] = o[0] - (m[0] * o[0] + m[4] * o[1] + m[8] * o[2]);
  m[13] = o[1] - (m[1] * o[0] + m[5] * o[1] + m[9] * o[2]);
  m[14] = o[2] - (m[2] * o[0] + m[6] * o[1] + m[10] * o[2]);
  m[15] = 1;
  return m;
}

function lift(dy: number): Mat4 {
  const m = new Float32Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  m[13] = dy;
  return m;
}
