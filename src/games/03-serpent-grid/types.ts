import type { WildlifeState } from './wildlife';

export type GridPoint = {
  x: number;
  y: number;
};

export type PreySpecies = 'mouse' | 'frog' | 'firefly';

export type PreyEntity = {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  moveProgress: number;
  species: PreySpecies;
  facingX: number;
  facingY: number;
  fleeCooldown: number;
  alerted: boolean;
  hopPhase: number;
  points: number;
};

export type ArenaRock = {
  x: number;
  y: number;
  telegraphTimer: number;
  solid: boolean;
  seed: number;
};

export type SerpentParticle = {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
};

export type FloatingScore = {
  active: boolean;
  x: number;
  y: number;
  text: string;
  life: number;
  maxLife: number;
  color: string;
};

export type PreyAiTier = 0 | 1 | 2 | 3 | 4;

export type DifficultyProfile = {
  intensity: number;
  aiTier: PreyAiTier;
  stepInterval: number;
  senseRadius: number;
  fleeIntervalSteps: number;
  smartness: number;
  maxRocks: number;
  rarePreyChance: number;
};

export type SerpentSoundEvent =
  | 'turn'
  | 'eat'
  | 'eatRare'
  | 'flee'
  | 'rock'
  | 'boost'
  | 'boostDenied'
  | 'hit'
  | 'restart';

export type SerpentWorldState = {
  wildlife: WildlifeState;
  gridSize: number;
  gridCols: number;
  gridRows: number;
  segments: GridPoint[];
  prevSegments: GridPoint[];
  dir: GridPoint;
  dirQueue: GridPoint[];
  moveTimer: number;
  moveProgress: number;
  prey: PreyEntity;
  rocks: ArenaRock[];
  score: number;
  highScore: number;
  eatenCount: number;
  streak: number;
  streakTimer: number;
  elapsedTime: number;
  digestPulse: number;
  tonguePhase: number;
  boostTimer: number;
  boostDurationMax: number;
  boostCooldown: number;
  boostDeniedFlash: number;
  lungeFlashTimer: number;
  lungeFrom: GridPoint | null;
  lungeTo: GridPoint | null;
  lungeSteps: number;
  panicHopCooldown: number;
  hitstopTimer: number;
  shakeTrauma: number;
  gameOver: boolean;
  gameOverLock: number;
  particles: SerpentParticle[];
  floatingScores: FloatingScore[];
  rngState: number;
};
