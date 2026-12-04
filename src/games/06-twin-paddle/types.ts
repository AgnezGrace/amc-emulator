export type BrickTone = 'cyan' | 'sky' | 'cobalt' | 'violet' | 'emerald' | 'rose' | 'titanium';

export type PowerUpKind = 'wide' | 'multiball' | 'pierce' | 'life';

export type BrickCell = {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  hp: number;
  maxHp: number;
  tone: BrickTone;
  points: number;
  guaranteedPower: boolean;
  hitFlash: number;
};

export type BallTrailPoint = {
  x: number;
  y: number;
};

export type BallEntity = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  stuck: boolean;
  stuckOffset: number;
  trail: BallTrailPoint[];
};

export type PowerUpDrop = {
  active: boolean;
  x: number;
  y: number;
  vy: number;
  kind: PowerUpKind;
  phase: number;
};

export type BrickParticle = {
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

export type FloatingPopup = {
  active: boolean;
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
};

export type PaddleSoundEvent =
  | 'wall'
  | 'paddle'
  | 'brick'
  | 'armor'
  | 'powerup'
  | 'waveClear'
  | 'lifeLost'
  | 'gameOver'
  | 'restart';

export type TwinPaddleWorld = {
  paddleX: number;
  paddleVx: number;
  paddleW: number;
  targetPaddleW: number;
  paddleRecoil: number;
  paddleFlash: number;
  balls: BallEntity[];
  bricks: BrickCell[];
  powerUps: PowerUpDrop[];
  particles: BrickParticle[];
  popups: FloatingPopup[];
  score: number;
  highScore: number;
  lives: number;
  level: number;
  combo: number;
  wideTimer: number;
  pierceTimer: number;
  serveTimer: number;
  waveBannerTimer: number;
  hitstopTimer: number;
  shakeTrauma: number;
  elapsed: number;
  gameOver: boolean;
  gameOverLock: number;
  rngState: number;
};
