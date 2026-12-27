/**
 * Procedural top-down art for the tractor unit and its trailer (curtainsider,
 * fridge or low loader), or a rigid with its box body.
 * Everything is drawn in metres in the vehicle's own body frame
 * (+x forwards, +y to the vehicle's right).
 */
import { DEFAULT_VEHICLE, type BodyStyle, type TrailerSpec, type VehicleSpec } from '../config/vehicle.ts';
import { BRAND, brandLogo } from '../config/brand.ts';
import { theme } from '../config/theme.ts';
import { obbCorners, type OBB } from '../physics/geometry.ts';
import type { Artic } from '../physics/artic.ts';

/** Body-frame landmarks of a trailer (or rigid body), relative to its kingpin. */
function trailerDims(T: TrailerSpec) {
  return { T_REAR: -(T.length - T.kingpinSetback), T_FRONT: T.kingpinSetback, THW: T.width / 2 };
}

const BOX_SIDE = '#eceef0';
const BOX_ROOF = '#dde1e5';
const DECK_STEEL = '#3b3f45';
const DECK_TIMBER = '#8a6a48';
const DIGGER = '#f2b705';

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function wheel(ctx: CanvasRenderingContext2D, x: number, y: number, len: number, wid: number, angle = 0): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = '#141414';
  roundRect(ctx, -len / 2, -wid / 2, len, wid, 0.08);
  ctx.fill();
  ctx.fillStyle = '#2c2c2c';
  ctx.fillRect(-len / 2 + 0.12, -wid / 2 + 0.05, len - 0.24, 0.05);
  ctx.restore();
}

function polygon(ctx: CanvasRenderingContext2D, box: OBB): void {
  const c = obbCorners(box);
  ctx.beginPath();
  ctx.moveTo(c[0].x, c[0].y);
  for (let i = 1; i < 4; i++) ctx.lineTo(c[i].x, c[i].y);
  ctx.closePath();
}

/** Soft drop shadows, offset in WORLD space so the "sun" stays put. */
export function drawVehicleShadows(ctx: CanvasRenderingContext2D, artic: Artic): void {
  ctx.save();
  ctx.translate(0.35, 0.5);
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  polygon(ctx, artic.trailerBox);
  ctx.fill();
  polygon(ctx, artic.tractorBox);
  ctx.fill();
  ctx.restore();
}

/** Tractor chassis, wheels and fifth wheel – drawn BEFORE the trailer. */
export function drawTractorChassis(ctx: CanvasRenderingContext2D, artic: Artic): void {
  ctx.save();
  ctx.translate(artic.x, artic.y);
  ctx.rotate(artic.heading);
  const TRACTOR = artic.spec.tractor;
  const L = TRACTOR.wheelbase;
  const CAB_REAR = L + TRACTOR.frontOverhang - TRACTOR.cabLength;

  // Rear twin wheels.
  const tw = TRACTOR.track / 2;
  for (const s of [-1, 1]) wheel(ctx, 0, s * tw, TRACTOR.wheelDiameter, 0.6);

  // Front wheels with Ackermann geometry (inner wheel turns more).
  const d = artic.steer;
  let inner = d;
  let outer = d;
  if (Math.abs(d) > 1e-4) {
    const r = L / Math.tan(Math.abs(d));
    inner = Math.sign(d) * Math.atan(L / (r - tw));
    outer = Math.sign(d) * Math.atan(L / (r + tw));
  }
  // Turning right (d > 0): the right-hand (+y) wheel is the inner one.
  wheel(ctx, L, tw, TRACTOR.wheelDiameter, TRACTOR.wheelWidth, d > 0 ? inner : outer);
  wheel(ctx, L, -tw, TRACTOR.wheelDiameter, TRACTOR.wheelWidth, d > 0 ? outer : inner);

  // A rigid's chassis is hidden under its body; just the rails show at tight angles.
  if (artic.rigid) {
    ctx.fillStyle = '#26282b';
    ctx.fillRect(-TRACTOR.rearOverhang, -0.45, CAB_REAR + TRACTOR.rearOverhang + 0.2, 0.9);
    ctx.restore();
    return;
  }

  // Chassis rails.
  ctx.fillStyle = '#26282b';
  ctx.fillRect(-TRACTOR.rearOverhang, -0.45, CAB_REAR - -TRACTOR.rearOverhang + 0.2, 0.9);

  // Rear wings.
  ctx.fillStyle = '#34373b';
  for (const s of [-1, 1]) ctx.fillRect(-0.62, s > 0 ? 0.45 : -1.28, 1.24, 0.83);

  // Fuel tank (nearside) and battery/AdBlue box (offside).
  ctx.fillStyle = '#b9bec4';
  roundRect(ctx, 1.1, -1.18, 1.5, 0.66, 0.25);
  ctx.fill();
  ctx.fillStyle = '#3a3e44';
  ctx.fillRect(1.2, 0.52, 1.0, 0.62);

  // Catwalk behind the cab.
  ctx.fillStyle = '#5a5f66';
  ctx.fillRect(CAB_REAR - 0.7, -0.9, 0.7, 1.8);

  // Fifth wheel coupling plate.
  ctx.fillStyle = '#1b1c1e';
  ctx.beginPath();
  ctx.arc(TRACTOR.fifthWheelAhead, 0, 0.72, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#3d4046';
  ctx.fillRect(TRACTOR.fifthWheelAhead - 0.8, -0.12, 0.8, 0.24);

  // Rear marker lights on the chassis.
  ctx.fillStyle = '#8a1010';
  ctx.fillRect(-TRACTOR.rearOverhang, -1.0, 0.1, 0.3);
  ctx.fillRect(-TRACTOR.rearOverhang, 0.7, 0.1, 0.3);

  ctx.restore();
}

/** The cab – drawn AFTER the trailer so it sits on top at tight angles. */
export function drawCab(ctx: CanvasRenderingContext2D, artic: Artic): void {
  ctx.save();
  ctx.translate(artic.x, artic.y);
  ctx.rotate(artic.heading);
  const TRACTOR = artic.spec.tractor;
  const CAB_FRONT = TRACTOR.wheelbase + TRACTOR.frontOverhang;
  const CAB_REAR = CAB_FRONT - TRACTOR.cabLength;
  const HW = TRACTOR.width / 2;

  // Mirror arms and heads (both sides; a UK truck has class II + IV each side).
  const mx = CAB_FRONT - 0.45;
  for (const s of [-1, 1]) {
    ctx.fillStyle = '#1d1f22';
    ctx.fillRect(mx - 0.04, s > 0 ? HW : -HW - TRACTOR.mirrorReach, 0.08, TRACTOR.mirrorReach);
    roundRect(ctx, mx - 0.2, s > 0 ? HW + TRACTOR.mirrorReach - 0.14 : -HW - TRACTOR.mirrorReach, 0.34, 0.14, 0.04);
    ctx.fill();
  }

  // Cab shell.
  ctx.fillStyle = theme.cabColour;
  roundRect(ctx, CAB_REAR, -HW, TRACTOR.cabLength, TRACTOR.width, 0.28);
  ctx.fill();

  // Roof panel with air deflector at the front.
  ctx.fillStyle = theme.cabRoof;
  roundRect(ctx, CAB_REAR + 0.12, -HW + 0.14, TRACTOR.cabLength - 0.5, TRACTOR.width - 0.28, 0.2);
  ctx.fill();
  const g = ctx.createLinearGradient(CAB_FRONT - 1.1, 0, CAB_FRONT - 0.35, 0);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(1, 'rgba(255,255,255,0.22)');
  ctx.fillStyle = g;
  roundRect(ctx, CAB_FRONT - 1.1, -HW + 0.25, 0.75, TRACTOR.width - 0.5, 0.2);
  ctx.fill();

  // Roof hatch.
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(CAB_REAR + 0.7, -0.35, 0.6, 0.7);

  // Windscreen / sun-visor line and bumper.
  ctx.fillStyle = '#1e2b38';
  ctx.fillRect(CAB_FRONT - 0.3, -HW + 0.12, 0.16, TRACTOR.width - 0.24);
  ctx.fillStyle = '#111';
  ctx.fillRect(CAB_FRONT - 0.1, -HW + 0.05, 0.1, TRACTOR.width - 0.1);

  // Headlights and indicators.
  ctx.fillStyle = '#fff6d0';
  ctx.fillRect(CAB_FRONT - 0.08, -HW + 0.12, 0.08, 0.4);
  ctx.fillRect(CAB_FRONT - 0.08, HW - 0.52, 0.08, 0.4);
  ctx.fillStyle = '#ffa000';
  ctx.fillRect(CAB_FRONT - 0.2, -HW, 0.14, 0.08);
  ctx.fillRect(CAB_FRONT - 0.2, HW - 0.08, 0.14, 0.08);

  ctx.restore();
}

export interface TrailerLook {
  reversing?: boolean;
  braking?: boolean;
  /** Standing on its landing legs (uncoupled): legs shown, no lights. */
  parked?: boolean;
  curtain?: string;
  /** Logo painted on the roof (the player's trailer only). */
  roofLogo?: HTMLImageElement | null;
  /** Default: a curtainsider. */
  spec?: VehicleSpec;
}

export function drawTrailer(ctx: CanvasRenderingContext2D, artic: Artic): void {
  const h = artic.kingpin;
  drawTrailerAt(ctx, h.x, h.y, artic.trailerHeading, {
    reversing: artic.coupled && artic.gear === 'R' && !artic.jackknifed,
    braking: artic.coupled && (artic.braking || artic.handbrake),
    parked: !artic.coupled,
    roofLogo: BRAND.trailerRoofLogo && artic.spec.body !== 'lowloader' ? brandLogo('onLight') : null,
    spec: artic.spec,
  });
}

/** Draw a trailer with its kingpin at (kx, ky), pointing along `heading`. */
export function drawTrailerAt(
  ctx: CanvasRenderingContext2D,
  kx: number,
  ky: number,
  heading: number,
  look: TrailerLook = {},
): void {
  const spec = look.spec ?? DEFAULT_VEHICLE;
  const T = spec.trailer;
  const { T_REAR, THW } = trailerDims(T);
  ctx.save();
  ctx.translate(kx, ky);
  ctx.rotate(heading);

  // Landing legs, wound down while the trailer stands on its own.
  if (look.parked) {
    ctx.fillStyle = '#9aa0a6';
    for (const s of [-1, 1]) ctx.fillRect(-2.5, s * 1.05 - 0.12, 0.24, 0.24);
  }

  // Bogie (mostly hidden under the body; peeks out when viewed tight).
  const tw = T.track / 2;
  for (let i = 0; i < T.axleCount; i++) {
    const ax = -T.kingpinToBogie + (i - (T.axleCount - 1) / 2) * T.axleSpacing;
    for (const s of [-1, 1]) wheel(ctx, ax, s * tw, T.wheelDiameter, T.wheelWidth);
  }

  drawBody(ctx, spec.body, T, look);

  // Rear light clusters: reversing (white) inboard, stop/tail (red) outboard.
  const reversing = !!look.reversing;
  const braking = !!look.braking;
  for (const s of [-1, 1]) {
    ctx.fillStyle = braking ? '#ff2a2a' : '#8e1414';
    ctx.fillRect(T_REAR - 0.04, s > 0 ? THW - 0.42 : -THW + 0.06, 0.08, 0.36);
    ctx.fillStyle = reversing ? '#ffffff' : '#9aa0a6';
    ctx.fillRect(T_REAR - 0.04, s > 0 ? THW - 0.62 : -THW + 0.42, 0.08, 0.2);
  }

  ctx.restore();
}

/** The trailer's (or rigid's) body from above, in the kingpin frame. */
function drawBody(ctx: CanvasRenderingContext2D, style: BodyStyle, T: TrailerSpec, look: TrailerLook): void {
  const { T_REAR, T_FRONT, THW } = trailerDims(T);
  const length = T.length;
  const width = T.width;
  if (style === 'lowloader') {
    drawLowLoader(ctx, T);
    return;
  }
  const box = style !== 'curtain';
  ctx.fillStyle = box ? BOX_SIDE : look.curtain ?? theme.trailerCurtain;
  ctx.fillRect(T_REAR, -THW, length, width);
  ctx.fillStyle = box ? BOX_ROOF : theme.trailerRoof;
  ctx.fillRect(T_REAR + 0.12, -THW + 0.16, length - 0.24, width - 0.32);

  // Roof bows (curtainsider) or roof panel seams (box bodies).
  ctx.strokeStyle = 'rgba(0,0,0,0.09)';
  ctx.lineWidth = 0.05;
  ctx.beginPath();
  for (let x = T_REAR + 0.9; x < T_FRONT - 0.3; x += box ? 1.6 : 1.15) {
    ctx.moveTo(x, -THW + 0.16);
    ctx.lineTo(x, THW - 0.16);
  }
  ctx.stroke();

  if (look.roofLogo) {
    // Centred on the roof, reading along the trailer.
    const h = Math.min(width - 0.7, length * 0.18);
    const w = h * (look.roofLogo.naturalWidth / look.roofLogo.naturalHeight);
    ctx.drawImage(look.roofLogo, (T_REAR + T_FRONT) / 2 - w / 2, -h / 2, w, h);
  }

  // Front bulkhead and rear door frame.
  ctx.fillStyle = box ? '#b9bec4' : '#5b6068';
  ctx.fillRect(T_FRONT - 0.14, -THW, 0.14, width);
  ctx.fillStyle = '#3a3e44';
  ctx.fillRect(T_REAR, -THW, 0.16, width);

  if (style === 'fridge') {
    // Fridge unit on the front wall, with its condenser grille.
    ctx.fillStyle = '#8f959c';
    roundRect(ctx, T_FRONT - 0.75, -0.95, 0.65, 1.9, 0.1);
    ctx.fill();
    ctx.fillStyle = '#41464d';
    for (const y of [-0.55, 0.15]) {
      ctx.beginPath();
      ctx.arc(T_FRONT - 0.42, y + 0.2, 0.26, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** Low loader: gooseneck, timber well deck, rear ramps and a digger on board. */
function drawLowLoader(ctx: CanvasRenderingContext2D, T: TrailerSpec): void {
  const { T_REAR, T_FRONT, THW } = trailerDims(T);
  const neckRear = T_FRONT - 3.2;
  // Outer frame / outriggers.
  ctx.fillStyle = DECK_STEEL;
  ctx.fillRect(T_REAR, -THW, T.length, T.width);
  // Timber deck.
  ctx.fillStyle = DECK_TIMBER;
  ctx.fillRect(T_REAR + 1.6, -THW + 0.12, neckRear - T_REAR - 1.7, T.width - 0.24);
  ctx.strokeStyle = 'rgba(0,0,0,0.22)';
  ctx.lineWidth = 0.04;
  ctx.beginPath();
  for (let y = -THW + 0.32; y < THW - 0.15; y += 0.22) {
    ctx.moveTo(T_REAR + 1.6, y);
    ctx.lineTo(neckRear - 0.1, y);
  }
  ctx.stroke();
  // Gooseneck, raised over the fifth wheel.
  ctx.fillStyle = '#4b5058';
  roundRect(ctx, neckRear, -THW, T_FRONT - neckRear, T.width, 0.15);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(neckRear, -THW, 0.18, T.width);
  // Hazard chevrons on the rear and the folded ramps.
  ctx.fillStyle = '#2f3237';
  for (const s of [-1, 1]) ctx.fillRect(T_REAR + 0.05, s > 0 ? 0.25 : -1.15, 1.45, 0.9);
  ctx.fillStyle = '#d23a2a';
  ctx.fillRect(T_REAR, -THW, 0.12, T.width);
  ctx.fillStyle = '#f2c200';
  for (let y = -THW + 0.2; y < THW; y += 0.5) ctx.fillRect(T_REAR, y, 0.12, 0.25);
  // Chains / lashing points.
  ctx.fillStyle = '#c9ced4';
  for (let x = T_REAR + 2; x < neckRear; x += 1.5) for (const s of [-1, 1]) ctx.fillRect(x, s * (THW - 0.08) - 0.04, 0.12, 0.08);
  drawDigger(ctx, (T_REAR + neckRear) / 2 + 0.3);
}

/** A small tracked excavator from above, facing the trailer's rear, arm folded. */
function drawDigger(ctx: CanvasRenderingContext2D, cx: number): void {
  ctx.save();
  ctx.translate(cx, 0);
  // Tracks.
  ctx.fillStyle = '#1b1c1e';
  for (const s of [-1, 1]) {
    roundRect(ctx, -1.7, s > 0 ? 0.55 : -1.15, 3.4, 0.6, 0.25);
    ctx.fill();
  }
  // Upper house and counterweight.
  ctx.fillStyle = DIGGER;
  roundRect(ctx, -0.6, -1.05, 2.3, 2.1, 0.35);
  ctx.fill();
  ctx.fillStyle = '#2a2d31';
  roundRect(ctx, 1.25, -1.0, 0.5, 2.0, 0.25);
  ctx.fill();
  // Cab (glass roof) on the left.
  ctx.fillStyle = '#26313c';
  roundRect(ctx, -0.45, -0.95, 1.05, 0.9, 0.12);
  ctx.fill();
  // Boom and dipper, folded back along the deck towards the rear.
  ctx.fillStyle = DIGGER;
  roundRect(ctx, -3.6, 0.05, 3.4, 0.42, 0.12);
  ctx.fill();
  ctx.fillStyle = '#d9a200';
  roundRect(ctx, -3.9, -0.05, 0.6, 0.62, 0.1);
  ctx.fill();
  ctx.fillStyle = '#3a3e44';
  ctx.fillRect(-3.95, 0.02, 0.1, 0.48);
  ctx.restore();
}

/** Additive glows for reversing / brake lights (subtle by day, key at night). */
export function drawLightGlows(ctx: CanvasRenderingContext2D, artic: Artic, strength = 0.35): void {
  if (!artic.coupled) return;
  const { T_REAR, THW } = trailerDims(artic.spec.trailer);
  const reversing = artic.gear === 'R' && !artic.jackknifed;
  const braking = artic.braking || artic.handbrake;
  if (!reversing && !braking) return;
  const h = artic.kingpin;
  ctx.save();
  ctx.translate(h.x, h.y);
  ctx.rotate(artic.trailerHeading);
  ctx.globalCompositeOperation = 'lighter';
  if (reversing) {
    const g = ctx.createRadialGradient(T_REAR, 0, 0.2, T_REAR, 0, 7);
    g.addColorStop(0, `rgba(255,255,240,${0.55 * strength})`);
    g.addColorStop(1, 'rgba(255,255,240,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(T_REAR, -THW);
    ctx.lineTo(T_REAR - 7, -THW - 3);
    ctx.lineTo(T_REAR - 7, THW + 3);
    ctx.lineTo(T_REAR, THW);
    ctx.closePath();
    ctx.fill();
  }
  if (braking) {
    for (const s of [-1, 1]) {
      const y = s * (THW - 0.24);
      const g = ctx.createRadialGradient(T_REAR, y, 0, T_REAR, y, 1.2);
      g.addColorStop(0, `rgba(255,40,40,${0.7 * strength})`);
      g.addColorStop(1, 'rgba(255,40,40,0)');
      ctx.fillStyle = g;
      ctx.fillRect(T_REAR - 1.2, y - 1.2, 1.4, 2.4);
    }
  }
  ctx.restore();
}

export function drawArtic(ctx: CanvasRenderingContext2D, artic: Artic): void {
  drawVehicleShadows(ctx, artic);
  drawTractorChassis(ctx, artic);
  drawTrailer(ctx, artic);
  drawCab(ctx, artic);
  drawLightGlows(ctx, artic);
  if (!artic.coupled) drawKingpinMark(ctx, artic);
}

/** Uncoupled: a small marker on the trailer roof over the kingpin, so you can see what you're aiming for. */
function drawKingpinMark(ctx: CanvasRenderingContext2D, artic: Artic): void {
  const k = artic.kingpin;
  ctx.save();
  ctx.translate(k.x, k.y);
  ctx.rotate(artic.trailerHeading);
  ctx.strokeStyle = theme.brandSecondary;
  ctx.lineWidth = 0.12;
  ctx.beginPath();
  ctx.arc(0, 0, 0.42, 0, Math.PI * 2);
  ctx.moveTo(-0.7, 0);
  ctx.lineTo(0.7, 0);
  ctx.moveTo(0, -0.7);
  ctx.lineTo(0, 0.7);
  ctx.stroke();
  ctx.restore();
}
