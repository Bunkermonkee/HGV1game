/**
 * Collects boxes and quads that never move into merged meshes, one per
 * colour (and texture), so a whole yard's buildings draw in a few calls.
 */
import type { GL, Mesh, RGBA } from './gl.ts';
import type { Mat4 } from './mat4.ts';

export interface Built {
  mesh: Mesh;
  colour: RGBA;
  textured: boolean;
  emissive: number;
}

interface Group {
  colour: RGBA;
  textured: boolean;
  emissive: number;
  pos: number[];
  normal: number[];
  uv: number[];
  index: number[];
}

// Unit box faces: normal and two in-plane axes (as gl.ts boxGeometry).
const FACES: [number[], number[], number[]][] = [
  [[1, 0, 0], [0, 0, -1], [0, 1, 0]],
  [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
  [[0, 1, 0], [1, 0, 0], [0, 0, -1]],
  [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
  [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
  [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
];

export class MeshBuilder {
  private groups = new Map<string, Group>();

  private group(colour: RGBA, textured: boolean, emissive: number): Group {
    const key = `${colour.map((c) => c.toFixed(3)).join(',')}|${textured}|${emissive}`;
    let g = this.groups.get(key);
    if (!g) this.groups.set(key, (g = { colour, textured, emissive, pos: [], normal: [], uv: [], index: [] }));
    return g;
  }

  /** Four corners in M's local space (a unit square), with their UVs. */
  private face(g: Group, M: Mat4, corners: number[][], n: number[], uvs: number[][]): void {
    const base = g.pos.length / 3;
    for (let i = 0; i < 4; i++) {
      const [x, y, z] = corners[i];
      g.pos.push(M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13], M[2] * x + M[6] * y + M[10] * z + M[14]);
      g.uv.push(uvs[i][0], uvs[i][1]);
    }
    // Normals through the inverse scale: fine for the axis-aligned scales used here.
    const sx = Math.hypot(M[0], M[1], M[2]) || 1;
    const sy = Math.hypot(M[4], M[5], M[6]) || 1;
    const sz = Math.hypot(M[8], M[9], M[10]) || 1;
    const a = n[0] / sx;
    const b = n[1] / sy;
    const c = n[2] / sz;
    let nx = (M[0] * a) / sx + (M[4] * b) / sy + (M[8] * c) / sz;
    let ny = (M[1] * a) / sx + (M[5] * b) / sy + (M[9] * c) / sz;
    let nz = (M[2] * a) / sx + (M[6] * b) / sy + (M[10] * c) / sz;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    for (let i = 0; i < 4; i++) g.normal.push(nx, ny, nz);
    g.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** A unit quad (xy plane, facing +z) placed by M; the texture repeats `uv` times across it. */
  quad(M: Mat4, colour: RGBA, uv?: [number, number], emissive = 0): void {
    const g = this.group(colour, !!uv, emissive);
    const [u, v] = uv ?? [1, 1];
    this.face(g, M, [[-0.5, -0.5, 0], [0.5, -0.5, 0], [0.5, 0.5, 0], [-0.5, 0.5, 0]], [0, 0, 1], [[0, v], [u, v], [u, 0], [0, 0]]);
  }

  /** A unit box placed by M. */
  box(M: Mat4, colour: RGBA, emissive = 0): void {
    const g = this.group(colour, false, emissive);
    for (const [n, u, v] of FACES) {
      const c = (su: number, sv: number) => [0, 1, 2].map((i) => n[i] * 0.5 + u[i] * su * 0.5 + v[i] * sv * 0.5);
      this.face(g, M, [c(-1, -1), c(1, -1), c(1, 1), c(-1, 1)], n, [[0, 1], [1, 1], [1, 0], [0, 0]]);
    }
  }

  build(gl: GL): Built[] {
    const out: Built[] = [];
    for (const g of this.groups.values()) {
      const verts = g.pos.length / 3;
      const index = verts > 65535 ? new Uint32Array(g.index) : new Uint16Array(g.index);
      out.push({ mesh: gl.meshFromArrays(new Float32Array(g.pos), new Float32Array(g.normal), new Float32Array(g.uv), index), colour: g.colour, textured: g.textured, emissive: g.emissive });
    }
    this.groups.clear();
    return out;
  }
}
