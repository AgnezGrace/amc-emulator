export type ShapeMatrix = readonly (readonly number[])[];

export type TetrominoId = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export type BlockColorPalette = {
  main: string;
  light: string;
  dark: string;
  glow: string;
};

export type BlockParticle = {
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

export type DropTrail = {
  active: boolean;
  x: number;
  topY: number;
  bottomY: number;
  width: number;
  life: number;
  maxLife: number;
  color: string;
};

export type ClearFlashRow = {
  row: number;
  timer: number;
  maxTimer: number;
};

export type BlockCallout = {
  active: boolean;
  text: string;
  subText: string;
  x: number;
  y: number;
  life: number;
  maxLife: number;
  color: string;
};

export type BlockSoundEvent =
  | 'move'
  | 'rotate'
  | 'softDrop'
  | 'hardDrop'
  | 'lock'
  | 'clear'
  | 'quad'
  | 'levelUp'
  | 'gameOver'
  | 'restart';

export type BlockStackWorld = {
  board: number[][];
  pieceId: TetrominoId;
  pieceMatrix: number[][];
  pieceX: number;
  pieceY: number;
  nextQueue: TetrominoId[];
  bag: TetrominoId[];
  score: number;
  highScore: number;
  lines: number;
  level: number;
  combo: number;
  backToBack: boolean;
  dropTimer: number;
  lockTimer: number;
  lockResets: number;
  dasTimer: number;
  dasDir: -1 | 0 | 1;
  softDropTimer: number;
  boardKickY: number;
  shakeTrauma: number;
  elapsed: number;
  gameOver: boolean;
  gameOverLock: number;
  clearFlashes: ClearFlashRow[];
  dropTrails: DropTrail[];
  particles: BlockParticle[];
  callouts: BlockCallout[];
  rngState: number;
};
