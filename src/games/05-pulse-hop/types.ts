export type SeaZone = 'lagoon' | 'twilight' | 'abyss';

export type ReefGate = {
  x: number;
  gapY: number;
  gapH: number;
  passed: boolean;
  passFlash: number;
  variant: number;
  crystalHue: number;
};

export type BubbleParticle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  life: number;
  maxLife: number;
  wobblePhase: number;
};

export type SonarRing = {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  life: number;
  maxLife: number;
};

export type SparkParticle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
};

export type JellySilhouette = {
  x: number;
  y: number;
  scale: number;
  speed: number;
  phase: number;
};

export type PulseHopState = {
  y: number;
  vy: number;
  pitch: number;
  finKick: number;
  propAngle: number;
  score: number;
  best: number;
  started: boolean;
  gameOver: boolean;
  gameOverLock: number;
  shakeTimer: number;
  scorePulse: number;
  elapsed: number;
  scrollDistance: number;
  spawnTimer: number;
  gateCounter: number;
  gates: ReefGate[];
  bubbles: BubbleParticle[];
  rings: SonarRing[];
  sparks: SparkParticle[];
  jellies: JellySilhouette[];
};
