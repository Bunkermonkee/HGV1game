/**
 * Where the 3D views put the yard's scenery: the palisade fence with its
 * gate, the gatehouse and barrier, lamp posts, a staff car park, a corner of
 * skips and pallets, neighbouring units and trees. It's all outside the
 * yard's boundary kerbs (or on its kerbed islands), so none of it is
 * anything you can hit: the physics and scores are unchanged. Fixed per
 * yard (seeded from its size), worked out once when a level loads.
 *
 * Coordinates: x east, z = the game's y (south, down the overhead view).
 */
import type { Building, YardLayout } from '../game/yard.ts';
import type { RGBA } from './gl.ts';

export interface Placement {
  prop: string;
  x: number;
  z: number;
  /** Radians; the prop's +x points along (cos, sin). */
  heading: number;
  scale?: number;
  colour?: RGBA;
}

export interface Segment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export interface Unit {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  colour: RGBA;
}

export interface Dressing {
  props: Placement[];
  /** Fence runs (the gate is a gap between two of them). */
  fence: Segment[];
  /** The access road out of the gate: tarmac from the fence outwards. */
  road: Rect | null;
  /** Staff car park beside the road. */
  carPark: { rect: Rect; spaces: Segment[] } | null;
  /** Lamp heads: where the night lights are, and the way they point. */
  lamps: { x: number; y: number; z: number }[];
  units: Unit[];
}

/** Fence line: just outside the boundary kerbs. */
export const FENCE_MARGIN = 0.9;
const GATE_WIDTH = 10;
const LAMP_SPACING = 26;
const LAMP_HEIGHT = 8.1;
const LAMP_REACH = 1.2;

const CAR_COLOURS: RGBA[] = [
  [0.78, 0.8, 0.82, 1],
  [0.12, 0.13, 0.15, 1],
  [0.92, 0.92, 0.9, 1],
  [0.55, 0.08, 0.07, 1],
  [0.12, 0.22, 0.42, 1],
  [0.42, 0.44, 0.46, 1],
  [0.2, 0.3, 0.22, 1],
];

const UNIT_COLOURS: RGBA[] = [
  [0.72, 0.75, 0.78, 1],
  [0.78, 0.77, 0.72, 1],
  [0.6, 0.66, 0.72, 1],
  [0.82, 0.8, 0.76, 1],
];

/** One side of the fence: its start, its direction and the way out of the yard. */
interface Side {
  name: 'bottom' | 'right' | 'left' | 'top';
  ox: number;
  oz: number;
  dx: number;
  dz: number;
  len: number;
  /** Outward normal. */
  nx: number;
  nz: number;
}

function sides(W: number, H: number): Side[] {
  const m = FENCE_MARGIN;
  return [
    { name: 'bottom', ox: -m, oz: H + m, dx: 1, dz: 0, len: W + 2 * m, nx: 0, nz: 1 },
    { name: 'right', ox: W + m, oz: -m, dx: 0, dz: 1, len: H + 2 * m, nx: 1, nz: 0 },
    { name: 'left', ox: -m, oz: -m, dx: 0, dz: 1, len: H + 2 * m, nx: -1, nz: 0 },
    { name: 'top', ox: -m, oz: -m, dx: 1, dz: 0, len: W + 2 * m, nx: 0, nz: -1 },
  ];
}

const at = (s: Side, along: number, out: number) => ({ x: s.ox + s.dx * along + s.nx * out, z: s.oz + s.dz * along + s.nz * out });
const headingOf = (dx: number, dz: number) => Math.atan2(dz, dx);

/** Is (x, z) inside a building (grown by `pad` metres)? */
function inBuilding(buildings: Building[], x: number, z: number, pad = 0): boolean {
  for (const b of buildings) {
    const cx = b.x + b.w / 2;
    const cz = b.y + b.h / 2;
    const a = -((b.angle ?? 0) * Math.PI) / 180;
    const px = (x - cx) * Math.cos(a) - (z - cz) * Math.sin(a);
    const pz = (x - cx) * Math.sin(a) + (z - cz) * Math.cos(a);
    if (Math.abs(px) <= b.w / 2 + pad && Math.abs(pz) <= b.h / 2 + pad) return true;
  }
  return false;
}

function overlaps(r: Rect, x: number, z: number, pad = 0): boolean {
  return x > r.x0 - pad && x < r.x1 + pad && z > r.z0 - pad && z < r.z1 + pad;
}

export function dressYard(yard: YardLayout): Dressing {
  const W = yard.width;
  const H = yard.height;
  let seed = Math.round(W * 131 + H * 17) || 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const all = sides(W, H);
  const props: Placement[] = [];
  const lamps: Dressing['lamps'] = [];

  // A side is open where the yard's edge isn't a building wall.
  const open = (s: Side, along: number) => {
    const p = at(s, along, -(FENCE_MARGIN + 2.5));
    return !inBuilding(yard.buildings, p.x, p.z, 0.5);
  };

  // ---- The gate: on the first side with a 12 m clear stretch, near the spawn.
  let gate: { side: Side; along: number } | null = null;
  for (const s of all) {
    const spawnAlong = s.dx ? yard.spawn.x + FENCE_MARGIN : yard.spawn.y + FENCE_MARGIN;
    const lo = GATE_WIDTH / 2 + 4;
    const hi = s.len - GATE_WIDTH / 2 - 4;
    if (hi <= lo) continue;
    const start = Math.min(hi, Math.max(lo, spawnAlong));
    for (let k = 0; k < 40 && !gate; k++) {
      const along = start + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 2;
      if (along < lo || along > hi) continue;
      let clear = true;
      for (let t = -GATE_WIDTH / 2 - 2; t <= GATE_WIDTH / 2 + 2; t += 1) if (!open(s, along + t)) clear = false;
      if (clear) gate = { side: s, along };
    }
    if (gate) break;
  }

  // ---- Fence runs, with the gate's gap.
  const fence: Segment[] = [];
  for (const s of all) {
    const cuts: [number, number][] = gate && gate.side === s ? [[0, gate.along - GATE_WIDTH / 2], [gate.along + GATE_WIDTH / 2, s.len]] : [[0, s.len]];
    for (const [a, b] of cuts) {
      const p = at(s, a, 0);
      const q = at(s, b, 0);
      fence.push({ ax: p.x, az: p.z, bx: q.x, bz: q.z });
    }
  }

  // ---- Road, gatehouse, barrier and signs.
  let road: Rect | null = null;
  let carPark: Dressing['carPark'] = null;
  if (gate) {
    const s = gate.side;
    const g0 = at(s, gate.along - GATE_WIDTH / 2, 0);
    const g1 = at(s, gate.along + GATE_WIDTH / 2, 400);
    road = { x0: Math.min(g0.x, g1.x), z0: Math.min(g0.z, g1.z), x1: Math.max(g0.x, g1.x), z1: Math.max(g0.z, g1.z) };
    // Gatehouse and barrier on the side with more room; car park on the other.
    const side = gate.along > s.len / 2 ? -1 : 1;
    const gh = at(s, gate.along + side * (GATE_WIDTH / 2 + 3.2), 3.2);
    props.push({ prop: 'gatehouse', x: gh.x, z: gh.z, heading: headingOf(-side * s.dx, -side * s.dz) });
    const bar = at(s, gate.along + side * (GATE_WIDTH / 2 + 0.6), 1.4);
    props.push({ prop: 'barrier', x: bar.x, z: bar.z, heading: headingOf(-side * s.dx, -side * s.dz) });
    // Signs face the way in: towards the road's far end.
    const face = headingOf(s.nx, s.nz);
    const sp = at(s, gate.along - side * (GATE_WIDTH / 2 + 1.2), 2.0);
    props.push({ prop: 'sign_5mph', x: sp.x, z: sp.z, heading: face });
    const gi = at(s, gate.along - side * (GATE_WIDTH / 2 + 2.4), 7);
    props.push({ prop: 'sign_goods', x: gi.x, z: gi.z, heading: face });

    // Car park: a row of spaces, noses to the fence, beyond the signs.
    const startA = gate.along - side * (GATE_WIDTH / 2 + 5);
    const room = side > 0 ? startA - 3 : s.len - 3 - startA;
    const n = Math.min(14, Math.floor(room / 2.5));
    if (n >= 3) {
      const spaces: Segment[] = [];
      const a0 = startA;
      const a1 = startA - side * n * 2.5;
      const p0 = at(s, Math.min(a0, a1), 0.6);
      const p1 = at(s, Math.max(a0, a1), 0.6 + 5.2 + 6.5);
      const rect = { x0: Math.min(p0.x, p1.x), z0: Math.min(p0.z, p1.z), x1: Math.max(p0.x, p1.x), z1: Math.max(p0.z, p1.z) };
      for (let i = 0; i <= n; i++) {
        const a = startA - side * i * 2.5;
        const p = at(s, a, 0.6);
        const q = at(s, a, 0.6 + 5.2);
        spaces.push({ ax: p.x, az: p.z, bx: q.x, bz: q.z });
        if (i < n && rnd() < 0.72) {
          const c = at(s, a - side * 1.25, 0.6 + 2.6 + (rnd() - 0.5) * 0.2);
          // Most reverse in (nose out); a few drove in forwards.
          const out = rnd() < 0.7 ? 1 : -1;
          props.push({
            prop: 'car',
            x: c.x,
            z: c.z,
            heading: headingOf(s.nx * out, s.nz * out) + (rnd() - 0.5) * 0.06,
            colour: CAR_COLOURS[Math.floor(rnd() * CAR_COLOURS.length)],
          });
        }
      }
      carPark = { rect, spaces };
    }
  }

  // ---- Lamp posts round the outside of the fence, heads reaching in.
  for (const s of all) {
    const n = Math.max(1, Math.round(s.len / LAMP_SPACING));
    for (let i = 0; i < n; i++) {
      const along = ((i + 0.5) / n) * s.len;
      if (!open(s, along)) continue;
      if (gate && gate.side === s && Math.abs(along - gate.along) < GATE_WIDTH / 2 + 1) continue;
      const p = at(s, along, 0.5);
      props.push({ prop: 'lamp_post', x: p.x, z: p.z, heading: headingOf(-s.nx, -s.nz) });
      lamps.push({ x: p.x - s.nx * LAMP_REACH, y: LAMP_HEIGHT, z: p.z - s.nz * LAMP_REACH });
    }
  }
  // And on kerbed islands big enough to stand one on.
  for (const o of yard.obstacles) {
    if (o.kind !== 'kerb' || Math.min(o.length, o.width) < 0.8 || Math.max(o.length, o.width) < 3) continue;
    const a = ((o.angle ?? 0) * Math.PI) / 180 + (o.width > o.length ? Math.PI / 2 : 0);
    props.push({ prop: 'lamp_post', x: o.x, z: o.y, heading: a + Math.PI / 2 });
    lamps.push({ x: o.x + Math.cos(a + Math.PI / 2) * LAMP_REACH, y: LAMP_HEIGHT, z: o.y + Math.sin(a + Math.PI / 2) * LAMP_REACH });
  }

  // ---- A service corner: skip, bins and pallets outside a side fence, by the buildings.
  const corner = all.find((s) => (s.name === 'left' || s.name === 'right') && (!gate || gate.side !== s)) ?? null;
  if (corner) {
    const base = 4;
    const put = (prop: string, along: number, out: number, turn = 0, scale?: number) => {
      const p = at(corner, along, out);
      props.push({ prop, x: p.x, z: p.z, heading: headingOf(corner.dx, corner.dz) + turn, scale });
    };
    put('skip', base + 3, 2.2);
    put('bin', base + 6.6, 1.3, Math.PI / 2);
    put('bin', base + 8.1, 1.3, Math.PI / 2 + 0.08);
    put('pallets', base + 10.2, 1.4, 0.05);
    put('pallets', base + 10.3, 2.7, -0.04);
    put('pallet_load', base + 11.9, 1.3, 0.1);
    put('roll_cage', base + 13.2, 1.1, 0.2);
    put('roll_cage', base + 14.0, 1.2, -0.1);
  }

  // ---- Neighbouring units beyond the fence (clear of the road and car park).
  const units: Unit[] = [];
  const clear = (x: number, z: number, w: number, d: number) => {
    const r = { x0: x - w / 2, z0: z - d / 2, x1: x + w / 2, z1: z + d / 2 };
    const hit = (o: Rect | null, pad: number) => !!o && r.x0 < o.x1 + pad && r.x1 > o.x0 - pad && r.z0 < o.z1 + pad && r.z1 > o.z0 - pad;
    return !hit(road, 6) && !hit(carPark?.rect ?? null, 4);
  };
  for (let x = -10; x < W + 10; x += 34 + rnd() * 10) {
    const u = { x, z: H + 34 + rnd() * 10, w: 26 + rnd() * 8, d: 18, h: 7 + rnd() * 5, colour: UNIT_COLOURS[Math.floor(rnd() * 4)] };
    if (clear(u.x, u.z, u.w, u.d)) units.push(u);
  }
  for (let z = 8; z < H + 20; z += 30 + rnd() * 10) {
    for (const x of [-34 - rnd() * 8, W + 34 + rnd() * 8]) {
      const u = { x, z, w: 18, d: 24, h: 6 + rnd() * 4, colour: UNIT_COLOURS[Math.floor(rnd() * 4)] };
      if (clear(u.x, u.z, u.w, u.d)) units.push(u);
    }
  }
  for (let x = -20; x < W + 20; x += 40 + rnd() * 12) {
    units.push({ x, z: -30 - rnd() * 10, w: 30 + rnd() * 8, d: 24, h: 9 + rnd() * 4, colour: UNIT_COLOURS[Math.floor(rnd() * 4)] });
  }

  // ---- Trees: a belt round the outside, clear of everything above.
  const taken = (x: number, z: number) =>
    (road && overlaps(road, x, z, 4)) ||
    (carPark && overlaps(carPark.rect, x, z, 3)) ||
    units.some((u) => Math.abs(x - u.x) < u.w / 2 + 3 && Math.abs(z - u.z) < u.d / 2 + 3) ||
    props.some((p) => Math.hypot(p.x - x, p.z - z) < 5);
  for (let i = 0, placed = 0; i < 160 && placed < 34; i++) {
    const s = all[Math.floor(rnd() * 3)]; // bottom, right, left: the top is behind the buildings
    const along = rnd() * s.len;
    const out = 7 + rnd() * 16;
    const p = at(s, along, out);
    if (taken(p.x, p.z)) continue;
    placed++;
    props.push({ prop: rnd() < 0.6 ? 'tree_broadleaf' : 'tree_conifer', x: p.x, z: p.z, heading: rnd() * Math.PI * 2, scale: 0.75 + rnd() * 0.6 });
  }

  return { props, fence, road, carPark, lamps, units };
}
