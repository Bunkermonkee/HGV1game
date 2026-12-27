/**
 * Minimal glTF 2.0 binary (.glb) reader for the vehicle models made in
 * Blender (art/build_*.py): triangle meshes with positions, normals, UVs,
 * indices and a base colour per material. No textures, skins or animation –
 * the game moves the parts itself (wheels, landing legs) by node name.
 */
import { multiply, type Mat4 } from './mat4.ts';
import type { RGBA } from './gl.ts';

export interface Primitive {
  pos: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  index: Uint16Array | Uint32Array | null;
  /** Material name from Blender (e.g. "cab_paint", "light_brake"). */
  material: string;
  /** Base colour, converted to the sRGB values the rest of the renderer uses. */
  colour: RGBA;
}

export interface ModelNode {
  name: string;
  /** Node to model space (the vehicle's frame: +x forwards, +y up, +z right). */
  matrix: Mat4;
  /** Node origin in model space (a wheel's centre, a leg's foot). */
  origin: [number, number, number];
  extras: Record<string, unknown>;
  prims: Primitive[];
}

interface Json {
  scene?: number;
  scenes: { nodes: number[] }[];
  nodes: {
    name?: string;
    mesh?: number;
    children?: number[];
    translation?: number[];
    rotation?: number[];
    scale?: number[];
    matrix?: number[];
    extras?: Record<string, unknown>;
  }[];
  meshes: { primitives: { attributes: Record<string, number>; indices?: number; material?: number; mode?: number }[] }[];
  materials?: { name?: string; pbrMetallicRoughness?: { baseColorFactor?: number[] } }[];
  accessors: { bufferView: number; byteOffset?: number; componentType: number; count: number; type: string }[];
  bufferViews: { byteOffset?: number; byteLength: number; byteStride?: number }[];
}

const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

export function parseGlb(buf: ArrayBuffer): ModelNode[] {
  const view = new DataView(buf);
  if (view.getUint32(0, true) !== 0x46546c67) throw new Error('not a .glb file');
  let json: Json | null = null;
  let bin: ArrayBuffer | null = null;
  for (let p = 12; p < view.byteLength; ) {
    const len = view.getUint32(p, true);
    const type = view.getUint32(p + 4, true);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, p + 8, len)));
    else if (type === 0x004e4942) bin = buf.slice(p + 8, p + 8 + len);
    p += 8 + len;
  }
  if (!json || !bin) throw new Error('.glb is missing its JSON or binary chunk');
  const j = json;
  const data = bin;

  const read = (i: number): Float32Array | Uint16Array | Uint32Array => {
    const a = j.accessors[i];
    const bv = j.bufferViews[a.bufferView];
    const n = COMPONENTS[a.type] ?? 1;
    const Type = a.componentType === 5126 ? Float32Array : a.componentType === 5125 ? Uint32Array : a.componentType === 5123 ? Uint16Array : null;
    if (!Type) throw new Error(`unsupported accessor type ${a.componentType}`);
    const start = (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const stride = bv.byteStride ?? 0;
    if (!stride || stride === n * Type.BYTES_PER_ELEMENT) return new Type(data.slice(start, start + a.count * n * Type.BYTES_PER_ELEMENT));
    // Interleaved: copy out element by element.
    const out = new Type(a.count * n);
    for (let e = 0; e < a.count; e++) out.set(new Type(data.slice(start + e * stride, start + e * stride + n * Type.BYTES_PER_ELEMENT)), e * n);
    return out;
  };

  const materials = (j.materials ?? []).map((m) => {
    const c = m.pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1, 1];
    return { name: m.name ?? '', colour: [toSrgb(c[0]), toSrgb(c[1]), toSrgb(c[2]), c[3]] as RGBA };
  });

  const out: ModelNode[] = [];
  const visit = (i: number, parent: Mat4): void => {
    const n = j.nodes[i];
    const matrix = multiply(parent, n.matrix ? new Float32Array(n.matrix) : trs(n.translation, n.rotation, n.scale));
    if (n.mesh !== undefined) {
      const prims: Primitive[] = [];
      for (const p of j.meshes[n.mesh].primitives) {
        if ((p.mode ?? 4) !== 4) continue;
        const pos = read(p.attributes.POSITION) as Float32Array;
        const count = pos.length / 3;
        const normal = p.attributes.NORMAL !== undefined ? (read(p.attributes.NORMAL) as Float32Array) : new Float32Array(count * 3);
        const uv = p.attributes.TEXCOORD_0 !== undefined ? (read(p.attributes.TEXCOORD_0) as Float32Array) : new Float32Array(count * 2);
        const index = p.indices !== undefined ? (read(p.indices) as Uint16Array | Uint32Array) : null;
        const mat = p.material !== undefined ? materials[p.material] : { name: '', colour: [1, 1, 1, 1] as RGBA };
        prims.push({ pos, normal, uv, index, material: mat.name, colour: mat.colour });
      }
      out.push({ name: n.name ?? '', matrix, origin: [matrix[12], matrix[13], matrix[14]], extras: n.extras ?? {}, prims });
    }
    for (const c of n.children ?? []) visit(c, matrix);
  };
  const identity = trs();
  for (const root of j.scenes[j.scene ?? 0].nodes) visit(root, identity);
  return out;
}

/** Translation · rotation (quaternion x, y, z, w) · scale, column-major. */
function trs(t = [0, 0, 0], q = [0, 0, 0, 1], s = [1, 1, 1]): Mat4 {
  const [x, y, z, w] = q;
  const m = new Float32Array(16);
  m[0] = (1 - 2 * (y * y + z * z)) * s[0];
  m[1] = 2 * (x * y + z * w) * s[0];
  m[2] = 2 * (x * z - y * w) * s[0];
  m[4] = 2 * (x * y - z * w) * s[1];
  m[5] = (1 - 2 * (x * x + z * z)) * s[1];
  m[6] = 2 * (y * z + x * w) * s[1];
  m[8] = 2 * (x * z + y * w) * s[2];
  m[9] = 2 * (y * z - x * w) * s[2];
  m[10] = (1 - 2 * (x * x + y * y)) * s[2];
  m[12] = t[0];
  m[13] = t[1];
  m[14] = t[2];
  m[15] = 1;
  return m;
}

function toSrgb(c: number): number {
  return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}
