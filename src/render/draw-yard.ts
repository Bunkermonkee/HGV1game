/** Procedural yard: tarmac, kerbs, dock building, doors, buffers and bay lines. */
import { theme } from '../config/theme.ts';
import { DEG } from '../core/math.ts';
import type { Bay, Marking, YardLayout } from '../game/yard.ts';

// Patterns belong to the context that made them (main view, share card…).
const tarmacPatterns = new WeakMap<CanvasRenderingContext2D, CanvasPattern | null>();
const PATTERN_PX_PER_M = 24;

function makeTarmacPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  if (!g) return null;
  g.fillStyle = theme.yardTarmac;
  g.fillRect(0, 0, size, size);
  // Deterministic speckle so the pattern is identical every load.
  let seed = 1234567;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 900; i++) {
    const v = rnd();
    g.fillStyle = v > 0.5 ? `rgba(255,255,255,${0.03 + rnd() * 0.05})` : `rgba(0,0,0,${0.05 + rnd() * 0.08})`;
    g.fillRect(rnd() * size, rnd() * size, 1 + rnd() * 1.5, 1 + rnd() * 1.5);
  }
  const p = ctx.createPattern(c, 'repeat');
  p?.setTransform(new DOMMatrix().scaleSelf(1 / PATTERN_PX_PER_M, 1 / PATTERN_PX_PER_M));
  return p;
}

/** Text drawn in world units (metres), independent of browser minimum font sizes. */
export function worldText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  sizeM: number,
  angle: number,
  colour: string,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  const k = sizeM / 100;
  ctx.scale(k, k);
  ctx.fillStyle = colour;
  ctx.font = `900 100px ${theme.uiFontDisplay}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

function drawMarking(ctx: CanvasRenderingContext2D, m: Marking): void {
  switch (m.kind) {
    case 'text':
      worldText(ctx, m.text, m.x, m.y, m.size ?? 1.6, (m.angle ?? 0) * DEG, 'rgba(242,242,242,0.8)');
      break;
    case 'hatch': {
      ctx.save();
      ctx.beginPath();
      ctx.rect(m.x, m.y, m.w, m.h);
      ctx.clip();
      ctx.strokeStyle = theme.yardLineYellow;
      ctx.lineWidth = 0.15;
      ctx.strokeRect(m.x, m.y, m.w, m.h);
      ctx.beginPath();
      for (let d = -m.h; d < m.w; d += 1.2) {
        ctx.moveTo(m.x + d, m.y + m.h);
        ctx.lineTo(m.x + d + m.h, m.y);
      }
      ctx.stroke();
      ctx.restore();
      break;
    }
    case 'line':
      ctx.save();
      ctx.strokeStyle = m.colour === 'yellow' ? theme.yardLineYellow : theme.yardLineWhite;
      ctx.lineWidth = 0.12;
      if (m.dashed) ctx.setLineDash([1.5, 1.5]);
      ctx.beginPath();
      ctx.moveTo(m.x1, m.y1);
      ctx.lineTo(m.x2, m.y2);
      ctx.stroke();
      ctx.restore();
      break;
  }
}

// ---- Ground detail: concrete dock aprons, tyre marks, stains, patches, wear ------

const DETAIL_PX_PER_M = 16;
const APRON_DEPTH = 18;
const CONCRETE = '#7f7e7a';
const details = new WeakMap<YardLayout, { under: HTMLCanvasElement; wear: HTMLCanvasElement } | null>();

/** Run `draw` in each buffered bay's frame (+x out of the bay, +y across). */
function inBays(ctx: CanvasRenderingContext2D, yard: YardLayout, draw: (bay: Bay, rnd: () => number) => void, rnd: () => number): void {
  for (const bay of yard.bays) {
    if (!bay.buffers) continue;
    ctx.save();
    ctx.translate(bay.x, bay.y);
    ctx.rotate(bay.heading * DEG);
    draw(bay, rnd);
    ctx.restore();
  }
}

function layer(yard: YardLayout): { c: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(yard.width * DETAIL_PX_PER_M));
  c.height = Math.max(1, Math.round(yard.height * DETAIL_PX_PER_M));
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.scale(DETAIL_PX_PER_M, DETAIL_PX_PER_M);
  ctx.beginPath();
  ctx.rect(0, 0, yard.width, yard.height);
  ctx.clip();
  return { c, ctx };
}

/**
 * Drawn once per yard, at a modest resolution: what lies under the markings
 * (concrete aprons in front of the docks, patched tarmac, tyre marks and oil),
 * and the wear that goes over them.
 */
function groundDetail(yard: YardLayout): { under: HTMLCanvasElement; wear: HTMLCanvasElement } | null {
  if (details.has(yard)) return details.get(yard)!;
  const u = layer(yard);
  const w = layer(yard);
  if (!u || !w) {
    details.set(yard, null);
    return null;
  }
  let seed = Math.round(yard.width * 977 + yard.height * 31) || 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const ctx = u.ctx;

  // Patched tarmac: a few rectangles a shade off, here and there.
  for (let i = 0; i < 9; i++) {
    const pw = 2 + rnd() * 5;
    const ph = 1.5 + rnd() * 4;
    ctx.fillStyle = rnd() < 0.6 ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.02)';
    ctx.save();
    ctx.translate(rnd() * yard.width, rnd() * yard.height);
    ctx.rotate((rnd() - 0.5) * 0.1);
    ctx.fillRect(-pw / 2, -ph / 2, pw, ph);
    ctx.strokeStyle = 'rgba(0,0,0,0.16)';
    ctx.lineWidth = 0.04;
    ctx.strokeRect(-pw / 2, -ph / 2, pw, ph);
    ctx.restore();
  }

  // Concrete aprons: slabs in front of the docks, with sawn joints.
  inBays(ctx, yard, (bay) => {
    const depth = Math.min(APRON_DEPTH, bay.length + 2);
    const hw = bay.width / 2 + 0.02;
    ctx.fillStyle = CONCRETE;
    ctx.fillRect(0, -hw, depth, hw * 2);
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.lineWidth = 0.04;
    ctx.beginPath();
    for (let x = 4.5; x < depth; x += 4.5) {
      ctx.moveTo(x, -hw);
      ctx.lineTo(x, hw);
    }
    ctx.moveTo(0, 0);
    ctx.lineTo(depth, 0);
    ctx.stroke();
    // A darker edge where the apron meets the tarmac.
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(depth - 0.08, -hw, 0.08, hw * 2);
  }, rnd);
  // Concrete texture: fine speckle over every apron.
  inBays(ctx, yard, (bay, r) => {
    const depth = Math.min(APRON_DEPTH, bay.length + 2);
    for (let i = 0; i < depth * bay.width * 6; i++) {
      ctx.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.07)';
      ctx.fillRect(r() * depth, (r() - 0.5) * bay.width, 0.06, 0.06);
    }
  }, rnd);
  // Tyre marks where every trailer's wheels run in, and oil where the units stand.
  inBays(ctx, yard, (bay, r) => {
    const depth = Math.min(APRON_DEPTH, bay.length + 2);
    for (const side of [-1, 1]) {
      const g = ctx.createLinearGradient(0, 0, depth, 0);
      g.addColorStop(0, 'rgba(20,20,22,0)');
      g.addColorStop(0.08, 'rgba(20,20,22,0.22)');
      g.addColorStop(0.7, 'rgba(20,20,22,0.12)');
      g.addColorStop(1, 'rgba(20,20,22,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0.3, side * 0.98 - 0.3, depth - 0.3, 0.6);
    }
    for (let i = 0; i < 2; i++) {
      if (r() < 0.35) continue;
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      g.addColorStop(0, 'rgba(10,10,12,0.28)');
      g.addColorStop(1, 'rgba(10,10,12,0)');
      ctx.save();
      ctx.translate(2 + r() * (depth - 4), (r() - 0.5) * bay.width * 0.5);
      ctx.scale(0.5 + r() * 0.6, 0.35 + r() * 0.4);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }, rnd);
  // Drain gratings out on the tarmac.
  for (let i = 0; i < Math.round((yard.width * yard.height) / 600); i++) {
    const x = 4 + rnd() * (yard.width - 8);
    const y = 4 + rnd() * (yard.height - 8);
    ctx.fillStyle = 'rgba(15,15,17,0.8)';
    ctx.fillRect(x - 0.3, y - 0.22, 0.6, 0.44);
    ctx.strokeStyle = 'rgba(140,140,140,0.5)';
    ctx.lineWidth = 0.03;
    ctx.strokeRect(x - 0.3, y - 0.22, 0.6, 0.44);
    ctx.beginPath();
    for (let k = -0.2; k <= 0.21; k += 0.1) {
      ctx.moveTo(x + k, y - 0.2);
      ctx.lineTo(x + k, y + 0.2);
    }
    ctx.stroke();
  }

  // Wear: specks of bare surface scuffed through the paint, everywhere (they only
  // show on the lines). Concrete-coloured on the aprons, tarmac-coloured elsewhere.
  const wc = w.ctx;
  const speck = (colour: string, n: number, x0: number, y0: number, x1: number, y1: number) => {
    wc.fillStyle = colour;
    for (let i = 0; i < n; i++) {
      const s = 0.04 + rnd() * 0.1;
      wc.fillRect(x0 + rnd() * (x1 - x0), y0 + rnd() * (y1 - y0), s, s * (0.5 + rnd()));
    }
  };
  speck('rgba(74,77,82,0.55)', Math.round(yard.width * yard.height * 7), 0, 0, yard.width, yard.height);
  inBays(wc, yard, (bay) => {
    const depth = Math.min(APRON_DEPTH, bay.length + 2);
    wc.clearRect(0, -bay.width / 2, depth, bay.width);
    speck('rgba(127,126,122,0.6)', Math.round(depth * bay.width * 7), 0, -bay.width / 2, depth, bay.width / 2);
  }, rnd);

  // Not on the roofs (the overhead view draws them before the wear goes on).
  for (const b of yard.buildings) {
    wc.save();
    wc.translate(b.x + b.w / 2, b.y + b.h / 2);
    wc.rotate((b.angle ?? 0) * DEG);
    wc.clearRect(-b.w / 2 - 0.1, -b.h / 2 - 0.1, b.w + 0.2, b.h + 0.2);
    wc.restore();
  }

  const out = { under: u.c, wear: w.c };
  details.set(yard, out);
  return out;
}

function drawBay(ctx: CanvasRenderingContext2D, bay: Bay): void {
  const a = bay.heading * DEG;
  ctx.save();
  ctx.translate(bay.x, bay.y);
  // Bay frame: +x runs out of the bay into the yard, +y across it.
  ctx.rotate(a);
  const hw = bay.width / 2;
  const line = 0.12;

  if (bay.target) {
    // Target bay: hatched approach box and green-tinted floor.
    ctx.fillStyle = 'rgba(46, 204, 113, 0.16)';
    ctx.fillRect(0, -hw, bay.length, bay.width);
  }

  ctx.fillStyle = theme.yardLineYellow;
  ctx.fillRect(0, -hw - line / 2, bay.length, line);
  ctx.fillRect(0, hw - line / 2, bay.length, line);

  // Centre guide line (dashed, white) – many real bays have one.
  ctx.fillStyle = 'rgba(242,242,242,0.55)';
  for (let x = 1.5; x < bay.length - 1; x += 2) ctx.fillRect(x, -0.05, 1, 0.1);

  // Bay number painted at the open end, readable when approaching.
  worldText(ctx, bay.label, bay.length - 1.4, 0, 1.5, -Math.PI / 2, 'rgba(242,242,242,0.85)');

  if (bay.buffers) {
    ctx.fillStyle = '#111';
    for (const s of [-1, 1]) ctx.fillRect(0, s * 0.95 - 0.2, 0.28, 0.4);
  }
  ctx.restore();
}

export function drawYard(ctx: CanvasRenderingContext2D, yard: YardLayout): void {
  if (!tarmacPatterns.has(ctx)) tarmacPatterns.set(ctx, makeTarmacPattern(ctx));
  const tarmacPattern = tarmacPatterns.get(ctx);

  // Grass verge surrounding the yard.
  ctx.fillStyle = theme.yardGrass;
  ctx.fillRect(-60, -60, yard.width + 120, yard.height + 120);

  // Tarmac.
  ctx.fillStyle = tarmacPattern ?? theme.yardTarmac;
  ctx.fillRect(0, 0, yard.width, yard.height);
  const detail = groundDetail(yard);
  if (detail) ctx.drawImage(detail.under, 0, 0, yard.width, yard.height);

  // Kerb.
  ctx.strokeStyle = theme.yardKerb;
  ctx.lineWidth = 0.3;
  ctx.strokeRect(-0.15, -0.15, yard.width + 0.3, yard.height + 0.3);

  for (const m of yard.markings) drawMarking(ctx, m);

  // Buildings (warehouse, dock pods). Rotated about their centres.
  for (const b of yard.buildings) {
    ctx.save();
    ctx.translate(b.x + b.w / 2, b.y + b.h / 2);
    ctx.rotate((b.angle ?? 0) * DEG);
    const x0 = -b.w / 2;
    const y0 = -b.h / 2;
    ctx.fillStyle = theme.yardBuilding;
    ctx.fillRect(x0, y0, b.w, b.h);
    // Roof sheets run across the short side.
    ctx.strokeStyle = theme.yardBuildingRoof;
    ctx.lineWidth = 0.08;
    ctx.beginPath();
    if (b.w >= b.h) {
      for (let x = x0 + 2; x < -x0; x += 2) {
        ctx.moveTo(x, y0);
        ctx.lineTo(x, -y0);
      }
    } else {
      for (let y = y0 + 2; y < -y0; y += 2) {
        ctx.moveTo(x0, y);
        ctx.lineTo(-x0, y);
      }
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    ctx.lineWidth = 0.25;
    ctx.strokeRect(x0, y0, b.w, b.h);
    ctx.restore();
  }

  // Dock doors: a lighter recess at the building face behind each buffered bay.
  for (const bay of yard.bays) {
    if (!bay.buffers) continue;
    ctx.save();
    ctx.translate(bay.x, bay.y);
    ctx.rotate(bay.heading * DEG);
    ctx.fillStyle = theme.yardDockDoor;
    ctx.fillRect(-0.5, -(bay.width - 0.9) / 2, 0.5, bay.width - 0.9);
    ctx.fillStyle = bay.target ? '#2ecc71' : '#ffb000';
    ctx.fillRect(-0.12, (bay.width - 0.9) / 2 - 0.25, 0.12, 0.25);
    ctx.restore();
  }

  for (const bay of yard.bays) drawBay(ctx, bay);
  if (detail) ctx.drawImage(detail.wear, 0, 0, yard.width, yard.height);
}
