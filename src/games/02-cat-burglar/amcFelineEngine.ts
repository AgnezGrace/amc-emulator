export type Vec2 = {
  x: number;
  y: number;
};

export type LimbId = 'rh' | 'rf' | 'lh' | 'lf';

export type LimbKind = 'hind' | 'fore';

export type LimbPhaseState = 'stance' | 'swing' | 'air';

export type GroundSurfaceSampler = (worldX: number, refY: number) => number;

export const LIMB_ORDER: readonly LimbId[] = ['rh', 'rf', 'lh', 'lf'];

/** Lateral-sequence walk (RH → RF → LH → LF), the default feline walk. */
export const GAIT_PHASE_OFFSETS: Readonly<Record<LimbId, number>> = {
  rh: 0.0,
  rf: 0.25,
  lh: 0.5,
  lf: 0.75,
};

/**
 * Diagonal trot: RH+LF move together, LH+RF move together. Cats switch to this
 * gait at higher speeds. Offsets are chosen so each one is a continuous
 * interpolation of the walk offsets (lf 0.75 → 1.0 ≡ 0.0), so blending between
 * the two gaits never makes a limb's phase jump.
 */
export const TROT_PHASE_OFFSETS: Readonly<Record<LimbId, number>> = {
  rh: 0.0,
  rf: 0.5,
  lh: 0.5,
  lf: 1.0,
};

export const DEFAULT_STANCE_RATIO = 0.68;
export const TROT_STANCE_RATIO = 0.46;

/** Horizontal speed (px/s) band where the walk blends into a trot. */
export const TROT_BLEND_START_SPEED = 92;
export const TROT_BLEND_FULL_SPEED = 136;

export const FELINE_ANATOMY = {
  // Real cats have a long, flexible trunk (shoulder → hip ≈ 1.4× shoulder height).
  shoulderOffsetX: 11.6,
  pelvisOffsetX: -11.4,
  standingBodyHeight: 16.0,
  // Hindquarters ride slightly higher than the withers.
  rumpLift: 0.9,
  sneakBodyHeight: 11.2,
  crouchBodyHeight: 9.2,
  // Forelimb: humerus, radius/ulna, metacarpus. Kept nearly columnar under the chest when standing.
  foreUpperLen: 7.8,
  foreLowerLen: 8.0,
  forePawLen: 2.6,
  // Hindlimb: femur, tibia, metatarsus. Longer than the forelimb (digitigrade Z-leg).
  hindFemurLen: 8.2,
  hindTibiaLen: 8.6,
  hindMetatarsusLen: 5.8,
  // Stride lengths are tuned so legs sweep roughly ±25° from vertical, like a real cat.
  strideLength: 30.0,
  sneakStrideLength: 24.0,
  trotStrideLength: 44.0,
  swingLiftHeight: 3.8,
  sneakLiftHeight: 2.4,
  trotLiftHeight: 5.0,
  tailSegmentCount: 8,
  tailSegmentLen: 3.7,
  neckLen: 5.4,
} as const;

export type FelineCoatPalette = {
  base: string;
  mid: string;
  dark: string;
  stripe: string;
  cream: string;
  ink: string;
  innerEar: string;
  nose: string;
  eyeIris: string;
  eyeAlert: string;
  rimLight: string;
  farUpper: string;
  farLower: string;
  farPaw: string;
};

export type FelineBodyPlan = {
  build: 'slender' | 'ordinary' | 'stocky';
  torsoRadii: {
    pelvis: number;
    lumbar: number;
    midSpine: number;
    thorax: number;
    shoulders: number;
    neck: number;
  };
  chestRuff: number;
  earSize: number;
  earRoundness: number;
  earTufted: boolean;
  tailThickness: number;
  coat: FelineCoatPalette;
};

export function createDefaultFelineBodyPlan(): FelineBodyPlan {
  return {
    build: 'ordinary',
    torsoRadii: {
      pelvis: 5.2,
      lumbar: 4.5,
      midSpine: 4.9,
      thorax: 5.9,
      shoulders: 5.5,
      neck: 3.9,
    },
    chestRuff: 1.2,
    earSize: 5.2,
    earRoundness: 0.3,
    earTufted: false,
    tailThickness: 3.3,
    coat: {
      base: '#FB923C',
      mid: '#EA580C',
      dark: '#C2410C',
      stripe: '#9A3412',
      cream: '#FEF3C7',
      ink: '#29150C',
      innerEar: '#FBCFE8',
      nose: '#F43F5E',
      eyeIris: '#FDE047',
      eyeAlert: '#FEF08A',
      rimLight: 'rgba(254, 243, 199, 0.54)',
      farUpper: '#9A3412',
      farLower: '#B43C0A',
      farPaw: '#FDBA74',
    },
  };
}

export type FelineKinematicInput = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  grounded: boolean;
  sneaking: boolean;
  crouching: boolean;
  startled: boolean;
  carriedWeight: number;
  sampleGroundY?: GroundSurfaceSampler;
};

export type SpineSegment = {
  id: 'pelvis' | 'lumbar' | 'midSpine' | 'thorax' | 'shoulders' | 'neckBase' | 'head';
  x: number;
  y: number;
  angle: number;
  radius: number;
};

export type LimbRuntime = {
  id: LimbId;
  kind: LimbKind;
  side: 'right' | 'left';
  phaseOffset: number;
  localPhase: number;
  state: LimbPhaseState;
  stanceProgress: number;
  swingProgress: number;
  plantedWorld: Vec2;
  swingStart: Vec2;
  swingTarget: Vec2;
  airLocal: Vec2;
  pawWorld: Vec2;
  socketWorld: Vec2;
  midJointWorld: Vec2;
  distalJointWorld: Vec2;
  upperLen: number;
  lowerLen: number;
  pawLen: number;
  settling: boolean;
  settleTimer: number;
};

export type FelineSkeletonPose = {
  facing: 1 | -1;
  walkBlend: number;
  sneakBlend: number;
  crouchBlend: number;
  airBlend: number;
  /** 0 = lateral-sequence walk, 1 = diagonal trot. */
  trotBlend: number;
  masterPhase: number;
  stanceRatio: number;
  bodyCenter: Vec2;
  pelvis: Vec2;
  lumbar: Vec2;
  midSpine: Vec2;
  thorax: Vec2;
  shoulders: Vec2;
  neckBase: Vec2;
  head: Vec2;
  headPitch: number;
  lungePitch: number;
  spineArch: number;
  breathe: number;
  earTwitch: number;
  landingCompression: number;
  accelLean: number;
  spineChain: SpineSegment[];
  bodySilhouette: Vec2[];
  tail: Vec2[];
  limbs: Record<LimbId, LimbRuntime>;
  bodyPlan: FelineBodyPlan;
};

export type FelineLocomotionState = {
  initialized: boolean;
  masterPhase: number;
  stanceRatio: number;
  walkBlend: number;
  sneakBlend: number;
  crouchBlend: number;
  airBlend: number;
  trotBlend: number;
  smoothedSpeed: number;
  airTime: number;
  lungePitch: number;
  travelDir: 1 | -1;
  prevX: number;
  prevY: number;
  prevVx: number;
  prevGrounded: boolean;
  time: number;
  tailTime: number;
  stabilizedHeadOffsetY: number;
  headPitch: number;
  shoulderBob: number;
  pelvisBob: number;
  landingCompression: number;
  landingVel: number;
  accelLean: number;
  spineChain: SpineSegment[];
  tailNodes: Vec2[];
  tailPrevNodes: Vec2[];
  limbs: Record<LimbId, LimbRuntime>;
  bodyPlan: FelineBodyPlan;
  pose: FelineSkeletonPose;
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function wrap01(v: number): number {
  const r = v % 1;
  return r < 0 ? r + 1 : r;
}

function smootherStep(u: number): number {
  const t = clamp(u, 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

export function smoothClosedChaikin(points: readonly Vec2[], passes = 2): Vec2[] {
  if (points.length < 3) {
    return points.map((p) => ({ x: p.x, y: p.y }));
  }
  let current: Vec2[] = points.map((p) => ({ x: p.x, y: p.y }));
  for (let pass = 0; pass < passes; pass += 1) {
    const next: Vec2[] = [];
    for (let i = 0; i < current.length; i += 1) {
      const a = current[i];
      const b = current[(i + 1) % current.length];
      next.push(
        { x: a.x * 0.72 + b.x * 0.28, y: a.y * 0.72 + b.y * 0.28 },
        { x: a.x * 0.28 + b.x * 0.72, y: a.y * 0.28 + b.y * 0.72 }
      );
    }
    current = next;
  }
  return current;
}

export function buildFelineEarGeometry(
  inner: Vec2,
  tip: Vec2,
  outer: Vec2,
  roundness = 0.24
): { boundary: Vec2[]; interiorStrokes: [Vec2, Vec2][]; apex: Vec2 } {
  const mix = (a: Vec2, b: Vec2, t: number): Vec2 => ({
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
  });
  const quad = (a: Vec2, ctrl: Vec2, b: Vec2, steps: number, includeStart: boolean): Vec2[] => {
    const pts: Vec2[] = [];
    for (let i = includeStart ? 0 : 1; i <= steps; i += 1) {
      const t = i / steps;
      const u = 1 - t;
      pts.push({
        x: u * u * a.x + 2 * u * t * ctrl.x + t * t * b.x,
        y: u * u * a.y + 2 * u * t * ctrl.y + t * t * b.y,
      });
    }
    return pts;
  };

  const r = clamp(roundness, 0, 1);
  const base = mix(inner, outer, 0.5);
  const apex = mix(tip, base, r * 0.12);
  const shoulder = 0.12 + r * 0.1;
  const leftTop = mix(apex, inner, shoulder);
  const rightTop = mix(apex, outer, shoulder);
  const leftCtrl = mix(inner, leftTop, 0.46);
  const rightCtrl = mix(rightTop, outer, 0.54);

  const boundary: Vec2[] = [
    ...quad(inner, leftCtrl, leftTop, 4, true),
    ...quad(leftTop, apex, rightTop, 4, false),
    ...quad(rightTop, rightCtrl, outer, 4, false),
  ];

  const interiorStrokes: [Vec2, Vec2][] = [
    [mix(base, inner, 0.26), mix(base, apex, 0.62)],
    [base, mix(base, apex, 0.74)],
    [mix(base, outer, 0.26), mix(base, apex, 0.58)],
  ];

  return { boundary, interiorStrokes, apex };
}

export function solveTwoBoneIK(
  root: Vec2,
  target: Vec2,
  len1: number,
  len2: number,
  bendSign: 1 | -1
): { joint: Vec2; end: Vec2 } {
  const dx = target.x - root.x;
  const dy = target.y - root.y;
  const rawDist = Math.hypot(dx, dy);
  const minDist = Math.abs(len1 - len2) + 0.001;
  const maxDist = len1 + len2 - 0.001;
  const d = clamp(rawDist, minDist, maxDist);
  const baseAngle = rawDist > 1e-6 ? Math.atan2(dy, dx) : Math.PI * 0.5;
  const cosAlpha = clamp((len1 * len1 + d * d - len2 * len2) / (2 * len1 * d), -1, 1);
  const alpha = Math.acos(cosAlpha);
  const jointAngle = baseAngle + bendSign * alpha;

  const joint: Vec2 = {
    x: root.x + Math.cos(jointAngle) * len1,
    y: root.y + Math.sin(jointAngle) * len1,
  };
  const end: Vec2 = {
    x: root.x + Math.cos(baseAngle) * d,
    y: root.y + Math.sin(baseAngle) * d,
  };
  return { joint, end };
}

function solveFollowChainConstraint(
  prev: Vec2,
  curr: Vec2,
  target: Vec2,
  segLen: number,
  blendToTarget: number
): { x: number; y: number; angle: number } {
  const bx = lerp(curr.x, target.x, blendToTarget);
  const by = lerp(curr.y, target.y, blendToTarget);
  const dx = prev.x - bx;
  const dy = prev.y - by;
  const dist = Math.hypot(dx, dy);
  const angle = dist > 1e-5 ? Math.atan2(dy, dx) : 0;
  return {
    x: prev.x - Math.cos(angle) * segLen,
    y: prev.y - Math.sin(angle) * segLen,
    angle,
  };
}

export function buildFelineBodySilhouette(
  spineChain: readonly SpineSegment[],
  facing: 1 | -1,
  plan: FelineBodyPlan,
  bellyExtra: number,
  breathe: number
): Vec2[] {
  const torso = spineChain.slice(0, 5);
  if (torso.length < 5) {
    return [];
  }

  const dorsal: Vec2[] = [];
  const ventral: Vec2[] = [];

  for (let i = 0; i < torso.length; i += 1) {
    const seg = torso[i];
    const next = i < torso.length - 1 ? torso[i + 1] : seg;
    const prev = i > 0 ? torso[i - 1] : seg;
    const tx = next.x - prev.x;
    const ty = next.y - prev.y;
    const len = Math.hypot(tx, ty);
    const dirX = len > 1e-5 ? tx / len : facing;
    const dirY = len > 1e-5 ? ty / len : 0;

    let upX = -dirY;
    let upY = dirX;
    if (upY > 0) {
      upX = -upX;
      upY = -upY;
    }

    const breatheExpand = i === 2 || i === 3 ? breathe : breathe * 0.45;
    // Dorsal line: rounded rump, gentle dip behind the withers, slight rise over the shoulder blades.
    const dorsalScale = i === 0 ? 1.0 : i === 1 ? 1.0 : i === 2 ? 0.96 : i === 3 ? 0.94 : 1.0;
    const dorsalRad = seg.radius * dorsalScale + breatheExpand * 0.5;
    // Ventral line: deep keel-shaped chest tapering into a tucked waist, then the flank fold.
    const waistTaper = i === 1 ? 0.8 : i === 2 ? 0.9 : i === 3 ? 1.2 : i === 4 ? 1.12 : 0.96;
    const loadBulge = i === 2 ? bellyExtra : i === 1 || i === 3 ? bellyExtra * 0.62 : 0;
    const ventralRad = seg.radius * waistTaper + loadBulge + breatheExpand;

    dorsal.push({
      x: seg.x + upX * dorsalRad,
      y: seg.y + upY * dorsalRad,
    });
    ventral.push({
      x: seg.x - upX * ventralRad,
      y: seg.y - upY * ventralRad,
    });
  }

  const pelvis = torso[0];
  const shoulders = torso[4];
  const spineDx = shoulders.x - pelvis.x;
  const spineDy = shoulders.y - pelvis.y;
  const spineLen = Math.hypot(spineDx, spineDy);
  const fwdX = spineLen > 1e-5 ? spineDx / spineLen : facing;
  const fwdY = spineLen > 1e-5 ? spineDy / spineLen : 0;

  const rumpCap: Vec2 = {
    x: pelvis.x - fwdX * (pelvis.radius * 1.12),
    y: pelvis.y - fwdY * (pelvis.radius * 1.12) + 0.5,
  };
  const chestCap: Vec2 = {
    x: shoulders.x + fwdX * (shoulders.radius * 1.12 + plan.chestRuff * 0.38),
    y: shoulders.y + fwdY * (shoulders.radius * 1.12 + plan.chestRuff * 0.38) + 0.8,
  };

  const controlRing: Vec2[] = [rumpCap, ...dorsal, chestCap, ...ventral.reverse()];

  return smoothClosedChaikin(controlRing, 2);
}

function computeDistalJointFromPaw(
  paw: Vec2,
  socket: Vec2,
  kind: LimbKind,
  facing: 1 | -1,
  pawLen: number,
  state: LimbPhaseState,
  swingProgress: number,
  stanceProgress: number,
  sneakBlend: number,
  airVy: number
): Vec2 {
  if (state === 'air') {
    const toSocketAngle = Math.atan2(socket.y - paw.y, socket.x - paw.x);
    if (kind === 'fore') {
      const reachBias = airVy < -120 ? -0.18 : airVy > 100 ? -0.22 : -0.45;
      const angle = toSocketAngle + facing * reachBias;
      return {
        x: paw.x + Math.cos(angle) * pawLen,
        y: paw.y + Math.sin(angle) * pawLen,
      };
    }
    const pushBias = airVy < -120 ? 0.22 : airVy > 100 ? -0.52 : -0.42;
    const angle = toSocketAngle + facing * pushBias;
    return {
      x: paw.x + Math.cos(angle) * pawLen,
      y: paw.y + Math.sin(angle) * pawLen,
    };
  }

  if (kind === 'fore') {
    const restAngle = -Math.PI * 0.5 - facing * (0.27 + sneakBlend * 0.12);
    const swingCurl = state === 'swing' ? -facing * Math.sin(swingProgress * Math.PI) * 0.54 : 0;
    const pushTilt = state === 'stance' ? -facing * (stanceProgress - 0.5) * 0.24 : 0;
    const angle = restAngle + swingCurl + pushTilt;
    return {
      x: paw.x + Math.cos(angle) * pawLen,
      y: paw.y + Math.sin(angle) * pawLen,
    };
  }

  const baseBackward = -Math.PI * 0.5 - facing * (0.48 + sneakBlend * 0.18);
  const pushExtension = state === 'stance' ? facing * (stanceProgress - 0.35) * 0.26 : 0;
  const swingFold = state === 'swing' ? -facing * Math.sin(swingProgress * Math.PI) * 0.3 : 0;
  const angle = baseBackward + pushExtension + swingFold;
  return {
    x: paw.x + Math.cos(angle) * pawLen,
    y: paw.y + Math.sin(angle) * pawLen,
  };
}

function solveLimbChain(
  limb: LimbRuntime,
  socket: Vec2,
  desiredPaw: Vec2,
  facing: 1 | -1,
  sneakBlend: number,
  airVy = 0
): void {
  limb.socketWorld = { x: socket.x, y: socket.y };

  const distalTarget = computeDistalJointFromPaw(
    desiredPaw,
    socket,
    limb.kind,
    facing,
    limb.pawLen,
    limb.state,
    limb.swingProgress,
    limb.stanceProgress,
    sneakBlend,
    airVy
  );

  const bendSign: 1 | -1 = limb.kind === 'fore' ? facing : facing === 1 ? -1 : 1;
  const ik = solveTwoBoneIK(socket, distalTarget, limb.upperLen, limb.lowerLen, bendSign);
  limb.midJointWorld = ik.joint;
  limb.distalJointWorld = ik.end;

  const pawVecX = desiredPaw.x - distalTarget.x;
  const pawVecY = desiredPaw.y - distalTarget.y;
  const pawVecLen = Math.hypot(pawVecX, pawVecY);
  if (pawVecLen > 1e-6) {
    limb.pawWorld = {
      x: ik.end.x + (pawVecX / pawVecLen) * limb.pawLen,
      y: ik.end.y + (pawVecY / pawVecLen) * limb.pawLen,
    };
  } else {
    limb.pawWorld = { x: ik.end.x, y: ik.end.y + limb.pawLen };
  }
}

function createLimbRuntime(
  id: LimbId,
  x: number,
  y: number,
  facing: 1 | -1
): LimbRuntime {
  const kind: LimbKind = id === 'rh' || id === 'lh' ? 'hind' : 'fore';
  const side: 'right' | 'left' = id === 'rh' || id === 'rf' ? 'right' : 'left';
  const socketOffsetX =
    (kind === 'fore' ? FELINE_ANATOMY.shoulderOffsetX : FELINE_ANATOMY.pelvisOffsetX) * facing;
  const restOffset = (side === 'right' ? 1.5 : -1.5) * facing;
  const pawX = x + socketOffsetX + restOffset;
  const socket: Vec2 = { x: x + socketOffsetX, y: y - FELINE_ANATOMY.standingBodyHeight };
  const paw: Vec2 = { x: pawX, y };

  const upperLen = kind === 'fore' ? FELINE_ANATOMY.foreUpperLen : FELINE_ANATOMY.hindFemurLen;
  const lowerLen = kind === 'fore' ? FELINE_ANATOMY.foreLowerLen : FELINE_ANATOMY.hindTibiaLen;
  const pawLen = kind === 'fore' ? FELINE_ANATOMY.forePawLen : FELINE_ANATOMY.hindMetatarsusLen;

  const limb: LimbRuntime = {
    id,
    kind,
    side,
    phaseOffset: GAIT_PHASE_OFFSETS[id],
    localPhase: wrap01(-GAIT_PHASE_OFFSETS[id]),
    state: 'stance',
    stanceProgress: 0.5,
    swingProgress: 0,
    plantedWorld: { ...paw },
    swingStart: { ...paw },
    swingTarget: { ...paw },
    airLocal: {
      x: (paw.x - socket.x) * facing,
      y: paw.y - socket.y,
    },
    pawWorld: { ...paw },
    socketWorld: { ...socket },
    midJointWorld: { x: socket.x, y: socket.y + upperLen * 0.5 },
    distalJointWorld: { x: paw.x, y: paw.y - pawLen },
    upperLen,
    lowerLen,
    pawLen,
    settling: false,
    settleTimer: 0,
  };

  solveLimbChain(limb, socket, paw, facing, 0, 0);
  return limb;
}

function createInitialSpineChain(
  pelvis: Vec2,
  shoulders: Vec2,
  neckBase: Vec2,
  head: Vec2,
  facing: 1 | -1,
  plan: FelineBodyPlan
): SpineSegment[] {
  const dirAngle = facing === 1 ? 0 : Math.PI;
  return [
    { id: 'pelvis', x: pelvis.x, y: pelvis.y, angle: dirAngle, radius: plan.torsoRadii.pelvis },
    {
      id: 'lumbar',
      x: lerp(pelvis.x, shoulders.x, 0.25),
      y: pelvis.y - 0.5,
      angle: dirAngle,
      radius: plan.torsoRadii.lumbar,
    },
    {
      id: 'midSpine',
      x: lerp(pelvis.x, shoulders.x, 0.5),
      y: pelvis.y - 0.8,
      angle: dirAngle,
      radius: plan.torsoRadii.midSpine,
    },
    {
      id: 'thorax',
      x: lerp(pelvis.x, shoulders.x, 0.75),
      y: shoulders.y - 0.4,
      angle: dirAngle,
      radius: plan.torsoRadii.thorax,
    },
    {
      id: 'shoulders',
      x: shoulders.x,
      y: shoulders.y,
      angle: dirAngle,
      radius: plan.torsoRadii.shoulders,
    },
    { id: 'neckBase', x: neckBase.x, y: neckBase.y, angle: dirAngle, radius: plan.torsoRadii.neck },
    { id: 'head', x: head.x, y: head.y, angle: dirAngle, radius: 5.2 },
  ];
}

function createInitialTail(pelvis: Vec2, facing: 1 | -1): Vec2[] {
  const nodes: Vec2[] = [{ x: pelvis.x - facing * 2.6, y: pelvis.y - 0.8 }];
  for (let i = 1; i <= FELINE_ANATOMY.tailSegmentCount; i += 1) {
    const prev = nodes[i - 1];
    const lift = i <= 2 ? -1.4 : i <= 4 ? -2.4 : -2.8;
    const dx =
      -facing *
      Math.sqrt(Math.max(1, FELINE_ANATOMY.tailSegmentLen * FELINE_ANATOMY.tailSegmentLen - lift * lift));
    nodes.push({ x: prev.x + dx, y: prev.y + lift });
  }
  return nodes;
}

export function createFelineLocomotion(
  x = 0,
  y = 0,
  facing: 1 | -1 = 1,
  stanceRatio = DEFAULT_STANCE_RATIO,
  bodyPlan: FelineBodyPlan = createDefaultFelineBodyPlan()
): FelineLocomotionState {
  const clampedStance = clamp(stanceRatio, 0.52, 0.84);
  const pelvis: Vec2 = {
    x: x + FELINE_ANATOMY.pelvisOffsetX * facing,
    y: y - FELINE_ANATOMY.standingBodyHeight - FELINE_ANATOMY.rumpLift,
  };
  const shoulders: Vec2 = {
    x: x + FELINE_ANATOMY.shoulderOffsetX * facing,
    y: y - FELINE_ANATOMY.standingBodyHeight,
  };
  const neckBase: Vec2 = {
    x: shoulders.x + facing * 3.0,
    y: shoulders.y - 2.0,
  };
  const head: Vec2 = {
    x: neckBase.x + facing * 3.4,
    y: neckBase.y - 3.6,
  };

  const spineChain = createInitialSpineChain(pelvis, shoulders, neckBase, head, facing, bodyPlan);
  const bodySilhouette = buildFelineBodySilhouette(spineChain, facing, bodyPlan, 0, 0);
  const tailNodes = createInitialTail(pelvis, facing);

  const limbs: Record<LimbId, LimbRuntime> = {
    rh: createLimbRuntime('rh', x, y, facing),
    rf: createLimbRuntime('rf', x, y, facing),
    lh: createLimbRuntime('lh', x, y, facing),
    lf: createLimbRuntime('lf', x, y, facing),
  };

  const pose: FelineSkeletonPose = {
    facing,
    walkBlend: 0,
    sneakBlend: 0,
    crouchBlend: 0,
    airBlend: 0,
    trotBlend: 0,
    masterPhase: 0,
    stanceRatio: clampedStance,
    bodyCenter: { x, y: y - FELINE_ANATOMY.standingBodyHeight },
    pelvis,
    lumbar: { x: spineChain[1].x, y: spineChain[1].y },
    midSpine: { x: spineChain[2].x, y: spineChain[2].y },
    thorax: { x: spineChain[3].x, y: spineChain[3].y },
    shoulders,
    neckBase,
    head,
    headPitch: 0,
    lungePitch: 0,
    spineArch: 0,
    breathe: 0,
    earTwitch: 0,
    landingCompression: 0,
    accelLean: 0,
    spineChain: spineChain.map((s) => ({ ...s })),
    bodySilhouette,
    tail: tailNodes.map((n) => ({ ...n })),
    limbs,
    bodyPlan,
  };

  return {
    initialized: true,
    masterPhase: 0,
    stanceRatio: clampedStance,
    walkBlend: 0,
    sneakBlend: 0,
    crouchBlend: 0,
    airBlend: 0,
    trotBlend: 0,
    smoothedSpeed: 0,
    airTime: 0,
    lungePitch: 0,
    travelDir: facing,
    prevX: x,
    prevY: y,
    prevVx: 0,
    prevGrounded: true,
    time: 0,
    tailTime: 0,
    stabilizedHeadOffsetY: -5.0,
    headPitch: 0,
    shoulderBob: 0,
    pelvisBob: 0,
    landingCompression: 0,
    landingVel: 0,
    accelLean: 0,
    spineChain,
    tailNodes,
    tailPrevNodes: tailNodes.map((n) => ({ ...n })),
    limbs,
    bodyPlan,
    pose,
  };
}

export const createAmcFelineEngine = createFelineLocomotion;

function updateSpineChainKinematics(
  state: FelineLocomotionState,
  pelvis: Vec2,
  shoulders: Vec2,
  neckBase: Vec2,
  head: Vec2,
  spineArch: number,
  bodyDx: number,
  bodyDy: number,
  dt: number
): void {
  const spineDx = shoulders.x - pelvis.x;
  const spineDy = shoulders.y - pelvis.y;
  const spineLen = Math.hypot(spineDx, spineDy);
  const dirX = spineLen > 1e-5 ? spineDx / spineLen : 1;
  const dirY = spineLen > 1e-5 ? spineDy / spineLen : 0;
  let upX = -dirY;
  let upY = dirX;
  if (upY > 0) {
    upX = -upX;
    upY = -upY;
  }

  const targets: readonly Vec2[] = [
    pelvis,
    {
      x: lerp(pelvis.x, shoulders.x, 0.26) + upX * spineArch * 0.72,
      y: lerp(pelvis.y, shoulders.y, 0.26) + upY * spineArch * 0.72,
    },
    {
      x: lerp(pelvis.x, shoulders.x, 0.52) + upX * spineArch,
      y: lerp(pelvis.y, shoulders.y, 0.52) + upY * spineArch,
    },
    {
      x: lerp(pelvis.x, shoulders.x, 0.78) + upX * spineArch * 0.54,
      y: lerp(pelvis.y, shoulders.y, 0.78) + upY * spineArch * 0.54,
    },
    shoulders,
    neckBase,
    head,
  ];

  const followRate = 1 - Math.exp(-24 * dt);

  state.spineChain[0].x = pelvis.x;
  state.spineChain[0].y = pelvis.y;
  state.spineChain[4].x = shoulders.x;
  state.spineChain[4].y = shoulders.y;
  state.spineChain[5].x = neckBase.x;
  state.spineChain[5].y = neckBase.y;
  state.spineChain[6].x = head.x;
  state.spineChain[6].y = head.y;

  const segLen = Math.max(2.5, spineLen * 0.255);

  for (let i = 1; i <= 3; i += 1) {
    const prev = state.spineChain[i - 1];
    const curr = state.spineChain[i];
    curr.x += bodyDx;
    curr.y += bodyDy;
    const solved = solveFollowChainConstraint(prev, curr, targets[i], segLen, followRate);
    curr.x = lerp(solved.x, targets[i].x, 0.62);
    curr.y = lerp(solved.y, targets[i].y, 0.7);
  }

  for (let i = 0; i < state.spineChain.length; i += 1) {
    const seg = state.spineChain[i];
    const next = i < state.spineChain.length - 1 ? state.spineChain[i + 1] : seg;
    const prev = i > 0 ? state.spineChain[i - 1] : seg;
    seg.angle = Math.atan2(next.y - prev.y, next.x - prev.x);
  }
}

function updateTailKinematics(
  state: FelineLocomotionState,
  pelvis: Vec2,
  bodyDx: number,
  bodyDy: number,
  dt: number,
  input: FelineKinematicInput
): void {
  const segLen = FELINE_ANATOMY.tailSegmentLen;
  const speed = Math.abs(input.vx);
  state.tailTime += dt * (2.5 + Math.min(2.8, speed * 0.015));

  const spineRootDx = state.spineChain[4].x - state.spineChain[0].x;
  const spineRootDy = state.spineChain[4].y - state.spineChain[0].y;
  const spineRootLen = Math.hypot(spineRootDx, spineRootDy);
  const fwdX = spineRootLen > 1e-5 ? spineRootDx / spineRootLen : input.facing;
  const fwdY = spineRootLen > 1e-5 ? spineRootDy / spineRootLen : 0;

  state.tailNodes[0].x = pelvis.x - fwdX * 2.8;
  state.tailNodes[0].y = pelvis.y - fwdY * 2.8 - 0.5;

  for (let i = 1; i < state.tailNodes.length; i += 1) {
    state.tailNodes[i].x += bodyDx * 0.85;
    state.tailNodes[i].y += bodyDy * 0.9;
  }

  let poise: number;
  if (!input.grounded) {
    poise = input.vy < -120 ? -0.28 : input.vy > 100 ? 0.42 : 0.14;
  } else if (input.startled) {
    poise = 1.28;
  } else if (input.sneaking || input.crouching) {
    poise = -0.24;
  } else {
    poise = 0.46 + Math.min(0.2, speed * 0.0012);
  }

  const followRate = 1 - Math.exp(-13.5 * dt);

  for (let i = 1; i < state.tailNodes.length; i += 1) {
    const prev = state.tailNodes[i - 1];
    const curr = state.tailNodes[i];
    const frac = i / (state.tailNodes.length - 1);

    const wave =
      Math.sin(state.tailTime * 1.48 - i * 0.62) *
      (0.85 + frac * 2.1) *
      (input.startled ? 0.32 : input.grounded ? 1 : 0.65);
    // Natural feline S-curve: drops slightly out of the rump then sweeps up into a gentle hook.
    const sDip = !input.startled && !input.sneaking && !input.crouching
      ? -Math.sin(frac * Math.PI) * (input.grounded ? 0.24 : 0.34)
      : 0;
    const questionCurl =
      frac > 0.52 && !input.sneaking ? (input.grounded ? 1.75 : 1.1) * (frac - 0.5) : 0;

    const restAngle =
      (input.facing === 1 ? Math.PI : 0) +
      input.facing * (poise * (0.3 + frac * 0.85) + sDip + wave * 0.12 + questionCurl * 0.18);

    const desiredTarget: Vec2 = {
      x: prev.x + Math.cos(restAngle) * segLen - clamp(input.vx * dt * 0.18 * frac, -2.5, 2.5),
      y: prev.y + Math.sin(restAngle) * segLen - clamp(input.vy * dt * 0.09 * frac, -2.2, 2.2),
    };

    const solved = solveFollowChainConstraint(prev, curr, desiredTarget, segLen, followRate);
    curr.x = solved.x;
    curr.y = solved.y;
  }
}

function queryGroundY(input: FelineKinematicInput, worldX: number): number {
  if (!input.sampleGroundY) {
    return input.y;
  }
  const sampled = input.sampleGroundY(worldX, input.y);
  if (!Number.isFinite(sampled)) {
    return input.y;
  }
  return clamp(sampled, input.y - 4.5, input.y + 4.5);
}

function computeAirborneLocalPawTarget(
  limb: LimbRuntime,
  vy: number
): Vec2 {
  const ascend = clamp((-vy - 80) / 360, 0, 1);
  const descend = clamp((vy - 70) / 360, 0, 1);
  const apex = clamp(1 - ascend - descend, 0, 1);
  const sideSign = limb.side === 'right' ? 1 : -1;

  if (limb.kind === 'fore') {
    const tx =
      ascend * (10.4 + sideSign * 1.3) +
      apex * (5.2 + sideSign * 1.2) +
      descend * (7.2 + sideSign * 1.1);
    const ty =
      ascend * (6.2 - sideSign * 0.8) +
      apex * (10.4 + sideSign * 0.6) +
      descend * (13.8 + sideSign * 0.5);
    return { x: tx, y: ty };
  }

  const tx =
    ascend * (-11.2 + sideSign * 1.2) +
    apex * (-4.2 + sideSign * 1.1) +
    descend * (-2.6 + sideSign * 1.0);
  const ty =
    ascend * (11.2 + sideSign * 0.8) +
    apex * (10.8 + sideSign * 0.7) +
    descend * (11.4 + sideSign * 0.6);
  return { x: tx, y: ty };
}

export function stepFelineLocomotion(
  state: FelineLocomotionState,
  dt: number,
  input: FelineKinematicInput
): FelineSkeletonPose {
  const safeDt = clamp(dt, 0, 0.05);
  state.time += safeDt;

  const dx = input.x - state.prevX;
  const dy = input.y - state.prevY;
  const teleported = Math.hypot(dx, dy) > 64;

  if (teleported) {
    const reset = createFelineLocomotion(
      input.x,
      input.y,
      input.facing,
      state.stanceRatio,
      state.bodyPlan
    );
    Object.assign(state, reset);
    return state.pose;
  }

  if (!state.prevGrounded && input.grounded) {
    const impact = clamp(Math.abs(input.vy) * 0.011 + 1.1, 1.0, 3.4);
    state.landingVel += impact * 15.0;
    state.airTime = 0;
  } else if (!input.grounded) {
    state.airTime += safeDt;
  } else {
    state.airTime = 0;
  }
  state.prevGrounded = input.grounded;

  const springK = 148;
  const springDamp = 19.5;
  const springAccel = -springK * state.landingCompression - springDamp * state.landingVel;
  state.landingVel += springAccel * safeDt;
  state.landingCompression = clamp(state.landingCompression + state.landingVel * safeDt, -1.0, 3.6);

  const rawAccel = safeDt > 1e-5 ? (input.vx - state.prevVx) / safeDt : 0;
  const targetLean = clamp(rawAccel * 0.0012 * input.facing, -1.6, 1.6);
  state.accelLean = lerp(state.accelLean, targetLean, 1 - Math.exp(-10 * safeDt));

  state.prevX = input.x;
  state.prevY = input.y;
  state.prevVx = input.vx;

  const horizSpeed = Math.abs(input.vx);
  const movingOnGround = input.grounded && (horizSpeed > 6 || Math.abs(dx) > 0.04);

  if (Math.abs(dx) > 0.02) {
    state.travelDir = dx >= 0 ? 1 : -1;
  } else if (horizSpeed > 6) {
    state.travelDir = input.vx >= 0 ? 1 : -1;
  } else {
    state.travelDir = input.facing;
  }

  const blendRate = 1 - Math.exp(-7.2 * safeDt);
  state.walkBlend = lerp(state.walkBlend, movingOnGround ? 1 : 0, blendRate);
  state.sneakBlend = lerp(state.sneakBlend, input.sneaking ? 1 : 0, blendRate);
  state.crouchBlend = lerp(state.crouchBlend, input.crouching ? 1 : 0, blendRate);
  state.airBlend = lerp(state.airBlend, input.grounded ? 0 : 1, 1 - Math.exp(-13 * safeDt));

  const targetLungePitch = input.grounded
    ? -state.accelLean * 0.025
    : input.vy < -140
      ? clamp(-input.vy * 0.00112, 0.24, 0.52)
      : input.vy <= 95
        ? clamp(-input.vy * 0.00105, -0.1, 0.24)
        : clamp(-input.vy * 0.00072, -0.34, -0.07);
  state.lungePitch = lerp(state.lungePitch, targetLungePitch, 1 - Math.exp(-12.5 * safeDt));

  // Smooth the ground speed so the gait doesn't flicker between walk and trot.
  const speedForGait = input.grounded ? horizSpeed : state.smoothedSpeed;
  state.smoothedSpeed = lerp(state.smoothedSpeed, speedForGait, 1 - Math.exp(-6 * safeDt));
  const trotTarget =
    smootherStep(
      (state.smoothedSpeed - TROT_BLEND_START_SPEED) /
        (TROT_BLEND_FULL_SPEED - TROT_BLEND_START_SPEED)
    ) * (1 - state.sneakBlend);
  state.trotBlend = lerp(state.trotBlend, trotTarget, 1 - Math.exp(-5 * safeDt));
  const trot = state.trotBlend;

  for (const id of LIMB_ORDER) {
    state.limbs[id].phaseOffset = lerp(GAIT_PHASE_OFFSETS[id], TROT_PHASE_OFFSETS[id], trot);
  }

  const activeStride = lerp(
    lerp(FELINE_ANATOMY.strideLength, FELINE_ANATOMY.trotStrideLength, trot),
    FELINE_ANATOMY.sneakStrideLength,
    state.sneakBlend
  );

  if (input.grounded) {
    const distanceMoved = Math.abs(dx);
    if (distanceMoved > 1e-5) {
      state.masterPhase = wrap01(state.masterPhase + distanceMoved / activeStride);
    }
  }

  const stanceRatio = lerp(state.stanceRatio, TROT_STANCE_RATIO, trot);
  const swingDuration = 1 - stanceRatio;
  const baseBodyHeight =
    lerp(
      lerp(FELINE_ANATOMY.standingBodyHeight, FELINE_ANATOMY.sneakBodyHeight, state.sneakBlend),
      FELINE_ANATOMY.crouchBodyHeight,
      state.crouchBlend
    ) - state.landingCompression * (1 - state.airBlend);

  const rfOffset = state.limbs.rf.phaseOffset;
  const rhOffset = state.limbs.rh.phaseOffset;
  const rfPhase = wrap01(state.masterPhase - rfOffset);
  const lfPhase = wrap01(state.masterPhase - state.limbs.lf.phaseOffset);
  const rhPhase = wrap01(state.masterPhase - rhOffset);
  const lhPhase = wrap01(state.masterPhase - state.limbs.lh.phaseOffset);

  // Each girdle bobs twice per stride (once per supporting leg). In a walk the body
  // vaults over the planted leg (highest at mid-stance); in a trot the legs act like
  // springs and the body is lowest at mid-stance.
  // Shifting the bob by half a period (instead of flipping its sign) keeps the
  // amplitude constant while the gait blends.
  const bobShift = Math.PI * trot;
  const bobAmp = lerp(0.42, 0.75, trot) * lerp(1, 0.55, state.sneakBlend);
  const foreWave = Math.cos(
    Math.PI * 4 * (state.masterPhase - rfOffset - stanceRatio * 0.5) + bobShift
  );
  const hindWave = Math.cos(
    Math.PI * 4 * (state.masterPhase - rhOffset - stanceRatio * 0.5) + bobShift
  );

  const breathe = Math.sin(state.time * 2.15) * 0.4 * (1 - state.walkBlend * 0.6);
  const earTwitchPulse =
    Math.max(0, Math.sin(state.time * 1.15) * Math.sin(state.time * 3.7) - 0.84) * 3.2;
  const groundScale = 1 - state.airBlend;
  const targetShoulderBob = (foreWave * bobAmp * state.walkBlend + breathe * 0.5) * groundScale;
  const targetPelvisBob = (hindWave * bobAmp * 1.1 * state.walkBlend + breathe * 0.3) * groundScale;
  const bobSmooth = 1 - Math.exp(-14 * safeDt);
  state.shoulderBob = lerp(state.shoulderBob, targetShoulderBob, bobSmooth);
  state.pelvisBob = lerp(state.pelvisBob, targetPelvisBob, bobSmooth);

  // Scapula and pelvis rock fore/aft with the stride, giving a fluid spine.
  const shoulderProtract =
    (Math.cos(rfPhase * Math.PI * 2) - Math.cos(lfPhase * Math.PI * 2)) *
    0.3 *
    state.walkBlend *
    groundScale;
  const pelvisProtract =
    (Math.cos(rhPhase * Math.PI * 2) - Math.cos(lhPhase * Math.PI * 2)) *
    0.34 *
    state.walkBlend *
    groundScale;

  const bodyCenterY = input.y - baseBodyHeight;
  const lungeStretch = 1 + clamp(state.lungePitch * 0.3, -0.05, 0.16) * state.airBlend;
  const shoulderRadius = FELINE_ANATOMY.shoulderOffsetX * lungeStretch;
  const pelvisRadius = Math.abs(FELINE_ANATOMY.pelvisOffsetX) * lungeStretch;
  const cosP = Math.cos(state.lungePitch);
  const sinP = Math.sin(state.lungePitch);
  // While stalking, cats keep the shoulders low and level and let the hips ride higher.
  const rumpLift =
    (FELINE_ANATOMY.rumpLift + state.sneakBlend * 0.9 + state.crouchBlend * 0.6) * groundScale;

  const shoulders: Vec2 = {
    x:
      input.x +
      (shoulderRadius * cosP + shoulderProtract + state.accelLean * 0.5 * groundScale) *
        input.facing,
    y: bodyCenterY - shoulderRadius * sinP - state.shoulderBob,
  };
  const pelvis: Vec2 = {
    x: input.x + (-pelvisRadius * cosP + pelvisProtract) * input.facing,
    y: bodyCenterY + pelvisRadius * sinP - state.pelvisBob - rumpLift,
  };

  const airArch =
    !input.grounded
      ? input.vy < -140
        ? -0.8
        : input.vy <= 95
          ? 2.2
          : 1.1
      : 0;

  const spineArch =
    state.sneakBlend * 0.5 * groundScale +
    state.crouchBlend * 1.6 * groundScale +
    state.landingCompression * 0.68 * groundScale +
    (input.startled ? 4.1 : 0) +
    (input.grounded ? (state.pelvisBob - state.shoulderBob) * 0.36 : airArch);

  // The neck leaves the top-front of the chest; a stalking cat lowers and extends it.
  const neckBase: Vec2 = {
    x: shoulders.x + input.facing * (3.0 * cosP + state.sneakBlend * 0.6 * groundScale),
    y: shoulders.y - 2.0 - 3.0 * sinP + state.sneakBlend * 1.4 * groundScale,
  };

  const targetHeadOffsetY = input.grounded
    ? -5.0 +
      state.sneakBlend * 3.6 +
      state.crouchBlend * 2.2 +
      state.shoulderBob * 0.86
    : -4.4 - state.lungePitch * 4.8;
  const headOffsetRate = 1 - Math.exp(-(input.grounded ? 15 : 26) * safeDt);
  state.stabilizedHeadOffsetY = lerp(state.stabilizedHeadOffsetY, targetHeadOffsetY, headOffsetRate);

  const rawHeadX =
    neckBase.x +
    input.facing *
      (3.4 * cosP + (state.sneakBlend * 1.8 + state.trotBlend * 0.8) * groundScale);
  const rawHeadY = shoulders.y + state.stabilizedHeadOffsetY;

  const neckDx = rawHeadX - neckBase.x;
  const neckDy = rawHeadY - neckBase.y;
  const neckDist = Math.hypot(neckDx, neckDy);
  const clampedNeckDist = clamp(neckDist, 3.0, FELINE_ANATOMY.neckLen);
  const head: Vec2 =
    neckDist > 1e-5
      ? {
          x: neckBase.x + (neckDx / neckDist) * clampedNeckDist,
          y: neckBase.y + (neckDy / neckDist) * clampedNeckDist,
        }
      : {
          x: neckBase.x + input.facing * 3.8,
          y: neckBase.y - 2.2,
        };

  const desiredPitch = input.grounded
    ? -state.shoulderBob * 0.013 + state.sneakBlend * 0.07 - state.accelLean * 0.03
    : clamp(-state.lungePitch * 0.65, -0.32, 0.26);
  state.headPitch = lerp(state.headPitch, desiredPitch, 1 - Math.exp(-16 * safeDt));

  updateSpineChainKinematics(
    state,
    pelvis,
    shoulders,
    neckBase,
    head,
    spineArch,
    dx,
    dy,
    safeDt
  );

  const halfStanceSpan = activeStride * stanceRatio * 0.5;
  const liftHeight = lerp(
    lerp(FELINE_ANATOMY.swingLiftHeight, FELINE_ANATOMY.trotLiftHeight, state.trotBlend),
    FELINE_ANATOMY.sneakLiftHeight,
    state.sneakBlend
  );

  for (const id of LIMB_ORDER) {
    const limb = state.limbs[id];
    const socket = limb.kind === 'fore' ? shoulders : pelvis;
    const prevState = limb.state;

    if (!input.grounded) {
      limb.state = 'air';
      limb.settling = false;
      const targetLocal = computeAirborneLocalPawTarget(limb, input.vy);
      const airRate = 1 - Math.exp(-10.5 * safeDt);
      limb.airLocal.x = lerp(limb.airLocal.x, targetLocal.x, airRate);
      limb.airLocal.y = lerp(limb.airLocal.y, targetLocal.y, airRate);

      const maxReach = (limb.upperLen + limb.lowerLen + limb.pawLen * 0.4) * 0.88;
      const localDist = Math.hypot(limb.airLocal.x, limb.airLocal.y);
      if (localDist > maxReach && localDist > 1e-5) {
        const s = maxReach / localDist;
        limb.airLocal.x *= s;
        limb.airLocal.y *= s;
      }

      const desiredAirPaw: Vec2 = {
        x: socket.x + limb.airLocal.x * input.facing,
        y: socket.y + limb.airLocal.y,
      };
      solveLimbChain(limb, socket, desiredAirPaw, input.facing, state.sneakBlend, input.vy);
      limb.plantedWorld = { ...limb.pawWorld };
      continue;
    }

    if (prevState === 'air') {
      const landLead = limb.kind === 'fore' ? 2.2 : -1.8;
      const landSide = limb.side === 'right' ? 1.2 : -1.2;
      const landX = socket.x + (landLead + landSide) * input.facing;
      limb.plantedWorld = { x: landX, y: queryGroundY(input, landX) };
      limb.pawWorld = { ...limb.plantedWorld };
      limb.state = 'stance';
    }

    const localPhase = wrap01(state.masterPhase - limb.phaseOffset);
    limb.localPhase = localPhase;
    const isMoving = movingOnGround || state.walkBlend > 0.14;

    if (isMoving) {
      limb.settling = false;
      const inStance = localPhase < stanceRatio;

      if (inStance) {
        limb.stanceProgress = localPhase / stanceRatio;
        limb.swingProgress = 0;

        if (prevState !== 'stance') {
          const touchX = limb.pawWorld.x;
          limb.plantedWorld = { x: touchX, y: queryGroundY(input, touchX) };
        } else {
          limb.plantedWorld.y = queryGroundY(input, limb.plantedWorld.x);
        }

        const reachDx = limb.plantedWorld.x - socket.x;
        const maxComfortableX = halfStanceSpan + 4.5;
        if (Math.abs(reachDx) > maxComfortableX) {
          limb.plantedWorld.x = socket.x + Math.sign(reachDx) * maxComfortableX;
          limb.plantedWorld.y = queryGroundY(input, limb.plantedWorld.x);
        }

        limb.state = 'stance';
        solveLimbChain(limb, socket, limb.plantedWorld, input.facing, state.sneakBlend, 0);
      } else {
        const u = clamp((localPhase - stanceRatio) / swingDuration, 0, 1);
        limb.swingProgress = u;
        limb.stanceProgress = 0;

        if (prevState !== 'swing') {
          limb.swingStart = { x: limb.plantedWorld.x, y: limb.plantedWorld.y };
        }

        const velocityAnticipation = clamp(input.vx * 0.018, -2.6, 2.6);
        const strideLead =
          state.travelDir * halfStanceSpan * clamp(state.walkBlend * 1.15, 0.35, 1) +
          velocityAnticipation * 0.35;
        const sideStagger = (limb.side === 'right' ? 0.65 : -0.65) * input.facing;
        const targetX = socket.x + strideLead + sideStagger;
        limb.swingTarget = {
          x: targetX,
          y: queryGroundY(input, targetX),
        };

        const easedX = smootherStep(u);
        const groundLineY = lerp(limb.swingStart.y, limb.swingTarget.y, easedX);
        const arc = Math.sin(Math.PI * easedX);
        const desiredPaw: Vec2 = {
          x: lerp(limb.swingStart.x, limb.swingTarget.x, easedX),
          y: groundLineY - liftHeight * arc,
        };

        limb.state = 'swing';
        solveLimbChain(limb, socket, desiredPaw, input.facing, state.sneakBlend, 0);
        limb.plantedWorld = { x: limb.pawWorld.x, y: limb.swingTarget.y };
      }
    } else {
      const restSide = (limb.side === 'right' ? 1.5 : -1.5) * input.facing;
      const restX = socket.x + restSide;
      const restY = queryGroundY(input, restX);
      const distFromRest = Math.abs(limb.plantedWorld.x - restX);

      if (limb.state === 'swing') {
        limb.swingProgress = Math.min(1, limb.swingProgress + safeDt * 2.6);
        const u = limb.swingProgress;
        const s = smootherStep(u);
        const desiredPaw: Vec2 = {
          x: lerp(limb.swingStart.x, restX, s),
          y: lerp(limb.swingStart.y, restY, s) - liftHeight * 0.68 * Math.sin(Math.PI * s),
        };
        solveLimbChain(limb, socket, desiredPaw, input.facing, state.sneakBlend, 0);
        if (u >= 1) {
          limb.state = 'stance';
          limb.plantedWorld = { x: restX, y: restY };
          limb.swingProgress = 0;
        }
      } else if (distFromRest > 6.2 && !limb.settling) {
        limb.settling = true;
        limb.settleTimer = 0;
        limb.swingStart = { x: limb.plantedWorld.x, y: limb.plantedWorld.y };
        limb.swingTarget = { x: restX, y: restY };
      }

      if (limb.settling) {
        limb.settleTimer = Math.min(1, limb.settleTimer + safeDt * 2.5);
        const u = limb.settleTimer;
        const s = smootherStep(u);
        limb.state = u < 1 ? 'swing' : 'stance';
        limb.swingProgress = u < 1 ? u : 0;
        const desiredPaw: Vec2 = {
          x: lerp(limb.swingStart.x, restX, s),
          y: lerp(limb.swingStart.y, restY, s) - 2.8 * Math.sin(Math.PI * s),
        };
        solveLimbChain(limb, socket, desiredPaw, input.facing, state.sneakBlend, 0);
        if (u >= 1) {
          limb.settling = false;
          limb.state = 'stance';
          limb.plantedWorld = { x: restX, y: restY };
        }
      } else if (limb.state === 'stance') {
        limb.plantedWorld.y = queryGroundY(input, limb.plantedWorld.x);
        solveLimbChain(limb, socket, limb.plantedWorld, input.facing, state.sneakBlend, 0);
      }
    }

    limb.airLocal = {
      x: (limb.pawWorld.x - socket.x) * input.facing,
      y: limb.pawWorld.y - socket.y,
    };
  }

  updateTailKinematics(state, pelvis, dx, dy, safeDt, input);

  const bellyExtra = clamp(input.carriedWeight * 0.38, 0, 3.2);
  const bodySilhouette = buildFelineBodySilhouette(
    state.spineChain,
    input.facing,
    state.bodyPlan,
    bellyExtra,
    breathe
  );

  const lumbar = { x: state.spineChain[1].x, y: state.spineChain[1].y };
  const midSpine = { x: state.spineChain[2].x, y: state.spineChain[2].y };
  const thorax = { x: state.spineChain[3].x, y: state.spineChain[3].y };

  state.pose = {
    facing: input.facing,
    walkBlend: state.walkBlend,
    sneakBlend: state.sneakBlend,
    crouchBlend: state.crouchBlend,
    airBlend: state.airBlend,
    trotBlend: state.trotBlend,
    masterPhase: state.masterPhase,
    stanceRatio,
    bodyCenter: { x: (pelvis.x + shoulders.x) * 0.5, y: (pelvis.y + shoulders.y) * 0.5 },
    pelvis,
    lumbar,
    midSpine,
    thorax,
    shoulders,
    neckBase,
    head,
    headPitch: state.headPitch,
    lungePitch: state.lungePitch,
    spineArch,
    breathe,
    earTwitch: earTwitchPulse,
    landingCompression: state.landingCompression,
    accelLean: state.accelLean,
    spineChain: state.spineChain.map((s) => ({ ...s })),
    bodySilhouette,
    tail: state.tailNodes.map((n) => ({ ...n })),
    limbs: state.limbs,
    bodyPlan: state.bodyPlan,
  };

  return state.pose;
}

export const stepAmcFelineEngine = stepFelineLocomotion;
