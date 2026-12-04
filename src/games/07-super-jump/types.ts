export const TILE_SIZE = 16;

export const TileType = {
  Empty: 0,
  Ground: 1,
  Brick: 2,
  QuestionCoin: 3,
  QuestionPower: 4,
  UsedBlock: 5,
  HardBlock: 6,
  PipeTopLeft: 7,
  PipeTopRight: 8,
  PipeBodyLeft: 9,
  PipeBodyRight: 10,
  FlagPole: 11,
  FlagTop: 12,
  Coin: 13,
} as const;

export type TileValue = (typeof TileType)[keyof typeof TileType];

export type HeroPowerState = 'small' | 'big' | 'fire';

export type EnemyKind = 'goomba' | 'koopa' | 'piranha';

export type EnemyEntity = {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  alive: boolean;
  stompedTimer: number;
  shellState: 'walking' | 'idle-shell' | 'sliding-shell';
  shellTimer: number;
  facing: -1 | 1;
  animTimer: number;
  baseY: number;
  phaseTimer: number;
  flipped: boolean;
};

export type PowerUpKind = 'mushroom' | 'fireflower';

export type PowerUpEntity = {
  id: number;
  kind: PowerUpKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  emergeY: number;
  emerging: boolean;
  active: boolean;
};

export type FireballEntity = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  active: boolean;
  bounces: number;
  spin: number;
};

export type BumpingTile = {
  col: number;
  row: number;
  offsetY: number;
  timer: number;
};

export type Particle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  gravity: number;
  active: boolean;
};

export type FloatingPopup = {
  x: number;
  y: number;
  vy: number;
  text: string;
  life: number;
  isCoin: boolean;
};

export type HeroEntity = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  facing: -1 | 1;
  grounded: boolean;
  coyoteTimer: number;
  jumpBufferTimer: number;
  jumpHeld: boolean;
  skidding: boolean;
  crouching: boolean;
  power: HeroPowerState;
  invulnTimer: number;
  fireCd: number;
  walkCycle: number;
  scaleX: number;
  scaleY: number;
  stompCombo: number;
  attackAnimTimer: number;
};

export type LevelTheme = 'overworld' | 'cavern';

export type EnemySpawnDef = {
  kind: EnemyKind;
  col: number;
  row: number;
};

export type LevelBlueprint = {
  id: string;
  label: string;
  theme: LevelTheme;
  cols: number;
  rows: number;
  spawnCol: number;
  spawnRow: number;
  flagCol: number;
  tiles: number[][];
  enemies: EnemySpawnDef[];
};

export type WorldPhase = 'playing' | 'paused' | 'dying' | 'flagpole' | 'stage-clear' | 'gameover';

export type MarioWorldState = {
  stageIndex: number;
  stageLabel: string;
  theme: LevelTheme;
  cols: number;
  rows: number;
  tiles: number[][];
  flagCol: number;
  flagY: number;
  hero: HeroEntity;
  enemies: EnemyEntity[];
  powerUps: PowerUpEntity[];
  fireballs: FireballEntity[];
  bumpingTiles: BumpingTile[];
  particles: Particle[];
  popups: FloatingPopup[];
  cameraX: number;
  score: number;
  highScore: number;
  coins: number;
  lives: number;
  timeLeft: number;
  phase: WorldPhase;
  phaseTimer: number;
  gameOverLock: number;
  hitstop: number;
  shake: number;
  elapsed: number;
  nextEntityId: number;
  particleCursor: number;
};
