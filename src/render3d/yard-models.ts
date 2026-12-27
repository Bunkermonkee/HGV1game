/**
 * The yard's props made in Blender (art/build_yard.py → yard.glb): the
 * loading dock round each door, buffers, lamp posts, palisade fencing, the
 * gatehouse and barrier, pallets, roll cages, skips, bins, parked cars,
 * trees and signs. They are all in one file; each object is named
 * "<prop>__<part>" and the parts are grouped by prop. Fetched the first time
 * a 3D view is drawn; until then (or if it can't load) `ready` is false and
 * the caller draws its simple shapes instead.
 */
import yardUrl from '../assets/models/yard.glb?url';
import type { GL, Mesh, RGBA } from './gl.ts';
import { parseGlb } from './gltf.ts';
import { multiply, type Mat4 } from './mat4.ts';
import { fetchModel } from './vehicle-models.ts';

interface Prim {
  mesh: Mesh;
  material: string;
  colour: RGBA;
  /** Kept for baking. */
  pos: Float32Array;
  normal: Float32Array;
  index: Uint16Array | Uint32Array | null;
}

/** Many placed props merged into one mesh per colour: a handful of draws for the whole yard. */
export interface Batch {
  meshes: { mesh: Mesh; colour: RGBA; emissive: number }[];
}

interface Part {
  matrix: Mat4;
  prims: Prim[];
}

export interface PropStyle {
  colour: RGBA;
  emissive?: number;
}

/** Restyle a part by its material name; null skips it. Return undefined to keep the model's own colour. */
export type Restyle = (material: string, colour: RGBA) => PropStyle | null | undefined;

export class YardModels {
  private props = new Map<string, Part[]>();
  private state: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';

  constructor(private g: GL) {}

  get ready(): boolean {
    if (this.state === 'idle') void this.load();
    return this.state === 'ready';
  }

  has(prop: string): boolean {
    return this.props.has(prop);
  }

  /** A prop's parts (empty until loaded). */
  parts(prop: string): readonly Part[] {
    return this.props.get(prop) ?? [];
  }

  drawBatch(b: Batch, M: Mat4): void {
    for (const m of b.meshes) this.g.draw(m.mesh, M, m.colour, { emissive: m.emissive });
  }

  freeBatch(b: Batch): void {
    for (const m of b.meshes) this.g.deleteMesh(m.mesh);
    b.meshes.length = 0;
  }

  private async load(): Promise<void> {
    this.state = 'loading';
    try {
      const nodes = parseGlb(await fetchModel(yardUrl));
      for (const n of nodes) {
        const prop = n.name.split('__')[0];
        const list = this.props.get(prop) ?? [];
        list.push({
          matrix: n.matrix,
          prims: n.prims.map((p) => ({
            mesh: this.g.meshFromArrays(p.pos, p.normal, p.uv, p.index),
            material: p.material,
            colour: p.colour,
            pos: p.pos,
            normal: p.normal,
            index: p.index,
          })),
        });
        this.props.set(prop, list);
      }
      this.state = 'ready';
    } catch (e) {
      this.state = 'failed';
      console.warn('Yard models unavailable – using simple shapes', e);
    }
  }

  /** Draw a prop in frame M (its origin on the ground, +x its front). */
  draw(prop: string, M: Mat4, restyle?: Restyle): void {
    const parts = this.props.get(prop);
    if (!parts) return;
    for (const part of parts) {
      const model = multiply(M, part.matrix);
      for (const p of part.prims) {
        const s = restyle ? restyle(p.material, p.colour) : undefined;
        if (s === null) continue;
        if (s) this.g.draw(p.mesh, model, s.colour, { emissive: s.emissive ?? 0 });
        else this.g.draw(p.mesh, model, p.colour, { emissive: glow(p.material) });
      }
    }
  }
}

/**
 * Bake props that never move into merged meshes, one per colour and glow:
 * the vertices are moved into the yard's frame here, once.
 */
export function bake(models: YardModels, items: { prop: string; M: Mat4; restyle?: Restyle }[], g: GL): Batch {
  type Acc = { colour: RGBA; emissive: number; pos: number[]; normal: number[]; index: number[] };
  const groups = new Map<string, Acc>();
  for (const it of items) {
    for (const part of models.parts(it.prop)) {
      const M = multiply(it.M, part.matrix);
      for (const p of part.prims) {
        const s = it.restyle ? it.restyle(p.material, p.colour) : undefined;
        if (s === null) continue;
        const colour = s ? s.colour : p.colour;
        const emissive = s ? s.emissive ?? 0 : glow(p.material);
        const key = `${colour.map((c) => c.toFixed(3)).join(',')}|${emissive}`;
        let acc = groups.get(key);
        if (!acc) groups.set(key, (acc = { colour, emissive, pos: [], normal: [], index: [] }));
        const base = acc.pos.length / 3;
        const n = p.pos.length / 3;
        for (let i = 0; i < n; i++) {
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
        }
        if (p.index) for (let i = 0; i < p.index.length; i++) acc.index.push(base + p.index[i]);
        else for (let i = 0; i < n; i++) acc.index.push(base + i);
      }
    }
  }
  const meshes: Batch['meshes'] = [];
  for (const acc of groups.values()) {
    const verts = acc.pos.length / 3;
    const index = verts > 65535 ? new Uint32Array(acc.index) : new Uint16Array(acc.index);
    const mesh = g.meshFromArrays(new Float32Array(acc.pos), new Float32Array(acc.normal), new Float32Array(verts * 2), index);
    meshes.push({ mesh, colour: acc.colour, emissive: acc.emissive });
  }
  return { meshes };
}

/** A little self-light on the materials that are lamps or signs by day. */
function glow(material: string): number {
  if (material === 'glass') return 0.12;
  if (material === 'exit_sign') return 0.5;
  if (material.startsWith('light_') || material === 'lamp_led' || material === 'wall_light') return 0.15;
  return 0;
}
