/**
 * ALL vehicle tuning lives here. Every distance is in metres, every angle in
 * degrees, every speed in mph (converted internally), unless noted.
 *
 * Reference vehicle: UK right-hand-drive 4x2 tractor unit coupled to a
 * 13.6 m tri-axle curtainsider.
 */

/** World-to-screen scale before camera zoom: 1 metre = this many CSS pixels. */
export const PIXELS_PER_METRE = 10;

export interface TractorSpec {
  /** Front axle to rear (drive) axle. */
  wheelbase: number;
  /** Front axle to front bumper. */
  frontOverhang: number;
  /** Rear axle to the back of the chassis. */
  rearOverhang: number;
  /** Overall body width (cab), mirrors excluded. */
  width: number;
  /** Length of the cab, measured back from the front bumper. */
  cabLength: number;
  /** Fifth wheel (coupling) position AHEAD of the rear axle (rigid: 0, the body is fixed). */
  fifthWheelAhead: number;
  /** Wheel centre-to-centre across an axle. */
  track: number;
  wheelDiameter: number;
  wheelWidth: number;
  /** How far each mirror head sticks out beyond the cab side. */
  mirrorReach: number;
}

/**
 * The trailer, or a rigid's body. Distances along the body are measured from
 * the kingpin; on a rigid the "kingpin" is the rear axle, which the body is
 * bolted over.
 */
export interface TrailerSpec {
  length: number;
  width: number;
  /** Front of the trailer to the kingpin. */
  kingpinSetback: number;
  /**
   * Kingpin to the centre of the bogie. With several axles dragging, the
   * trailer's effective (virtual) rear pivot is the middle of the bogie.
   */
  kingpinToBogie: number;
  /** 0 on a rigid: its wheels belong to the chassis. */
  axleCount: number;
  axleSpacing: number;
  track: number;
  wheelDiameter: number;
  wheelWidth: number;
  /** Roof height, metres above the ground (mirror views, 3D fallback). */
  height: number;
}

export type VehicleId = 'curtainsider' | 'fridge' | 'lowloader' | 'rigid';

/** What drawing / model to use for the trailer or body. */
export type BodyStyle = 'curtain' | 'fridge' | 'lowloader' | 'box';

export interface VehicleSpec {
  id: VehicleId;
  /** 'rigid': one vehicle, the body never articulates. */
  kind: 'artic' | 'rigid';
  /** Shown on the level card and briefing. */
  name: string;
  /** What the HUD and messages call the back half: "trailer" or "body". */
  rear: 'trailer' | 'body';
  body: BodyStyle;
  tractor: TractorSpec;
  trailer: TrailerSpec;
}

export const TRACTOR: TractorSpec = {
  wheelbase: 3.8,
  frontOverhang: 1.45,
  rearOverhang: 0.8,
  width: 2.5,
  cabLength: 2.35,
  fifthWheelAhead: 0.35,
  track: 2.05,
  wheelDiameter: 1.0,
  wheelWidth: 0.32,
  mirrorReach: 0.32,
};

export const TRAILER: TrailerSpec = {
  length: 13.6,
  width: 2.55,
  kingpinSetback: 1.2,
  kingpinToBogie: 7.7,
  axleCount: 3,
  axleSpacing: 1.31,
  track: 2.05,
  wheelDiameter: 0.95,
  wheelWidth: 0.4,
  height: 4.0,
};

/** 18-tonne 4x2 box rigid: the same cab on a 5.0 m wheelbase, a 6.7 m box body over the back axle. */
const RIGID_TRACTOR: TractorSpec = {
  ...TRACTOR,
  wheelbase: 5.0,
  frontOverhang: 1.4,
  rearOverhang: 2.75,
  fifthWheelAhead: 0,
};
const RIGID_BODY_FRONT = RIGID_TRACTOR.wheelbase + RIGID_TRACTOR.frontOverhang - RIGID_TRACTOR.cabLength - 0.1;

export const VEHICLES: Record<VehicleId, VehicleSpec> = {
  curtainsider: {
    id: 'curtainsider',
    kind: 'artic',
    name: 'Artic – 13.6 m curtainsider',
    rear: 'trailer',
    body: 'curtain',
    tractor: TRACTOR,
    trailer: TRAILER,
  },
  fridge: {
    id: 'fridge',
    kind: 'artic',
    name: 'Artic – 13.6 m fridge',
    rear: 'trailer',
    body: 'fridge',
    tractor: TRACTOR,
    // Same box as a curtainsider, but the fridge unit hangs off the front wall.
    trailer: { ...TRAILER, height: 4.1 },
  },
  lowloader: {
    id: 'lowloader',
    kind: 'artic',
    name: 'Artic – low loader',
    rear: 'trailer',
    body: 'lowloader',
    tractor: TRACTOR,
    // Long gooseneck and the bogie well back: it answers the wheel slowly
    // and swings wide. Small wheels keep the deck low.
    trailer: {
      length: 14.6,
      width: 2.55,
      kingpinSetback: 1.4,
      kingpinToBogie: 10.0,
      axleCount: 3,
      axleSpacing: 1.36,
      track: 2.05,
      wheelDiameter: 0.75,
      wheelWidth: 0.3,
      height: 3.4,
    },
  },
  rigid: {
    id: 'rigid',
    kind: 'rigid',
    name: '18-tonne rigid',
    rear: 'body',
    body: 'box',
    tractor: RIGID_TRACTOR,
    trailer: {
      length: RIGID_BODY_FRONT + RIGID_TRACTOR.rearOverhang,
      width: 2.55,
      kingpinSetback: RIGID_BODY_FRONT,
      kingpinToBogie: 0,
      axleCount: 0,
      axleSpacing: 0,
      track: RIGID_TRACTOR.track,
      wheelDiameter: RIGID_TRACTOR.wheelDiameter,
      wheelWidth: RIGID_TRACTOR.wheelWidth,
      height: 3.95,
    },
  },
};

export const DEFAULT_VEHICLE = VEHICLES.curtainsider;

export function vehicleById(id: string | undefined): VehicleSpec {
  if (!id) return DEFAULT_VEHICLE;
  const v = VEHICLES[id as VehicleId];
  if (!v) throw new Error(`Unknown vehicle "${id}"`);
  return v;
}

export const STEERING = {
  /** Road-wheel lock angle (bicycle-model equivalent). */
  maxAngle: 35,
  /** How fast the road wheels can be turned, degrees/second (no snapping). */
  rate: 30,
  /**
   * Self-centring rate when steering is released, degrees/second at full
   * speed. Scaled by road speed – a stationary truck does not self-centre,
   * so drivers can "dry steer" to set the wheel before moving.
   */
  selfCentreForward: 14,
  /** Caster works against you in reverse, so it barely self-centres. */
  selfCentreReverse: 3,
  /** Speed (m/s) at which self-centring reaches the full rate above. */
  selfCentreFullSpeed: 2.0,
  /** Turns of the steering wheel from centre to full lock (HUD wheel only). */
  wheelTurnsToLock: 1.25,
  /** On-screen touch wheel: degrees of drag from centre to full lock (shorter than a real wheel). */
  touchWheelDegreesToLock: 270,
};

export const SPEED = {
  /** Governed maximums. */
  maxForwardMph: 8,
  maxReverseMph: 5,
  /** Acceleration with throttle held, m/s². */
  accel: 0.9,
  /** Service brake when pressing the opposite direction, m/s². */
  brake: 3.0,
  /** Natural slowdown with no pedal pressed (engine braking/rolling), m/s². */
  coastDecel: 0.7,
  /** Deceleration when the handbrake is applied while rolling, m/s². */
  handbrakeDecel: 4.0,
  /** Below this speed (m/s) the truck counts as stopped. */
  stoppedThreshold: 0.03,
};

export const ARTICULATION = {
  /** Hitch angle beyond which the rig is jackknifed – instant fail, but only when reversing. */
  jackknifeAngle: 80,
  /** Physical limit: the cab touches the trailer's front corner. */
  mechanicalStop: 90,
  /** HUD gauge turns amber / red at these angles. */
  warnAngle: 45,
  dangerAngle: 65,
};

// The physics runs at a fixed 120 steps per second (see src/game/replay.ts),
// which makes runs exactly repeatable for replays and leaderboard checks.
