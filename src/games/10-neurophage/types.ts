import type { CortexV2 } from '../../core/cortex';
import type { PlannerRuntime } from '../../core/cortexPlanner';

export type Vec2 = {
  x: number;
  y: number;
};

export type ArenaLayout = 'labyrinth' | 'open';

export type WallRect = {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
};

export type LabyrinthNavGrid = {
  readonly cellSize: number;
  readonly cols: number;
  readonly rows: number;
  readonly arenaWidth: number;
  readonly arenaHeight: number;
  readonly wallMargin: number;
  readonly blocked: Uint8Array;
  readonly openness: Float32Array;
  readonly clearance: Float32Array;
  readonly playerDist: Int16Array;
  playerCell: number;
  readonly botDist: Int16Array;
  botCell: number;
  readonly scratchDist: Int16Array;
  scratchGoalCell: number;
  readonly bfsQueue: Int16Array;
};

export type OrganismNavCache = {
  goalX: number;
  goalY: number;
  waypointX: number;
  waypointY: number;
  repathTimer: number;
  valid: boolean;
};

export type OrganismSide = 'player' | 'enemy';

export type LimbAnchorState =
  | 'retracted'
  | 'extending'
  | 'anchored'
  | 'releasing'
  | 'severed';

export type TentacleGestureKind = 'none' | 'curl' | 'stretch' | 'twist';

export type Appendage = {
  id: number;
  mountAngle: number;
  mountRadiusFactor: number;
  integrity: number;
  maxReach: number;
  basePullForce: number;
  state: LimbAnchorState;
  anchorWorld: Vec2;
  targetAnchorWorld: Vec2;
  tipWorld: Vec2;
  midWorld: Vec2;
  socketWorld: Vec2;
  extension: number;
  phaseTimer: number;
  tension: number;
  recoveryDelay: number;
  regrowProgress: number;
  sideSign: number;
  thickness: number;
  bendBias: number;
  detachFade: number;
  detachPos: Vec2;
  gripEfficiency: number;
  gaitGroup: 0 | 1;
  stepStartWorld: Vec2;
  stepProgress: number;
  stepDuration: number;
  liftHeight: number;
  whipWorld: Vec2;
  whipVel: Vec2;
  phaseOffset: number;
  restDistFactor: number;
  oscFreq: number;
  subOscFreq: number;
  peristalsisPhase: number;
  peristalsisSpeed: number;
  springK: number;
  springC: number;
  midVel: Vec2;
  tipCurl: number;
  tipCurlVel: number;
  spontaneousTimer: number;
  spontaneousDuration: number;
  spontaneousElapsed: number;
  spontaneousKind: TentacleGestureKind;
  spontaneousAmp: number;
  visualSeed: number;
  coilWeight: number;
  coilTarget: Vec2;
};

export type AttackPhase =
  | 'idle'
  | 'orienting'
  | 'preparing'
  | 'committed'
  | 'active'
  | 'recovering';

export type AttackExpression = 'tendril' | 'pierce' | 'lunge';

export type AttackState = {
  phase: AttackPhase;
  expression: AttackExpression;
  targetSide: OrganismSide | null;
  lockedAngle: number;
  lockedOrigin: Vec2;
  reach: number;
  phaseTimer: number;
  prepDuration: number;
  commitDuration: number;
  activeDuration: number;
  recoveryDuration: number;
  extension: number;
  venomInfused: boolean;
  hitResolved: boolean;
  hitKind: 'none' | 'body' | 'limb';
  hitLimbId: number | null;
  hitPoint: Vec2 | null;
  tipWorld: Vec2;
  lungeApplied: boolean;
};

export type VenomState = {
  ready: boolean;
  cooldownRemaining: number;
  cooldownDuration: number;
  poisonActive: boolean;
  poisonRemaining: number;
  poisonDuration: number;
  poisonIntensity: number;
};

export type BodyDeformation = {
  stretchX: number;
  stretchY: number;
  stretchAngle: number;
  velStretchX: number;
  velStretchY: number;
  lobePhases: number[];
  lobeAmps: number[];
  lobeFreqs: number[];
  staticLobeShape: number[];
  hitFlash: number;
  recoilX: number;
  recoilY: number;
  pulsePhase: number;
  breathPhase: number;
  trailingAngle: number;
  headingLag: number;
  lagVelX: number;
  lagVelY: number;
  compression: number;
};

export type FeedingState = {
  active: boolean;
  isLethal: boolean;
  intensity: number;
  engorgement: number;
  pullProgress: number;
  phaseTimer: number;
  preyPos: Vec2;
  coilingLimbIds: number[];
};

export type OrganismIntent =
  | { kind: 'idle' }
  | { kind: 'move'; target: Vec2 }
  | { kind: 'attack'; targetSide: OrganismSide };

export type OrganismState = {
  side: OrganismSide;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  angle: number;
  prevAngle: number;
  angularVelocity: number;
  mass: number;
  momentOfInertia: number;
  bodyRadius: number;
  vitality: number;
  maxVitality: number;
  limbs: Appendage[];
  intent: OrganismIntent;
  attack: AttackState;
  venom: VenomState;
  deformation: BodyDeformation;
  feeding: FeedingState;
  lastDamageTimer: number;
  lastTraction: number;
  lastTorque: number;
  lastNetForceX: number;
  lastNetForceY: number;
  alive: boolean;
  dissolveProgress: number;
  attacksCommitted: number;
  attacksMissed: number;
  hitsLanded: number;
  navCache: OrganismNavCache;
};

export type TargetingIntentEvent = {
  id: number;
  timestamp: number;
  attackerSide: OrganismSide;
  targetSide: OrganismSide;
  attackerPos: Vec2;
  attackerVel: Vec2;
  targetPos: Vec2;
  distance: number;
  incomingAngle: number;
  estimatedImpactTime: number;
  attackerVenomReady: boolean;
  attackerFunctionalLimbs: number;
  acknowledgedByBot: boolean;
};

export type BotTactic =
  | 'evade_lateral'
  | 'retreat'
  | 'circle'
  | 'close_in'
  | 'counterattack'
  | 'hold'
  | 'bait'
  | 'feint_shift'
  | 'trade_position';

export type BotTacticalFactors = {
  attackOpportunity: number;
  escapeProbability: number;
  distanceAdvantage: number;
  venomAdvantage: number;
  limbIntegrityAdvantage: number;
  predictedInterception: number;
  counterattackRisk: number;
  boundaryRisk: number;
  recoveryOpportunity: number;
  hasLineOfSight: boolean;
  openness: number;
  playerTrapped: number;
};

export type BotBrainState = {
  currentTactic: BotTactic;
  decisionTimer: number;
  commitmentTimer: number;
  reactionDelayRemaining: number;
  pendingThreat: TargetingIntentEvent | null;
  lastThreatId: number;
  orbitSign: 1 | -1;
  lastOrbitFlipTime: number;
  recentTactics: BotTactic[];
  preferredWaypoint: Vec2;
  lastFactors: BotTacticalFactors;
  decisionsEvaluated: number;
  evasionAttempts: number;
  lastCue: string;
  lastObservedAction: string | undefined;
  lastActionObserveTime: number;
  evalStartTime: number;
  evalStartBotVitality: number;
  evalStartPlayerVitality: number;
  evalStartDist: number;
  lastThreatLevel: number;
  lastPlannerRuntime: PlannerRuntime;
  lastOptimalAngle: number;
  lastRolloutBestTactic: BotTactic;
};

export type SurfaceRipple = {
  x: number;
  y: number;
  age: number;
  maxAge: number;
  kind: 'move' | 'target' | 'hit' | 'venom';
};

export type DissolveDroplet = {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  age: number;
  maxAge: number;
  tone: 'player' | 'enemy' | 'venom';
};

export type SlimeResidue = {
  active: boolean;
  x: number;
  y: number;
  radius: number;
  angle: number;
  stretch: number;
  age: number;
  maxAge: number;
  side: OrganismSide;
};

export type NeurophageSoundEvent =
  | 'tapMove'
  | 'tapTarget'
  | 'anchor'
  | 'prep'
  | 'strike'
  | 'strikeVenom'
  | 'hitBody'
  | 'hitLimb'
  | 'limbSever'
  | 'poisonInject'
  | 'miss'
  | 'victory'
  | 'defeat';

export type DuelPhase = 'opening' | 'playing' | 'victory' | 'defeat';

export type NeurophageStats = {
  wins: number;
  losses: number;
  bestStreak: number;
  currentStreak: number;
  duelsPlayed: number;
};

export type NeurophageSavePayload = {
  version: 1;
  wins: number;
  losses: number;
  bestStreak: number;
  currentStreak: number;
  duelsPlayed: number;
};

export type NeurophageWorld = {
  arenaWidth: number;
  arenaHeight: number;
  wallMargin: number;
  layout: ArenaLayout;
  walls: readonly WallRect[];
  nav: LabyrinthNavGrid;
  time: number;
  openingTimer: number;
  phase: DuelPhase;
  paused: boolean;
  hitstopTimer: number;
  cameraShake: number;
  restartLockTimer: number;
  rngState: number;
  nextEventId: number;
  player: OrganismState;
  enemy: OrganismState;
  bot: BotBrainState;
  cortex: CortexV2;
  intentEvents: TargetingIntentEvent[];
  ripples: SurfaceRipple[];
  droplets: DissolveDroplet[];
  slimeTrail: SlimeResidue[];
  slimeCursor: number;
  soundQueue: NeurophageSoundEvent[];
  stats: NeurophageStats;
  outcomeRecorded: boolean;
  interpolationAlpha: number;
};

export type LimbBalanceSummary = {
  functionalCount: number;
  totalIntegrity: number;
  leftIntegrity: number;
  rightIntegrity: number;
  frontIntegrity: number;
  backIntegrity: number;
  balanceSkew: number;
};

export type StrikeCollisionResult =
  | { hit: false }
  | { hit: true; kind: 'body'; point: Vec2 }
  | { hit: true; kind: 'limb'; limbId: number; point: Vec2 };

export type ArenaViewportTransform = {
  scale: number;
  offsetX: number;
  offsetY: number;
  drawWidth: number;
  drawHeight: number;
};
