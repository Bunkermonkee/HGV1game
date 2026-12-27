/**
 * The cab's instrument cluster in first person: rev counter, speedometer,
 * air-pressure and fuel gauges, a centre screen and warning lamps, drawn on
 * a canvas that the tractor model's `dash_screen` face shows.
 *
 * Speed, gear, handbrake, brakes and the trailer come straight from the
 * truck. Revs and air pressure are simulated for show: revs rise with load,
 * every brake application uses some air and the compressor builds it back.
 * None of it feeds back into the physics.
 */
import { SPEED } from '../config/vehicle.ts';
import { theme } from '../config/theme.ts';
import { MPH_TO_MS } from '../core/math.ts';
import type { Gear } from '../physics/artic.ts';

export interface ClusterInput {
  dt: number;
  /** Signed speed, m/s. */
  speed: number;
  gear: Gear;
  /** -1, 0 or 1: the pedal being pressed. */
  throttle: number;
  handbrake: boolean;
  braking: boolean;
  coupled: boolean;
  /** A pick-up level (the trailer lamp means "not coupled yet"). */
  pickUp: boolean;
  night: boolean;
}

const W = 1024;
const H = 512;
const REDRAW = 1 / 30;
const START = Math.PI * 0.75; // dials sweep 270° from bottom-left
const SWEEP = Math.PI * 1.5;
const AIR_FULL = 9.2; // bar, compressor cut-out
const AIR_WARN = 6.5;

export class Cluster {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private rpm = 600;
  private mph = 0;
  /** Two brake circuits. */
  private air = [7.4, 7.1];
  private wasBraking = false;
  private wasHandbrake = true;
  private trip = 0;
  private sinceDraw = REDRAW;
  private t = 0;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    this.ctx = this.canvas.getContext('2d')!;
  }

  /** A new run: trip back to zero, air back to its starting pressure. */
  reset(): void {
    this.trip = 0;
    this.air = [7.4, 7.1];
    this.wasHandbrake = true;
  }

  /** Advance the needles; returns true when the canvas was redrawn (upload it). */
  update(i: ClusterInput): boolean {
    const dt = Math.min(i.dt, 0.1);
    this.t += dt;
    const vmax = (i.gear === 'R' ? SPEED.maxReverseMph : SPEED.maxForwardMph) * MPH_TO_MS;
    const load = Math.min(1, Math.abs(i.speed) / vmax);
    const pulling = i.throttle !== 0 && !i.handbrake && !i.braking;
    const target = 600 + 950 * load + (pulling ? 320 : 0) + Math.sin(this.t * 7) * 8;
    this.rpm += (target - this.rpm) * Math.min(1, dt * 3.5);
    this.mph += (Math.abs(i.speed) / MPH_TO_MS - this.mph) * Math.min(1, dt * 8);
    this.trip += Math.abs(i.speed) * dt;

    // Air: each brake application and handbrake release uses some, the
    // compressor builds it back up.
    if (i.braking && !this.wasBraking) this.air = this.air.map((a) => a - 0.28);
    if (!i.handbrake && this.wasHandbrake) this.air[1] -= 0.45;
    this.wasBraking = i.braking;
    this.wasHandbrake = i.handbrake;
    const fill = 0.12 + 0.1 * (this.rpm / 1500);
    this.air = this.air.map((a) => Math.min(AIR_FULL, Math.max(4.5, a + fill * dt - (i.braking ? 0.04 * dt : 0))));

    this.sinceDraw += dt;
    if (this.sinceDraw < REDRAW) return false;
    this.sinceDraw = 0;
    this.draw(i);
    return true;
  }

  private draw(i: ClusterInput): void {
    const c = this.ctx;
    c.save();
    c.fillStyle = '#07080a';
    c.fillRect(0, 0, W, H);
    const glow = c.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, W * 0.6);
    glow.addColorStop(0, '#15181d');
    glow.addColorStop(1, '#07080a');
    c.fillStyle = glow;
    c.fillRect(0, 0, W, H);

    // Rev counter (×100 r/min) and speedometer.
    dial(c, 220, 262, 196, { max: 25, major: 5, minor: 1, value: this.rpm / 100, unit: '×100 r/min', bands: [[10, 15, '#2fae5a'], [21, 25, '#d23a2a']] });
    dial(c, 804, 262, 196, { max: 60, major: 10, minor: 2, value: this.mph, unit: 'mph' });

    // Centre screen.
    const sx = 412;
    const sw = 200;
    roundRect(c, sx, 44, sw, 270, 18);
    c.fillStyle = '#0d1824';
    c.fill();
    c.lineWidth = 3;
    c.strokeStyle = '#26384a';
    c.stroke();
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const gearCol = i.gear === 'R' ? '#ffb020' : i.gear === 'D' ? '#5fe08a' : '#e8edf2';
    c.fillStyle = gearCol;
    c.font = `800 120px ${theme.uiFont}`;
    c.fillText(i.gear, W / 2, 128);
    c.fillStyle = '#e8edf2';
    c.font = `700 40px ${theme.uiFont}`;
    c.fillText(`${this.mph.toFixed(1)} mph`, W / 2, 220);
    c.fillStyle = '#8fa3b5';
    c.font = `600 24px ${theme.uiFont}`;
    const now = new Date();
    c.fillText(`${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`, W / 2, 268);
    c.font = `600 20px ${theme.uiFont}`;
    c.fillText(`Trip ${Math.round(this.trip)} m`, W / 2, 296);

    // Air pressure (two circuits) in the rev counter, fuel in the speedometer.
    small(c, 220, 392, 46, 0, 10, [
      [this.air[0], '#e0463a'],
      [this.air[1], '#4cc46e'],
    ], 'bar', [0, 5, 10]);
    small(c, 804, 392, 46, 0, 1, [[0.72, '#f2f4f6']], 'fuel', ['E', '½', 'F']);

    // Warning lamps across the top, dark until lit.
    const lowAir = Math.min(...this.air) < AIR_WARN;
    const lamps: [Lamp, boolean][] = [
      ['handbrake', i.handbrake],
      ['brake', lowAir],
      ['lights', i.night],
      ['trailer', i.pickUp && !i.coupled],
    ];
    lamps.forEach(([kind, on], k) => lamp(c, 448 + k * 42, 18, kind, on));
    c.restore();
  }
}

// ---- Drawing helpers ------------------------------------------------------------------

interface DialSpec {
  max: number;
  major: number;
  minor: number;
  value: number;
  unit: string;
  bands?: [number, number, string][];
}

function angleOf(v: number, max: number): number {
  return START + (Math.min(Math.max(v, 0), max * 1.02) / max) * SWEEP;
}

function dial(c: CanvasRenderingContext2D, x: number, y: number, r: number, d: DialSpec): void {
  // Bezel and face.
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fillStyle = '#0b0d10';
  c.fill();
  c.lineWidth = 6;
  c.strokeStyle = '#3a3f46';
  c.stroke();
  for (const [a, b, col] of d.bands ?? []) {
    c.beginPath();
    c.arc(x, y, r - 22, angleOf(a, d.max), angleOf(b, d.max));
    c.lineWidth = 10;
    c.strokeStyle = col;
    c.stroke();
  }
  // Ticks and numbers.
  c.strokeStyle = '#e8edf2';
  c.fillStyle = '#e8edf2';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = `700 30px ${theme.uiFont}`;
  for (let v = 0; v <= d.max + 1e-6; v += d.minor) {
    const a = angleOf(v, d.max);
    const isMajor = Math.abs(v / d.major - Math.round(v / d.major)) < 1e-6;
    const r0 = r - (isMajor ? 40 : 30);
    c.lineWidth = isMajor ? 5 : 2.5;
    c.beginPath();
    c.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0);
    c.lineTo(x + Math.cos(a) * (r - 14), y + Math.sin(a) * (r - 14));
    c.stroke();
    if (isMajor) c.fillText(String(Math.round(v)), x + Math.cos(a) * (r - 68), y + Math.sin(a) * (r - 68));
  }
  c.fillStyle = '#8fa3b5';
  c.font = `600 22px ${theme.uiFont}`;
  c.fillText(d.unit, x, y - r * 0.34);
  needle(c, x, y, r - 30, angleOf(d.value, d.max), '#ff5a1f', 7);
}

function small(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  min: number,
  max: number,
  needles: [number, string][],
  unit: string,
  labels: (string | number)[],
): void {
  const a0 = Math.PI * 1.1;
  const a1 = Math.PI * 1.9;
  const at = (v: number) => a0 + ((Math.min(Math.max(v, min), max) - min) / (max - min)) * (a1 - a0);
  c.beginPath();
  c.arc(x, y, r, a0 - 0.15, a1 + 0.15);
  c.lineWidth = 4;
  c.strokeStyle = '#3a3f46';
  c.stroke();
  c.fillStyle = '#c9d2db';
  c.font = `600 18px ${theme.uiFont}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  labels.forEach((l, k) => {
    const a = a0 + (k / (labels.length - 1)) * (a1 - a0);
    c.fillText(String(l), x + Math.cos(a) * (r + 18), y + Math.sin(a) * (r + 18));
  });
  c.fillStyle = '#8fa3b5';
  c.fillText(unit, x, y + 14);
  for (const [v, col] of needles) needle(c, x, y, r - 6, at(v), col, 4);
}

function needle(c: CanvasRenderingContext2D, x: number, y: number, len: number, a: number, col: string, w: number): void {
  c.save();
  c.shadowColor = col;
  c.shadowBlur = 10;
  c.strokeStyle = col;
  c.lineWidth = w;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(x - Math.cos(a) * len * 0.12, y - Math.sin(a) * len * 0.12);
  c.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
  c.stroke();
  c.restore();
  c.beginPath();
  c.arc(x, y, w * 2.4, 0, Math.PI * 2);
  c.fillStyle = '#20242a';
  c.fill();
}

type Lamp = 'handbrake' | 'brake' | 'lights' | 'trailer';

/** A tell-tale lamp, 34 px square, top-left at (x, y). */
function lamp(c: CanvasRenderingContext2D, x: number, y: number, kind: Lamp, on: boolean): void {
  const lit = { handbrake: '#ff3b2f', brake: '#ff3b2f', lights: '#3fdc6a', trailer: '#ffb020' }[kind];
  const col = on ? lit : '#24282e';
  const cx = x + 17;
  const cy = y + 17;
  c.save();
  c.strokeStyle = col;
  c.fillStyle = col;
  c.lineWidth = 3;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  if (on) {
    c.shadowColor = lit;
    c.shadowBlur = 12;
  }
  switch (kind) {
    case 'handbrake':
    case 'brake':
      c.beginPath();
      c.arc(cx, cy, 11, 0, Math.PI * 2);
      c.stroke();
      for (const s of [-1, 1]) {
        c.beginPath();
        c.arc(cx, cy, 16, s > 0 ? -0.7 : Math.PI - 0.7, s > 0 ? 0.7 : Math.PI + 0.7);
        c.stroke();
      }
      c.font = `800 15px ${theme.uiFont}`;
      c.fillText(kind === 'handbrake' ? 'P' : '!', cx, cy + 1);
      break;
    case 'lights':
      c.beginPath();
      c.arc(cx - 2, cy, 9, Math.PI * 0.5, Math.PI * 1.5, true);
      c.closePath();
      c.stroke();
      for (const dy of [-6, 0, 6]) {
        c.beginPath();
        c.moveTo(cx + 10, cy + dy);
        c.lineTo(cx + 17, cy + dy + 3);
        c.stroke();
      }
      break;
    case 'trailer':
      c.strokeRect(x + 3, y + 9, 26, 13);
      c.beginPath();
      c.arc(x + 10, y + 26, 3.5, 0, Math.PI * 2);
      c.arc(x + 22, y + 26, 3.5, 0, Math.PI * 2);
      c.fill();
      break;
  }
  c.restore();
}

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
}
