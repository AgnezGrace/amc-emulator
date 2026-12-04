import { hasAnyJustPressed, type AmcInputState } from '../../types/amc';

export type EnemyKind = 'scout' | 'diver' | 'carrier' | 'alpha';
export type PowerUpKind = 'power' | 'speed' | 'shield' | 'heal';
export type ProjectileVisual =
  | 'shot1'
  | 'shot2'
  | 'shot3'
  | 'shot5'
  | 'shotMissile'
  | 'vfxCrescent'
  | 'shotOrb';

export interface EnemyEntity {
  id: number;
  rowIndex: number;
  dodge?: { fromX: number; toX: number; elapsed: number };
  x: number;
  y: number;
  vx: number;
  vy: number;
  hp: number;
  maxHp: number;
  kind: EnemyKind;
  fireCd: number;
  telegraph: number;
  flash: number;
  phase: number;
  radius: number;
}

export interface BossEntity {
  active: boolean;
  x: number;
  y: number;
  targetY: number;
  vx: number;
  hp: number;
  maxHp: number;
  fireCd: number;
  burstStep: number;
  flash: number;
  entering: boolean;
  defeatTimer: number;
}

export interface ProjectileEntity {
  x: number;
  y: number;
  vx: number;
  vy: number;
  friendly: boolean;
  active: boolean;
  damage: number;
  pierce: number;
  radius: number;
  visual: ProjectileVisual;
  homing: boolean;
}

export interface PowerUpEntity {
  x: number;
  y: number;
  vy: number;
  kind: PowerUpKind;
  age: number;
  active: boolean;
}

export interface ExplosionEntity {
  x: number;
  y: number;
  age: number;
  duration: number;
  scale: number;
  active: boolean;
}

export interface FlareEntity {
  x: number;
  y: number;
  age: number;
  duration: number;
  scale: number;
  rotation: number;
  active: boolean;
}

export interface StarBreakerSoundEvents {
  shot: boolean;
  heavyShot: boolean;
  crescent: boolean;
  enemyHit: boolean;
  enemyKill: boolean;
  bossKill: boolean;
  playerHit: boolean;
  shieldBreak: boolean;
  pickup: boolean;
  waveClear: boolean;
  click: boolean;
  select: boolean;
}

export interface StarBreakerState {
  score: number;
  highScore: number;
  wave: number;
  lives: number;
  powerLevel: 1 | 2 | 3 | 4;
  weaponMode: 0 | 1;
  laserEndY: number | null;
  shieldActive: boolean;
  overdriveTimer: number;
  paused: boolean;
  gameOver: boolean;
  gameOverLock: number;
  px: number;
  py: number;
  bank: number;
  thrustLevel: number;
  beamBurstTimer: number;
  specialCd: number;
  specialMaxCd: number;
  invuln: number;
  fireCd: number;
  hitstop: number;
  shake: number;
  elapsed: number;
  waveBannerTimer: number;
  nextEnemyId: number;
  enemies: EnemyEntity[];
  boss: BossEntity;
  projectiles: ProjectileEntity[];
  powerUps: PowerUpEntity[];
  explosions: ExplosionEntity[];
  flares: FlareEntity[];
}

export function createEmptySoundEvents(): StarBreakerSoundEvents {
  return {
    shot: false,
    heavyShot: false,
    crescent: false,
    enemyHit: false,
    enemyKill: false,
    bossKill: false,
    playerHit: false,
    shieldBreak: false,
    pickup: false,
    waveClear: false,
    click: false,
    select: false,
  };
}

function createEmptyBoss(): BossEntity {
  return {
    active: false,
    x: 0.5,
    y: -0.18,
    targetY: 0.21,
    vx: 0.16,
    hp: 0,
    maxHp: 1,
    fireCd: 1.2,
    burstStep: 0,
    flash: 0,
    entering: false,
    defeatTimer: 0,
  };
}

export function createStarBreakerState(): StarBreakerState {
  const state: StarBreakerState = {
    score: 0,
    highScore: 0,
    wave: 1,
    lives: 3,
    powerLevel: 1,
    weaponMode: 0,
    laserEndY: null,
    shieldActive: false,
    overdriveTimer: 0,
    paused: false,
    gameOver: false,
    gameOverLock: 0,
    px: 0.5,
    py: 0.84,
    bank: 0,
    thrustLevel: 1,
    beamBurstTimer: 0,
    specialCd: 0,
    specialMaxCd: 3.4,
    invuln: 0,
    fireCd: 0,
    hitstop: 0,
    shake: 0,
    elapsed: 0,
    waveBannerTimer: 1.4,
    nextEnemyId: 1,
    enemies: [],
    boss: createEmptyBoss(),
    projectiles: Array.from({ length: 72 }, () => ({
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      friendly: true,
      active: false,
      damage: 1,
      pierce: 0,
      radius: 0.025,
      visual: 'shot1',
      homing: false,
    })),
    powerUps: Array.from({ length: 12 }, () => ({
      x: 0,
      y: 0,
      vy: 0.18,
      kind: 'power',
      age: 0,
      active: false,
    })),
    explosions: Array.from({ length: 28 }, () => ({
      x: 0,
      y: 0,
      age: 0,
      duration: 0.42,
      scale: 1,
      active: false,
    })),
    flares: Array.from({ length: 24 }, () => ({
      x: 0,
      y: 0,
      age: 0,
      duration: 0.22,
      scale: 1,
      rotation: 0,
      active: false,
    })),
  };
  spawnWave(state, 1, Math.random);
  return state;
}

function spawnProjectile(
  state: StarBreakerState,
  x: number,
  y: number,
  vx: number,
  vy: number,
  friendly: boolean,
  visual: ProjectileVisual,
  damage: number,
  radius: number,
  pierce = 0,
  homing = false
): void {
  for (const p of state.projectiles) {
    if (!p.active) {
      p.x = x;
      p.y = y;
      p.vx = vx;
      p.vy = vy;
      p.friendly = friendly;
      p.active = true;
      p.damage = damage;
      p.pierce = pierce;
      p.radius = radius;
      p.visual = visual;
      p.homing = homing;
      return;
    }
  }
}

export function spawnExplosion(
  state: StarBreakerState,
  x: number,
  y: number,
  scale = 1,
  duration = 0.44
): void {
  for (const exp of state.explosions) {
    if (!exp.active) {
      exp.x = x;
      exp.y = y;
      exp.age = 0;
      exp.duration = duration;
      exp.scale = scale;
      exp.active = true;
      return;
    }
  }
  const slot = state.explosions[0];
  slot.x = x;
  slot.y = y;
  slot.age = 0;
  slot.duration = duration;
  slot.scale = scale;
  slot.active = true;
}

function spawnFlare(
  state: StarBreakerState,
  x: number,
  y: number,
  scale = 1,
  duration = 0.2,
  rng: () => number = Math.random
): void {
  for (const fl of state.flares) {
    if (!fl.active) {
      fl.x = x;
      fl.y = y;
      fl.age = 0;
      fl.duration = duration;
      fl.scale = scale;
      fl.rotation = rng() * Math.PI;
      fl.active = true;
      return;
    }
  }
}

export function spawnPowerUp(
  state: StarBreakerState,
  x: number,
  y: number,
  kind: PowerUpKind
): void {
  for (const pu of state.powerUps) {
    if (!pu.active) {
      pu.x = Math.max(0.12, Math.min(0.88, x));
      pu.y = y;
      pu.vy = 0.17;
      pu.kind = kind;
      pu.age = 0;
      pu.active = true;
      return;
    }
  }
}

function chooseDropKind(state: StarBreakerState, rng: () => number): PowerUpKind {
  const roll = rng();
  if (state.lives <= 2 && roll < 0.3) {
    return 'heal';
  }
  if (!state.shieldActive && roll < 0.5) {
    return 'shield';
  }
  if (state.powerLevel < 4 && roll < 0.8) {
    return 'power';
  }
  if (roll < 0.65) {
    return 'speed';
  }
  return roll < 0.85 ? 'shield' : 'heal';
}

export function spawnWave(
  state: StarBreakerState,
  waveNum: number,
  rng: () => number = Math.random
): void {
  state.enemies = [];
  state.boss = createEmptyBoss();
  state.waveBannerTimer = 1.35;
  state.laserEndY = null;

  if (waveNum % 3 === 0) {
    const bossHp = 32 + waveNum * 10;
    state.boss = {
      active: true,
      x: 0.5,
      y: -0.16,
      targetY: 0.21,
      vx: 0.16 + Math.min(0.12, waveNum * 0.014),
      hp: bossHp,
      maxHp: bossHp,
      fireCd: 1.1,
      burstStep: 0,
      flash: 0,
      entering: true,
      defeatTimer: 0,
    };

    for (let i = 0; i < 2; i += 1) {
      state.enemies.push({
        id: state.nextEnemyId++,
        rowIndex: -1,
        x: i === 0 ? 0.2 : 0.8,
        y: 0.38,
        vx: (i === 0 ? 1 : -1) * 0.14,
        vy: 0,
        hp: 3,
        maxHp: 3,
        kind: 'diver',
        fireCd: 1.8 + i * 0.7,
        telegraph: 0,
        flash: 0,
        phase: i * 1.9,
        radius: 0.048,
      });
    }
    return;
  }

  const cols = Math.min(5, 4 + Math.floor((waveNum - 1) / 3));
  const rowConfigs: Array<{ kind: EnemyKind; count: number; y: number; dir: number }> = [
    { kind: 'carrier', count: Math.min(4, 2 + Math.floor(waveNum / 2)), y: 0.12, dir: 1 },
    { kind: 'diver', count: cols, y: 0.245, dir: -1 },
    { kind: 'scout', count: cols, y: 0.365, dir: 1 },
  ];

  const alphaColumn = waveNum >= 4 ? Math.min(cols - 1, Math.floor(rng() * cols)) : -1;
  const baseSpeed = 0.095 + Math.min(0.11, waveNum * 0.012);
  for (let r = 0; r < rowConfigs.length; r += 1) {
    const cfg = rowConfigs[r];
    const span = cfg.count <= 2 ? 0.44 : 0.66;
    const startX = 0.5 - span / 2;
    const stepX = cfg.count > 1 ? span / (cfg.count - 1) : 0;
    const rowHp =
      cfg.kind === 'carrier'
        ? 3 + Math.floor(waveNum / 3)
        : cfg.kind === 'diver'
          ? 2
          : 1;

    for (let c = 0; c < cfg.count; c += 1) {
      const isAlpha = cfg.kind === 'scout' && c === alphaColumn;
      const x = startX + c * stepX;
      const hp = isAlpha ? 2 : rowHp;
      state.enemies.push({
        id: state.nextEnemyId++,
        rowIndex: isAlpha ? -1 : r,
        dodge: isAlpha ? { fromX: x, toX: x, elapsed: ALPHA_RECHARGE } : undefined,
        x,
        y: cfg.y + (isAlpha ? 0.08 : 0),
        vx: baseSpeed * cfg.dir,
        vy: 0,
        hp,
        maxHp: hp,
        kind: isAlpha ? 'alpha' : cfg.kind,
        fireCd: 1.5 + rng() * 2.2,
        telegraph: 0,
        flash: 0,
        phase: c * 0.85 + r * 1.4,
        radius: cfg.kind === 'carrier' ? 0.056 : 0.045,
      });
    }
  }
}

export function resetStarBreakerState(
  state: StarBreakerState,
  rng: () => number = Math.random
): void {
  state.score = 0;
  state.wave = 1;
  state.lives = 3;
  state.powerLevel = 1;
  state.weaponMode = 0;
  state.shieldActive = false;
  state.overdriveTimer = 0;
  state.paused = false;
  state.gameOver = false;
  state.gameOverLock = 0;
  state.px = 0.5;
  state.py = 0.84;
  state.bank = 0;
  state.thrustLevel = 1;
  state.beamBurstTimer = 0;
  state.specialCd = 0;
  state.invuln = 0;
  state.fireCd = 0;
  state.hitstop = 0;
  state.shake = 0;
  state.elapsed = 0;
  for (const p of state.projectiles) p.active = false;
  for (const pu of state.powerUps) pu.active = false;
  for (const ex of state.explosions) ex.active = false;
  for (const fl of state.flares) fl.active = false;
  spawnWave(state, 1, rng);
}

export function serializeStarBreaker(state: StarBreakerState): Record<string, unknown> {
  return {
    score: state.score,
    highScore: state.highScore,
    wave: state.wave,
    lives: state.lives,
    powerLevel: state.powerLevel,
    weaponMode: state.weaponMode,
    shieldActive: state.shieldActive,
  };
}

export function deserializeStarBreaker(
  state: StarBreakerState,
  saved: Record<string, unknown>,
  rng: () => number = Math.random
): boolean {
  if (typeof saved.score !== 'number' || typeof saved.wave !== 'number') {
    return false;
  }
  state.score = Math.max(0, Math.round(saved.score));
  state.highScore = Math.max(
    state.highScore,
    typeof saved.highScore === 'number' ? Math.round(saved.highScore) : state.score
  );
  state.wave = Math.max(1, Math.min(99, Math.round(saved.wave)));
  state.fireCd = 0;
  state.lives =
    typeof saved.lives === 'number'
      ? Math.max(1, Math.min(5, Math.round(saved.lives)))
      : 3;
  const savedPower = typeof saved.powerLevel === 'number' ? Math.round(saved.powerLevel) : 1;
  state.powerLevel = Math.max(1, Math.min(4, savedPower)) as 1 | 2 | 3 | 4;
  state.weaponMode = saved.weaponMode === 1 ? 1 : 0;
  state.shieldActive = saved.shieldActive === true;
  state.overdriveTimer = 0;
  state.gameOver = false;
  state.gameOverLock = 0;
  state.paused = false;
  state.px = 0.5;
  state.py = 0.84;
  state.invuln = 0.8;
  state.specialCd = 0;
  for (const p of state.projectiles) p.active = false;
  for (const pu of state.powerUps) pu.active = false;
  for (const ex of state.explosions) ex.active = false;
  for (const fl of state.flares) fl.active = false;
  spawnWave(state, state.wave, rng);
  return true;
}

function applyPlayerDamage(
  state: StarBreakerState,
  sounds: StarBreakerSoundEvents,
  rng: () => number
): void {
  if (state.invuln > 0) {
    return;
  }
  if (state.shieldActive) {
    state.shieldActive = false;
    state.invuln = 1.0;
    state.shake = 0.55;
    state.hitstop = 0.04;
    spawnFlare(state, state.px, state.py, 1.8, 0.28, rng);
    sounds.shieldBreak = true;
    return;
  }

  state.lives -= 1;
  state.powerLevel = Math.max(1, state.powerLevel - 1) as 1 | 2 | 3 | 4;
  state.invuln = 1.4;
  state.hitstop = 0.06;
  state.shake = 0.9;
  spawnExplosion(state, state.px, state.py, 1.15, 0.45);
  sounds.playerHit = true;

  if (state.lives <= 0) {
    state.gameOver = true;
    state.gameOverLock = 0.32;
  }
}

function applyPowerUp(
  state: StarBreakerState,
  kind: PowerUpKind,
  sounds: StarBreakerSoundEvents,
  rng: () => number
): void {
  sounds.pickup = true;
  spawnFlare(state, state.px, state.py, 1.45, 0.24, rng);
  if (kind === 'power') {
    if (state.powerLevel < 4) {
      state.powerLevel = (state.powerLevel + 1) as 1 | 2 | 3 | 4;
      state.score += 150;
    } else {
      state.score += 350;
    }
  } else if (kind === 'speed') {
    state.overdriveTimer = Math.min(12, state.overdriveTimer + 8);
    state.score += 200;
  } else if (kind === 'shield') {
    state.shieldActive = true;
    state.score += 150;
  } else {
    if (state.lives < 5) {
      state.lives += 1;
      state.score += 150;
    } else {
      state.score += 400;
    }
  }
  state.highScore = Math.max(state.highScore, state.score);
}

const ENEMY_SCORE: Record<EnemyKind, number> = { scout: 80, diver: 120, alpha: 150, carrier: 180 };

function damageEnemy(
  state: StarBreakerState, e: EnemyEntity, damage: number, x: number, y: number,
  sounds: StarBreakerSoundEvents, rng: () => number
): void {
  e.hp -= damage;
  e.flash = 0.09;
  spawnFlare(state, x, y, 0.85, 0.16, rng);
  if (e.hp <= 0) {
    const pts = ENEMY_SCORE[e.kind];
    state.score += pts;
    state.highScore = Math.max(state.highScore, state.score);
    spawnExplosion(state, e.x, e.y, e.kind === 'carrier' ? 1.25 : 0.95);
    const dropChance = e.kind === 'carrier' ? 0.42 : 0.14;
    if (rng() < dropChance) {
      spawnPowerUp(state, e.x, e.y, chooseDropKind(state, rng));
    }
    state.enemies.splice(state.enemies.indexOf(e), 1);
    state.hitstop = 0.025;
    state.shake = Math.max(state.shake, 0.32);
    sounds.enemyKill = true;
  } else {
    sounds.enemyHit = true;
  }
}

function damageBoss(
  state: StarBreakerState, damage: number, x: number, y: number,
  sounds: StarBreakerSoundEvents, rng: () => number
): void {
  state.boss.hp -= damage;
  state.boss.flash = 0.08;
  spawnFlare(state, x, y, 0.95, 0.16, rng);
  if (state.boss.hp <= 0) {
    state.boss.hp = 0;
    state.boss.defeatTimer = 0.85;
    state.shake = 0.8;
    sounds.enemyKill = true;
  } else {
    sounds.enemyHit = true;
  }
}

export const LASER_HALF_WIDTH = 0.008;

function traceLaser(
  state: StarBreakerState,
  pulsePower: StarBreakerState['powerLevel'] | null,
  sounds: StarBreakerSoundEvents,
  rng: () => number
): number {
  const hits: { target: EnemyEntity | BossEntity; y: number }[] = [];
  for (const enemy of state.enemies) {
    if (Math.abs(enemy.x - state.px) > enemy.radius + LASER_HALF_WIDTH ||
        enemy.y - enemy.radius >= state.py || enemy.y + enemy.radius <= 0) continue;
    hits.push({ target: enemy, y: Math.min(state.py, enemy.y + enemy.radius) });
  }

  const boss = state.boss;
  if (boss.active && boss.defeatTimer <= 0 && Math.abs(boss.x - state.px) <= 0.2 + LASER_HALF_WIDTH &&
      boss.y - 0.11 < state.py && boss.y + 0.11 > 0) {
    hits.push({ target: boss, y: Math.min(state.py, boss.y + 0.11) });
  }

  hits.sort((a, b) => b.y - a.y);
  const power = pulsePower ?? state.powerLevel;
  const targetLimit = power === 4 ? 3 : 2;
  const damage = power >= 2 ? 3 : 2;
  for (let i = 0; i < hits.length; i++) {
    const { target, y } = hits[i];
    if ('kind' in target) {
      if (pulsePower !== null) damageEnemy(state, target, damage, state.px, y, sounds, rng);
      if (i + 1 === targetLimit) return y;
    } else {
      if (pulsePower !== null && !boss.entering) damageBoss(state, damage, state.px, y, sounds, rng);
      return y;
    }
  }
  return 0;
}

export const ALPHA_DASH_TIME = 0.18;
const ALPHA_RECHARGE = ALPHA_DASH_TIME + 1.1;
const ALPHA_DASH_DISTANCE = 0.16;

function moveAlpha(enemy: EnemyEntity, shots: readonly ProjectileEntity[], dt: number, laserX: number | null): void {
  const dodge = enemy.dodge;
  if (!dodge) return;

  if (dodge.elapsed >= ALPHA_RECHARGE) {
    let soonest = 0.24;
    let crossingX: number | undefined;
    for (const shot of shots) {
      if (!shot.active || !shot.friendly || shot.vy >= 0) continue;
      const time = (enemy.y - shot.y) / shot.vy;
      if (time <= 0 || time >= soonest) continue;
      const shotX = shot.x + shot.vx * time;
      const patrolX = enemy.x + enemy.vx * time;
      if (Math.abs(shotX - patrolX) > enemy.radius + shot.radius) continue;
      soonest = time;
      crossingX = shotX;
    }
    if (laserX !== null && Math.abs(enemy.x - laserX) < enemy.radius + LASER_HALF_WIDTH) {
      crossingX = laserX;
    }
    if (crossingX !== undefined) {
      let direction = Math.sign(enemy.x - crossingX) || Math.sign(enemy.vx);
      if (enemy.x + direction * ALPHA_DASH_DISTANCE < 0.09 ||
          enemy.x + direction * ALPHA_DASH_DISTANCE > 0.91) direction *= -1;
      dodge.fromX = enemy.x;
      dodge.toX = enemy.x + direction * ALPHA_DASH_DISTANCE;
      dodge.elapsed = 0;
    }
  }

  const elapsed = dodge.elapsed;
  dodge.elapsed = Math.min(ALPHA_RECHARGE, elapsed + dt);
  if (elapsed < ALPHA_DASH_TIME) {
    const t = Math.min(1, dodge.elapsed / ALPHA_DASH_TIME);
    enemy.x = dodge.fromX + (dodge.toX - dodge.fromX) * t * (2 - t);
  } else if (dodge.elapsed >= ALPHA_DASH_TIME + 0.32) {
    // Hold the landing briefly, then drift while the engines recharge.
    enemy.x += enemy.vx * dt;
    if (enemy.x <= 0.09 || enemy.x >= 0.91) {
      enemy.x = Math.max(0.09, Math.min(0.91, enemy.x));
      enemy.vx *= -1;
    }
  }
}

export function stepStarBreaker(
  state: StarBreakerState,
  dt: number,
  input: AmcInputState,
  rng: () => number = Math.random
): StarBreakerSoundEvents {
  const sounds = createEmptySoundEvents();
  const safeDt = Math.min(0.05, Math.max(0, dt));

  if (state.gameOver) {
    state.laserEndY = null;
    state.gameOverLock = Math.max(0, state.gameOverLock - safeDt);
    for (const ex of state.explosions) {
      if (ex.active) {
        ex.age += safeDt;
        if (ex.age >= ex.duration) ex.active = false;
      }
    }
    if (state.gameOverLock <= 0 && hasAnyJustPressed(input)) {
      sounds.select = true;
      resetStarBreakerState(state, rng);
    }
    return sounds;
  }

  if (input.justPressed.start) {
    state.laserEndY = null;
    state.paused = !state.paused;
    sounds.click = true;
    return sounds;
  }

  if (state.paused) {
    return sounds;
  }

  if (input.justPressed.select) {
    state.weaponMode = state.weaponMode === 0 ? 1 : 0;
    sounds.click = true;
  }

  const triggerDown = input.held.a || input.justPressed.a;
  const laserHeld = state.weaponMode === 1 && triggerDown;
  if (!laserHeld) state.laserEndY = null;

  state.shake = Math.max(0, state.shake - safeDt * 4.2);
  state.waveBannerTimer = Math.max(0, state.waveBannerTimer - safeDt);
  state.beamBurstTimer = Math.max(0, state.beamBurstTimer - safeDt);

  for (const ex of state.explosions) {
    if (ex.active) {
      ex.age += safeDt;
      if (ex.age >= ex.duration) ex.active = false;
    }
  }
  for (const fl of state.flares) {
    if (fl.active) {
      fl.age += safeDt;
      fl.rotation += safeDt * 5.2;
      if (fl.age >= fl.duration) fl.active = false;
    }
  }

  if (state.hitstop > 0) {
    state.hitstop -= safeDt;
    return sounds;
  }

  state.elapsed += safeDt;
  state.fireCd = Math.max(0, state.fireCd - safeDt);
  state.specialCd = Math.max(0, state.specialCd - safeDt);
  state.invuln = Math.max(0, state.invuln - safeDt);
  state.overdriveTimer = Math.max(0, state.overdriveTimer - safeDt);

  const overdriveBoost = state.overdriveTimer > 0 ? 1.28 : 1;
  const moveSpeed = 0.64 * overdriveBoost;
  let dx = 0;
  let dy = 0;
  if (input.held.left) dx -= 1;
  if (input.held.right) dx += 1;
  if (input.held.up) dy -= 1;
  if (input.held.down) dy += 1;
  if (dx !== 0 && dy !== 0) {
    dx *= 0.7071;
    dy *= 0.7071;
  }

  const targetBank = dx * 0.22;
  state.bank += (targetBank - state.bank) * Math.min(1, safeDt * 14);

  const targetThrust =
    state.beamBurstTimer > 0 || state.overdriveTimer > 0
      ? 3
      : dy < -0.1
        ? 3
        : dx !== 0 || input.held.a
          ? 2
          : dy > 0.1
            ? 0
            : 1;
  state.thrustLevel = targetThrust;

  if (input.justPressed.b && state.specialCd <= 0) {
    state.specialCd = state.specialMaxCd;
    state.invuln = Math.max(state.invuln, 0.36);
    state.beamBurstTimer = 0.34;
    state.shake = Math.max(state.shake, 0.35);
    if (dx !== 0) {
      state.px = Math.max(0.09, Math.min(0.91, state.px + Math.sign(dx) * 0.13));
    }
    spawnProjectile(
      state,
      state.px,
      state.py - 0.06,
      0,
      -0.88,
      true,
      'vfxCrescent',
      4 + state.powerLevel,
      0.11,
      4,
      false
    );
    spawnFlare(state, state.px, state.py - 0.03, 1.35, 0.22, rng);
    sounds.crescent = true;
  }

  state.px = Math.max(0.09, Math.min(0.91, state.px + dx * moveSpeed * safeDt));
  state.py = Math.max(0.56, Math.min(0.89, state.py + dy * moveSpeed * 0.78 * safeDt));

  const fireNow = triggerDown && state.fireCd <= 0;
  const laserPulsePower = laserHeld && fireNow ? state.powerLevel : null;
  if (fireNow) {
    const rateMult = state.overdriveTimer > 0 ? 0.7 : 1;
    if (state.weaponMode === 0) {
      if (state.powerLevel === 1) {
        state.fireCd = 0.2 * rateMult;
        spawnProjectile(state, state.px, state.py - 0.06, 0, -1.12, true, 'shot1', 1, 0.026);
      } else if (state.powerLevel === 2) {
        state.fireCd = 0.21 * rateMult;
        spawnProjectile(state, state.px, state.py - 0.06, 0, -1.12, true, 'shot2', 2, 0.044);
      } else if (state.powerLevel === 3) {
        state.fireCd = 0.22 * rateMult;
        spawnProjectile(state, state.px, state.py - 0.06, 0, -1.14, true, 'shot3', 3, 0.056);
      } else {
        state.fireCd = 0.23 * rateMult;
        spawnProjectile(state, state.px, state.py - 0.06, 0, -1.12, true, 'shot5', 4, 0.078);
        spawnProjectile(state, state.px - 0.045, state.py - 0.05, -0.22, -1.04, true, 'shot1', 1, 0.024);
        spawnProjectile(state, state.px + 0.045, state.py - 0.05, 0.22, -1.04, true, 'shot1', 1, 0.024);
      }
      sounds.shot = true;
    } else {
      state.fireCd = (state.powerLevel >= 3 ? 0.28 : 0.3) * rateMult;
      if (state.powerLevel >= 3) {
        spawnProjectile(
          state,
          state.px - 0.055,
          state.py - 0.03,
          -0.16,
          -0.78,
          true,
          'shotMissile',
          2,
          0.032,
          0,
          true
        );
        spawnProjectile(
          state,
          state.px + 0.055,
          state.py - 0.03,
          0.16,
          -0.78,
          true,
          'shotMissile',
          2,
          0.032,
          0,
          true
        );
      }
      sounds.heavyShot = true;
    }
  }

  const rowHitLeft = new Set<number>();
  const rowHitRight = new Set<number>();
  for (const e of state.enemies) {
    if (e.rowIndex >= 0) {
      const nextX = e.x + e.vx * safeDt;
      if (nextX < 0.09 && e.vx < 0) rowHitLeft.add(e.rowIndex);
      if (nextX > 0.91 && e.vx > 0) rowHitRight.add(e.rowIndex);
    }
  }

  let activeEnemyAttackTokens = state.boss.active ? 1 : 2 + Math.floor(state.wave / 4);
  for (let i = state.enemies.length - 1; i >= 0; i -= 1) {
    const e = state.enemies[i];
    e.flash = Math.max(0, e.flash - safeDt);
    e.phase += safeDt * 3.4;

    if (e.kind === 'alpha') {
      const canSeeLaser = laserHeld && state.laserEndY !== null &&
        state.laserEndY <= e.y + e.radius && e.y < state.py;
      moveAlpha(e, state.projectiles, safeDt, canSeeLaser ? state.px : null);
    } else if (e.rowIndex >= 0) {
      if (rowHitLeft.has(e.rowIndex) || rowHitRight.has(e.rowIndex)) {
        e.vx *= -1;
        e.y += 0.022;
      }
      e.x += e.vx * safeDt;
      if (e.kind === 'diver') {
        e.y += Math.sin(e.phase) * 0.045 * safeDt;
      }
      if (e.y > 0.72) e.y = 0.13;
    } else {
      e.x += e.vx * safeDt;
      e.y += Math.sin(e.phase) * 0.055 * safeDt;
      if (e.x < 0.1 || e.x > 0.9) {
        e.vx *= -1;
      }
    }

    if (e.telegraph > 0) {
      e.telegraph -= safeDt;
      if (e.telegraph <= 0 && e.y > 0.04) {
        const speed = 0.48 + Math.min(0.24, state.wave * 0.025);
        if (e.kind === 'carrier') {
          const aimX = state.px - e.x;
          const aimY = Math.max(0.18, state.py - e.y);
          const len = Math.hypot(aimX, aimY) || 1;
          spawnProjectile(
            state,
            e.x,
            e.y + 0.04,
            (aimX / len) * speed * 0.78,
            (aimY / len) * speed,
            false,
            'shotOrb',
            1,
            0.026
          );
        } else {
          spawnProjectile(state, e.x, e.y + 0.04, 0, speed, false, 'shotOrb', 1, 0.025);
        }
      }
    } else {
      e.fireCd -= safeDt;
      if (e.fireCd <= 0 && activeEnemyAttackTokens > 0 && state.elapsed > 1.8 && e.y > 0.05) {
        activeEnemyAttackTokens -= 1;
        e.telegraph = 0.34;
        e.fireCd = Math.max(1.1, 2.7 - state.wave * 0.12) + rng() * 1.3;
      }
    }

    if (
      state.invuln <= 0 &&
      Math.hypot(e.x - state.px, e.y - state.py) < e.radius + 0.034
    ) {
      applyPlayerDamage(state, sounds, rng);
    }
  }

  if (state.boss.active) {
    const boss = state.boss;
    boss.flash = Math.max(0, boss.flash - safeDt);
    if (boss.defeatTimer > 0) {
      boss.defeatTimer -= safeDt;
      if (rng() < safeDt * 11) {
        spawnExplosion(
          state,
          boss.x + (rng() - 0.5) * 0.34,
          boss.y + (rng() - 0.5) * 0.16,
          0.95 + rng() * 0.55,
          0.42
        );
      }
      if (boss.defeatTimer <= 0) {
        boss.active = false;
        spawnExplosion(state, boss.x, boss.y, 2.1, 0.65);
        spawnPowerUp(state, boss.x - 0.08, boss.y + 0.04, 'power');
        spawnPowerUp(state, boss.x + 0.08, boss.y + 0.04, state.lives < 4 ? 'heal' : 'shield');
        state.score += 1500 + state.wave * 200;
        state.highScore = Math.max(state.highScore, state.score);
        state.shake = 1.0;
        sounds.bossKill = true;
      }
    } else if (boss.entering) {
      boss.y += 0.24 * safeDt;
      if (boss.y >= boss.targetY) {
        boss.y = boss.targetY;
        boss.entering = false;
      }
    } else {
      boss.x += boss.vx * safeDt;
      boss.y = boss.targetY + Math.sin(state.elapsed * 1.9) * 0.025;
      if (boss.x < 0.24 || boss.x > 0.76) {
        boss.vx *= -1;
        boss.x = Math.max(0.24, Math.min(0.76, boss.x));
      }
      boss.fireCd -= safeDt;
      if (boss.fireCd <= 0) {
        boss.burstStep = (boss.burstStep + 1) % 3;
        const speed = 0.52 + Math.min(0.2, state.wave * 0.02);
        if (boss.burstStep === 0) {
          for (const spread of [-0.26, -0.13, 0, 0.13, 0.26]) {
            spawnProjectile(
              state,
              boss.x,
              boss.y + 0.11,
              spread,
              speed,
              false,
              'shotOrb',
              1,
              0.027
            );
          }
          boss.fireCd = 1.45;
        } else {
          for (const offset of [-0.14, 0.14]) {
            const aimX = state.px - (boss.x + offset);
            const aimY = Math.max(0.2, state.py - (boss.y + 0.08));
            const len = Math.hypot(aimX, aimY) || 1;
            spawnProjectile(
              state,
              boss.x + offset,
              boss.y + 0.09,
              (aimX / len) * speed * 0.85,
              (aimY / len) * speed,
              false,
              'shotOrb',
              1,
              0.028
            );
          }
          boss.fireCd = 0.95;
        }
      }
    }
  }

  if (laserHeld && !state.gameOver) {
    state.laserEndY = traceLaser(state, laserPulsePower, sounds, rng);
  }

  for (const p of state.projectiles) {
    if (!p.active) continue;

    if (p.homing && p.friendly) {
      let targetX: number | null = null;
      let targetY: number | null = null;
      let bestDist = Infinity;
      if (state.boss.active && state.boss.defeatTimer <= 0) {
        targetX = state.boss.x;
        targetY = state.boss.y;
        bestDist = Math.hypot(targetX - p.x, targetY - p.y);
      }
      for (const e of state.enemies) {
        const d = Math.hypot(e.x - p.x, e.y - p.y);
        if (d < bestDist) {
          bestDist = d;
          targetX = e.x;
          targetY = e.y;
        }
      }
      if (targetX !== null && targetY !== null && bestDist > 0.02) {
        const desiredVx = ((targetX - p.x) / bestDist) * 0.86;
        const desiredVy = ((targetY - p.y) / bestDist) * 0.86;
        p.vx += (desiredVx - p.vx) * Math.min(1, safeDt * 6.5);
        p.vy += (desiredVy - p.vy) * Math.min(1, safeDt * 6.5);
      }
    }

    p.x += p.vx * safeDt;
    p.y += p.vy * safeDt;

    if (p.y < -0.1 || p.y > 1.08 || p.x < -0.08 || p.x > 1.08) {
      p.active = false;
      continue;
    }

    if (p.friendly) {
      if (p.visual === 'vfxCrescent') {
        for (const other of state.projectiles) {
          if (
            other.active &&
            !other.friendly &&
            Math.hypot(other.x - p.x, other.y - p.y) < p.radius + other.radius
          ) {
            other.active = false;
            spawnFlare(state, other.x, other.y, 0.7, 0.14, rng);
          }
        }
      }

      let consumed = false;
      for (let i = state.enemies.length - 1; i >= 0; i -= 1) {
        const e = state.enemies[i];
        if (
          Math.abs(p.x - e.x) < e.radius + p.radius * 0.85 &&
          Math.abs(p.y - e.y) < e.radius + p.radius * 0.85
        ) {
          damageEnemy(state, e, p.damage, p.x, p.y, sounds, rng);
          if (p.pierce > 0) {
            p.pierce -= 1;
          } else {
            p.active = false;
            consumed = true;
          }

          if (consumed) break;
        }
      }

      if (
        p.active &&
        state.boss.active &&
        !state.boss.entering &&
        state.boss.defeatTimer <= 0 &&
        Math.abs(p.x - state.boss.x) < 0.2 + p.radius * 0.5 &&
        Math.abs(p.y - state.boss.y) < 0.11 + p.radius * 0.5
      ) {
        damageBoss(state, p.damage, p.x, p.y, sounds, rng);
        if (p.pierce > 0) {
          p.pierce -= 1;
        } else {
          p.active = false;
        }
      }
    } else if (
      state.invuln <= 0 &&
      Math.hypot(p.x - state.px, p.y - state.py) < 0.04 + p.radius * 0.5
    ) {
      p.active = false;
      applyPlayerDamage(state, sounds, rng);
    }
  }

  for (const pu of state.powerUps) {
    if (!pu.active) continue;
    pu.age += safeDt;
    pu.y += pu.vy * safeDt;
    if (pu.y > 1.06) {
      pu.active = false;
      continue;
    }
    if (Math.hypot(pu.x - state.px, pu.y - state.py) < 0.082) {
      pu.active = false;
      applyPowerUp(state, pu.kind, sounds, rng);
    }
  }

  if (state.gameOver) state.laserEndY = null;
  if (state.enemies.length === 0 && !state.boss.active) {
    state.wave += 1;
    spawnWave(state, state.wave, rng);
    if (laserHeld && !state.gameOver) state.laserEndY = traceLaser(state, null, sounds, rng);
    sounds.waveClear = true;
  }

  return sounds;
}
