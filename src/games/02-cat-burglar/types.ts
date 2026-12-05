export type CatGameStatus = 'playing' | 'paused' | 'gameover';

export type PlatformStyle =
  | 'cabinet'
  | 'shelf'
  | 'bookshelf'
  | 'table'
  | 'stool'
  | 'box'
  | 'sill'
  | 'chandelier'
  | 'mantel'
  | 'counter';

export type RoomPlatform = {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  style: PlatformStyle;
  bodyHeight?: number;
  accentColor?: string;
};

export type RoomWindow = {
  x: number;
  y: number;
  w: number;
  h: number;
  hasTreeBranch?: boolean;
};

export type CurtainZone = {
  x: number;
  w: number;
};

export type RoomDoor = {
  x: number;
  y: number;
  w: number;
  h: number;
};

export type HideoutBed = {
  x: number;
  y: number;
  w: number;
  h: number;
};

export type FoodKind = 'sardine' | 'salmon' | 'drumstick' | 'sushi' | 'koi';

export type FoodItem = {
  id: string;
  kind: FoodKind;
  x: number;
  y: number;
  originX: number;
  originY: number;
  points: number;
  weight: number;
  status: 'placed' | 'carried' | 'banked';
  bobPhase: number;
};

export type BreakableKind = 'vase' | 'bottle' | 'teacup' | 'clock';

export type BreakableState = 'resting' | 'wobbling' | 'falling' | 'shattered';

export type BreakableItem = {
  id: string;
  kind: BreakableKind;
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  angle: number;
  angularVel: number;
  wobbleEnergy: number;
  wobblePhase: number;
  shelfMinX: number;
  shelfMaxX: number;
  state: BreakableState;
  noiseImpact: number;
  tint: string;
};

export type HomeownerPhase = 'sleeping' | 'creak' | 'searching' | 'calming';

export type HomeownerState = {
  phase: HomeownerPhase;
  timer: number;
  doorOpen: number;
  beamX: number;
  beamDir: 1 | -1;
  beamWidth: number;
  sweepSpeed: number;
  alertCount: number;
};

export type CatPlayer = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  facing: 1 | -1;
  grounded: boolean;
  coyoteTimer: number;
  jumpBufferTimer: number;
  dropThroughTimer: number;
  sneaking: boolean;
  crouching: boolean;
  isHidden: boolean;
  inHideout: boolean;
  invulnTimer: number;
  squashX: number;
  squashY: number;
  runCycle: number;
  tailPhase: number;
  blinkTimer: number;
  prevAirVy: number;
  startledTimer: number;
};

export type ParticleKind = 'shard' | 'dust' | 'sparkle' | 'sweat' | 'zzz';

export type CatParticle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  rot: number;
  vRot: number;
  kind: ParticleKind;
};

export type SoundWave = {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: string;
  alpha: number;
};

export type FloatingPopup = {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  scale: number;
};

export type DustMote = {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  alpha: number;
  phase: number;
};

export type NightRoomTheme = 'parlor' | 'pantry' | 'study' | 'grand';

export type NightDefinition = {
  theme: NightRoomTheme;
  worldWidth: number;
  quota: number;
  door: RoomDoor;
  hideout: HideoutBed;
  spawnX: number;
  windows: readonly RoomWindow[];
  curtains: readonly CurtainZone[];
  platforms: readonly RoomPlatform[];
  foods: readonly Omit<FoodItem, 'originX' | 'originY' | 'status' | 'bobPhase'>[];
  breakables: readonly Omit<
    BreakableItem,
    'vx' | 'vy' | 'angle' | 'angularVel' | 'wobbleEnergy' | 'wobblePhase' | 'state'
  >[];
};

export type CatSoundEvent =
  | 'jump'
  | 'landSoft'
  | 'landHeavy'
  | 'pickup'
  | 'bank'
  | 'wobble'
  | 'shatter'
  | 'doorCreak'
  | 'awake'
  | 'evade'
  | 'caught'
  | 'nightClear'
  | 'pause';

export type EncumbranceStats = {
  speedScale: number;
  jumpScale: number;
  tier: 0 | 1 | 2 | 3;
};

export type FlashlightCone = {
  active: boolean;
  originX: number;
  originY: number;
  aimX: number;
  aimY: number;
  axisAngle: number;
  halfAngle: number;
  maxRange: number;
  doorOpensLeft: boolean;
};

export type CatBurglarWorld = {
  status: CatGameStatus;
  night: number;
  theme: NightRoomTheme;
  worldWidth: number;
  worldHeight: number;
  floorY: number;
  score: number;
  bestScore: number;
  lives: number;
  maxLives: number;
  quota: number;
  bankedCount: number;
  carriedIds: string[];
  carriedWeight: number;
  noise: number;
  cameraX: number;
  shakeTimer: number;
  shakeMag: number;
  hitstopTimer: number;
  nightClearTimer: number;
  gameOverTimer: number;
  elapsed: number;
  skeletonDebug: boolean;
  cat: CatPlayer;
  door: RoomDoor;
  hideout: HideoutBed;
  windows: RoomWindow[];
  curtains: CurtainZone[];
  platforms: RoomPlatform[];
  foods: FoodItem[];
  breakables: BreakableItem[];
  homeowner: HomeownerState;
  particles: CatParticle[];
  waves: SoundWave[];
  popups: FloatingPopup[];
  motes: DustMote[];
  soundQueue: CatSoundEvent[];
};
