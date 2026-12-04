import { hasAnyJustPressed, type AmcInputState } from '../../types/amc';
import type {
  BallEntity,
  BrickCell,
  BrickParticle,
  BrickTone,
  FloatingPopup,
  PaddleSoundEvent,
  PowerUpDrop,
  PowerUpKind,
  TwinPaddleWorld,
} from './types';

export const PLAYFIELD_TOP = 0.095;
export const PADDLE_Y = 0.875;
export const BASE_PADDLE_W = 0.24;
export const WIDE_PADDLE_W = 0.34;
export const BALL_RADIUS = 0.019;

const MAX_BALLS = 6;
const PARTICLE_POOL_SIZE = 96;
const POWERUP_POOL_SIZE = 10;
const POPUP_POOL_SIZE = 10;

export const BRICK_PALETTE: Record<
  BrickTone,
  { main: string; light: string; dark: string; glow: string }
> = {
  cyan: { main: '#06B6D4', light: '#67E8F9', dark: '#0E7490', glow: 'rgba(6, 182, 212, 0.35)' },
  sky: { main: '#38BDF8', light: '#BAE6FD', dark: '#0284C7', glow: 'rgba(56, 189, 248, 0.35)' },
  cobalt: { main: '#2563EB', light: '#93C5FD', dark: '#1D4ED8', glow: 'rgba(37, 99, 235, 0.35)' },
  violet: { main: '#8B5CF6', light: '#C4B5FD', dark: '#6D28D9', glow: 'rgba(139, 92, 246, 0.35)' },
  emerald: { main: '#10B981', light: '#6EE7B7', dark: '#047857', glow: 'rgba(16, 185, 129, 0.35)' },
  rose: { main: '#F43F5E', light: '#FDA4AF', dark: '#BE123C', glow: 'rgba(244, 63, 94, 0.35)' },
  titanium: { main: '#64748B', light: '#CBD5E1', dark: '#334155', glow: 'rgba(148, 163, 184, 0.32)' },
};

const ROW_TONES: readonly BrickTone[] = ['rose', 'violet', 'cobalt', 'sky', 'cyan', 'emerald'];

function nextRandom(world: TwinPaddleWorld): number {
  let t = (world.rngState + 0x6d2b79f5) | 0;
  world.rngState = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function computeBallBaseSpeed(level: number): number {
  const clamped = Math.max(1, level);
  return Math.min(0.86, 0.56 + (clamped - 1) * 0.042);
}

function normalizeBallVelocity(ball: BallEntity, targetSpeed: number): void {
  const mag = Math.hypot(ball.vx, ball.vy);
  if (mag <= 0.0001) {
    ball.vx = targetSpeed * 0.45;
    ball.vy = -targetSpeed * 0.89;
    return;
  }
  let nx = ball.vx / mag;
  let ny = ball.vy / mag;
  const minVy = 0.28;
  if (Math.abs(ny) < minVy) {
    ny = ny < 0 ? -minVy : minVy;
    const rem = Math.sqrt(Math.max(0.01, 1 - ny * ny));
    nx = nx < 0 ? -rem : rem;
  }
  ball.vx = nx * targetSpeed;
  ball.vy = ny * targetSpeed;
}

export function buildWaveBricks(level: number): BrickCell[] {
  const cols = 7;
  const rows = Math.min(6, 4 + Math.floor((level - 1) / 2));
  const padX = 0.055;
  const gapX = 0.014;
  const gapY = 0.014;
  const w = (1 - padX * 2 - gapX * (cols - 1)) / cols;
  const h = 0.039;
  const startY = PLAYFIELD_TOP + 0.035;
  const pattern = (level - 1) % 6;

  const bricks: BrickCell[] = [];
  let nextId = 1;

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      let include = true;
      let armored = false;
      let core = false;

      if (pattern === 0) {
        armored = r === rows - 1 && (c === 1 || c === cols - 2) && level >= 2;
        core = r === 1 && c === Math.floor(cols / 2);
      } else if (pattern === 1) {
        const dist = Math.abs(c - 3) + Math.abs(r - Math.floor(rows / 2));
        include = dist <= 3;
        armored = dist === 3;
        core = dist === 0;
      } else if (pattern === 2) {
        include = c !== 3 || r === 0 || r === rows - 1;
        armored = (c === 0 || c === cols - 1) && r % 2 === 1;
        core = r === 0 && c === 3;
      } else if (pattern === 3) {
        include = Math.abs(c - 3) <= r + 1;
        armored = r === rows - 1 && (c === 2 || c === 4);
        core = r === 0 && c === 3;
      } else if (pattern === 4) {
        const border = r === 0 || r === rows - 1 || c === 0 || c === cols - 1;
        armored = border && (r === rows - 1 || c === 0 || c === cols - 1);
        core = r === Math.floor(rows / 2) && c === 3;
      } else {
        include = (r + c) % 2 === 0 || r === 0;
        armored = r === 0 && (c === 1 || c === 5);
        core = r === 2 && c === 3;
      }

      if (!include) continue;
      if (level >= 4 && r === 0 && c % 3 === 0) {
        armored = true;
      }

      const tone: BrickTone = armored
        ? 'titanium'
        : core
          ? 'emerald'
          : ROW_TONES[(r + pattern) % ROW_TONES.length];
      const maxHp = armored ? 2 : 1;
      const points = armored ? 45 : core ? 60 : 20 + (rows - 1 - r) * 5;

      bricks.push({
        id: nextId,
        x: padX + c * (w + gapX),
        y: startY + r * (h + gapY),
        w,
        h,
        hp: maxHp,
        maxHp,
        tone,
        points,
        guaranteedPower: core,
        hitFlash: 0,
      });
      nextId += 1;
    }
  }

  return bricks;
}

function createParticlePool(): BrickParticle[] {
  return Array.from({ length: PARTICLE_POOL_SIZE }, () => ({
    active: false,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    life: 0,
    maxLife: 0.35,
    size: 3,
    color: '#38BDF8',
  }));
}

function createPowerUpPool(): PowerUpDrop[] {
  return Array.from({ length: POWERUP_POOL_SIZE }, () => ({
    active: false,
    x: 0.5,
    y: 0.3,
    vy: 0.24,
    kind: 'wide',
    phase: 0,
  }));
}

function createPopupPool(): FloatingPopup[] {
  return Array.from({ length: POPUP_POOL_SIZE }, () => ({
    active: false,
    x: 0.5,
    y: 0.5,
    text: '',
    color: '#E0F2FE',
    life: 0,
    maxLife: 0.7,
  }));
}

function createServeBall(paddleX: number, level: number, dirSign: number): BallEntity {
  const speed = computeBallBaseSpeed(level);
  const ball: BallEntity = {
    x: paddleX,
    y: PADDLE_Y - BALL_RADIUS - 0.008,
    vx: dirSign * speed * 0.44,
    vy: -speed * 0.9,
    radius: BALL_RADIUS,
    stuck: true,
    stuckOffset: 0,
    trail: [],
  };
  normalizeBallVelocity(ball, speed);
  return ball;
}

function emitParticles(
  world: TwinPaddleWorld,
  x: number,
  y: number,
  count: number,
  colors: readonly string[],
  speedMin: number,
  speedMax: number
): void {
  let spawned = 0;
  for (let i = 0; i < world.particles.length && spawned < count; i += 1) {
    const p = world.particles[i];
    if (p.active) continue;
    const angle = nextRandom(world) * Math.PI * 2;
    const speed = speedMin + nextRandom(world) * (speedMax - speedMin);
    p.active = true;
    p.x = x;
    p.y = y;
    p.vx = Math.cos(angle) * speed;
    p.vy = Math.sin(angle) * speed;
    p.maxLife = 0.26 + nextRandom(world) * 0.26;
    p.life = p.maxLife;
    p.size = 2 + nextRandom(world) * 2.8;
    p.color = colors[Math.floor(nextRandom(world) * colors.length)] ?? '#FFFFFF';
    spawned += 1;
  }
}

function emitPopup(
  world: TwinPaddleWorld,
  x: number,
  y: number,
  text: string,
  color: string
): void {
  for (let i = 0; i < world.popups.length; i += 1) {
    const pop = world.popups[i];
    if (!pop.active) {
      pop.active = true;
      pop.x = Math.max(0.14, Math.min(0.86, x));
      pop.y = Math.max(PLAYFIELD_TOP + 0.05, Math.min(0.82, y));
      pop.text = text;
      pop.color = color;
      pop.maxLife = 0.72;
      pop.life = 0.72;
      return;
    }
  }
}

function spawnPowerUp(world: TwinPaddleWorld, x: number, y: number, forcedKind?: PowerUpKind): void {
  for (let i = 0; i < world.powerUps.length; i += 1) {
    const drop = world.powerUps[i];
    if (drop.active) continue;
    let kind: PowerUpKind = forcedKind ?? 'wide';
    if (!forcedKind) {
      const roll = nextRandom(world);
      if (roll < 0.34) {
        kind = 'wide';
      } else if (roll < 0.68) {
        kind = 'multiball';
      } else if (roll < 0.9) {
        kind = 'pierce';
      } else {
        kind = 'life';
      }
    }
    drop.active = true;
    drop.x = Math.max(0.08, Math.min(0.92, x));
    drop.y = y;
    drop.vy = 0.25;
    drop.kind = kind;
    drop.phase = 0;
    return;
  }
}

export function applyPowerUpEffect(
  world: TwinPaddleWorld,
  kind: PowerUpKind,
  onSound?: (ev: PaddleSoundEvent) => void
): void {
  if (kind === 'wide') {
    world.wideTimer = 12;
    world.targetPaddleW = WIDE_PADDLE_W;
    emitPopup(world, world.paddleX, PADDLE_Y - 0.05, 'WIDE BEAM', '#38BDF8');
  } else if (kind === 'pierce') {
    world.pierceTimer = 8;
    emitPopup(world, world.paddleX, PADDLE_Y - 0.05, 'OVERDRIVE', '#C4B5FD');
  } else if (kind === 'life') {
    world.lives = Math.min(5, world.lives + 1);
    emitPopup(world, world.paddleX, PADDLE_Y - 0.05, '+1 SHIELD', '#6EE7B7');
  } else if (kind === 'multiball') {
    const anchor = world.balls[0];
    if (anchor) {
      anchor.stuck = false;
      const speed = computeBallBaseSpeed(world.level);
      const angles = [-0.42, 0.42];
      for (const deltaAngle of angles) {
        if (world.balls.length >= MAX_BALLS) break;
        const baseAngle = Math.atan2(anchor.vy, anchor.vx);
        const clone: BallEntity = {
          x: anchor.x,
          y: anchor.y,
          vx: Math.cos(baseAngle + deltaAngle) * speed,
          vy: Math.sin(baseAngle + deltaAngle) * speed,
          radius: BALL_RADIUS,
          stuck: false,
          stuckOffset: 0,
          trail: [],
        };
        normalizeBallVelocity(clone, speed);
        world.balls.push(clone);
      }
    }
    emitPopup(world, world.paddleX, PADDLE_Y - 0.05, 'MULTI ×3', '#67E8F9');
  }
  world.score += 50;
  world.highScore = Math.max(world.highScore, world.score);
  world.paddleFlash = 0.24;
  onSound?.('powerup');
}

export function createTwinPaddleWorld(highScore = 0, seed = 4099): TwinPaddleWorld {
  const world: TwinPaddleWorld = {
    paddleX: 0.5,
    paddleVx: 0,
    paddleW: BASE_PADDLE_W,
    targetPaddleW: BASE_PADDLE_W,
    paddleRecoil: 0,
    paddleFlash: 0,
    balls: [],
    bricks: buildWaveBricks(1),
    powerUps: createPowerUpPool(),
    particles: createParticlePool(),
    popups: createPopupPool(),
    score: 0,
    highScore: Math.max(0, Math.round(highScore)),
    lives: 3,
    level: 1,
    combo: 0,
    wideTimer: 0,
    pierceTimer: 0,
    serveTimer: 0.9,
    waveBannerTimer: 1.0,
    hitstopTimer: 0,
    shakeTrauma: 0,
    elapsed: 0,
    gameOver: false,
    gameOverLock: 0,
    rngState: seed | 0,
  };
  const dir = nextRandom(world) > 0.5 ? 1 : -1;
  world.balls = [createServeBall(world.paddleX, world.level, dir)];
  return world;
}

export function setTwinPaddlePointerTarget(world: TwinPaddleWorld, normalizedX: number): void {
  if (world.gameOver) return;
  const half = world.paddleW * 0.5;
  const clamped = Math.max(half + 0.025, Math.min(1 - half - 0.025, normalizedX));
  world.paddleVx = (clamped - world.paddleX) * 14;
  world.paddleX = clamped;
  for (const ball of world.balls) {
    if (ball.stuck) {
      ball.x = world.paddleX + ball.stuckOffset;
    }
  }
}

export function releaseStuckBalls(world: TwinPaddleWorld): void {
  for (const ball of world.balls) {
    if (ball.stuck) {
      ball.stuck = false;
    }
  }
}

function resolveBallBrickCollision(
  world: TwinPaddleWorld,
  ball: BallEntity,
  brick: BrickCell,
  onSound?: (ev: PaddleSoundEvent) => void
): boolean {
  const closestX = Math.max(brick.x, Math.min(ball.x, brick.x + brick.w));
  const closestY = Math.max(brick.y, Math.min(ball.y, brick.y + brick.h));
  const dx = ball.x - closestX;
  const dy = ball.y - closestY;
  const distSq = dx * dx + dy * dy;
  if (distSq > ball.radius * ball.radius) {
    return false;
  }

  const piercing = world.pierceTimer > 0 && brick.hp === 1;
  if (!piercing) {
    const overlapLeft = ball.x + ball.radius - brick.x;
    const overlapRight = brick.x + brick.w - (ball.x - ball.radius);
    const overlapTop = ball.y + ball.radius - brick.y;
    const overlapBottom = brick.y + brick.h - (ball.y - ball.radius);
    const minX = Math.min(overlapLeft, overlapRight);
    const minY = Math.min(overlapTop, overlapBottom);
    if (minX < minY) {
      ball.vx = overlapLeft < overlapRight ? -Math.abs(ball.vx) : Math.abs(ball.vx);
      ball.x += overlapLeft < overlapRight ? -minX * 0.5 : minX * 0.5;
    } else {
      ball.vy = overlapTop < overlapBottom ? -Math.abs(ball.vy) : Math.abs(ball.vy);
      ball.y += overlapTop < overlapBottom ? -minY * 0.5 : minY * 0.5;
    }
  }

  brick.hp -= 1;
  brick.hitFlash = 0.16;
  const pal = BRICK_PALETTE[brick.tone];
  const centerX = brick.x + brick.w * 0.5;
  const centerY = brick.y + brick.h * 0.5;

  if (brick.hp <= 0) {
    world.combo += 1;
    const mult = Math.min(5, 1 + Math.floor((world.combo - 1) / 3));
    const gained = brick.points * mult;
    world.score += gained;
    world.highScore = Math.max(world.highScore, world.score);
    world.shakeTrauma = Math.min(1, world.shakeTrauma + 0.14);

    emitParticles(world, centerX, centerY, 9, [pal.main, pal.light, '#F8FAFC'], 0.12, 0.44);
    if (mult > 1) {
      emitPopup(world, centerX, centerY, `+${gained} ×${mult}`, pal.light);
    }

    if (brick.guaranteedPower || nextRandom(world) < 0.17) {
      spawnPowerUp(world, centerX, centerY);
    }

    onSound?.('brick');
  } else {
    world.score += 10;
    world.highScore = Math.max(world.highScore, world.score);
    world.shakeTrauma = Math.min(1, world.shakeTrauma + 0.08);
    emitParticles(world, centerX, centerY, 5, ['#E2E8F0', '#94A3B8'], 0.08, 0.28);
    onSound?.('armor');
  }

  return true;
}

export function stepTwinPaddleWorld(
  world: TwinPaddleWorld,
  dt: number,
  input: AmcInputState,
  onSound?: (ev: PaddleSoundEvent) => void
): void {
  const clampedDt = Math.min(Math.max(dt, 0), 0.05);
  world.elapsed += clampedDt;
  world.shakeTrauma = Math.max(0, world.shakeTrauma - clampedDt * 2.8);
  world.paddleRecoil *= Math.max(0, 1 - clampedDt * 18);
  world.paddleFlash = Math.max(0, world.paddleFlash - clampedDt);
  world.waveBannerTimer = Math.max(0, world.waveBannerTimer - clampedDt);

  for (let i = 0; i < world.particles.length; i += 1) {
    const p = world.particles[i];
    if (!p.active) continue;
    p.life -= clampedDt;
    if (p.life <= 0) {
      p.active = false;
      continue;
    }
    p.vy += 0.62 * clampedDt;
    p.x += p.vx * clampedDt;
    p.y += p.vy * clampedDt;
  }

  for (let i = 0; i < world.popups.length; i += 1) {
    const pop = world.popups[i];
    if (!pop.active) continue;
    pop.life -= clampedDt;
    if (pop.life <= 0) {
      pop.active = false;
      continue;
    }
    pop.y -= 0.085 * clampedDt;
  }

  for (const brick of world.bricks) {
    if (brick.hitFlash > 0) {
      brick.hitFlash = Math.max(0, brick.hitFlash - clampedDt);
    }
  }

  if (world.gameOver) {
    world.gameOverLock = Math.max(0, world.gameOverLock - clampedDt);
    if (world.gameOverLock <= 0 && hasAnyJustPressed(input)) {
      const best = Math.max(world.highScore, world.score);
      const fresh = createTwinPaddleWorld(best, (world.rngState + 7919) | 0);
      Object.assign(world, fresh);
      onSound?.('restart');
    }
    return;
  }

  if (world.hitstopTimer > 0) {
    world.hitstopTimer = Math.max(0, world.hitstopTimer - clampedDt);
    return;
  }

  if (world.wideTimer > 0) {
    world.wideTimer = Math.max(0, world.wideTimer - clampedDt);
    if (world.wideTimer === 0) {
      world.targetPaddleW = BASE_PADDLE_W;
    }
  }
  if (world.pierceTimer > 0) {
    world.pierceTimer = Math.max(0, world.pierceTimer - clampedDt);
  }
  world.paddleW += (world.targetPaddleW - world.paddleW) * Math.min(1, clampedDt * 11);

  const moveDir =
    (input.held.rightAction || input.held.right ? 1 : 0) -
    (input.held.leftAction || input.held.left ? 1 : 0);
  const paddleSpeed = 0.98;
  if (moveDir !== 0) {
    world.paddleVx = moveDir * paddleSpeed;
  } else {
    world.paddleVx *= Math.max(0, 1 - clampedDt * 22);
  }

  const halfPaddle = world.paddleW * 0.5;
  world.paddleX = Math.max(
    halfPaddle + 0.025,
    Math.min(1 - halfPaddle - 0.025, world.paddleX + world.paddleVx * clampedDt)
  );

  if (world.serveTimer > 0) {
    world.serveTimer = Math.max(0, world.serveTimer - clampedDt);
    if (world.serveTimer === 0 || moveDir !== 0 || hasAnyJustPressed(input)) {
      releaseStuckBalls(world);
    }
  }

  for (let i = 0; i < world.powerUps.length; i += 1) {
    const drop = world.powerUps[i];
    if (!drop.active) continue;
    drop.phase += clampedDt * 6;
    drop.y += drop.vy * clampedDt;

    if (
      drop.y >= PADDLE_Y - 0.03 &&
      drop.y <= PADDLE_Y + 0.035 &&
      Math.abs(drop.x - world.paddleX) <= halfPaddle + 0.035
    ) {
      drop.active = false;
      applyPowerUpEffect(world, drop.kind, onSound);
    } else if (drop.y > 1.04) {
      drop.active = false;
    }
  }

  const targetSpeed = computeBallBaseSpeed(world.level);

  for (let bIdx = world.balls.length - 1; bIdx >= 0; bIdx -= 1) {
    const ball = world.balls[bIdx];
    if (ball.stuck) {
      ball.x = world.paddleX + ball.stuckOffset;
      ball.y = PADDLE_Y - ball.radius - 0.008;
      continue;
    }

    ball.trail.push({ x: ball.x, y: ball.y });
    if (ball.trail.length > 9) {
      ball.trail.shift();
    }

    const subSteps = 2;
    const subDt = clampedDt / subSteps;
    for (let s = 0; s < subSteps; s += 1) {
      ball.x += ball.vx * subDt;
      ball.y += ball.vy * subDt;

      if (ball.x - ball.radius < 0.02) {
        ball.x = 0.02 + ball.radius;
        ball.vx = Math.abs(ball.vx);
        onSound?.('wall');
      } else if (ball.x + ball.radius > 0.98) {
        ball.x = 0.98 - ball.radius;
        ball.vx = -Math.abs(ball.vx);
        onSound?.('wall');
      }

      if (ball.y - ball.radius < PLAYFIELD_TOP) {
        ball.y = PLAYFIELD_TOP + ball.radius;
        ball.vy = Math.abs(ball.vy);
        onSound?.('wall');
      }

      if (
        ball.vy > 0 &&
        ball.y + ball.radius >= PADDLE_Y - 0.01 &&
        ball.y - ball.radius <= PADDLE_Y + 0.026 &&
        Math.abs(ball.x - world.paddleX) <= halfPaddle + ball.radius * 0.85
      ) {
        ball.y = PADDLE_Y - 0.01 - ball.radius;
        const offset = Math.max(-1, Math.min(1, (ball.x - world.paddleX) / halfPaddle));
        const english = Math.max(-0.22, Math.min(0.22, world.paddleVx * 0.22));
        const bounceAngle = (offset * 0.72 + english) * (Math.PI * 0.36);
        const boostedSpeed = Math.min(0.95, Math.hypot(ball.vx, ball.vy) * 1.015 + 0.004);
        ball.vx = Math.sin(bounceAngle) * boostedSpeed;
        ball.vy = -Math.cos(bounceAngle) * boostedSpeed;
        normalizeBallVelocity(ball, Math.max(targetSpeed, boostedSpeed));
        world.combo = 0;
        world.paddleRecoil = 4.2;
        world.paddleFlash = 0.14;
        emitParticles(world, ball.x, PADDLE_Y - 0.01, 5, ['#7DD3FC', '#E0F2FE'], 0.06, 0.24);
        onSound?.('paddle');
      }

      for (let i = world.bricks.length - 1; i >= 0; i -= 1) {
        const brick = world.bricks[i];
        if (brick.hp <= 0) continue;
        if (resolveBallBrickCollision(world, ball, brick, onSound)) {
          if (brick.hp <= 0) {
            world.bricks.splice(i, 1);
          }
          break;
        }
      }
    }

    if (ball.y - ball.radius > 1.03) {
      world.balls.splice(bIdx, 1);
    }
  }

  if (world.bricks.length === 0) {
    world.level += 1;
    world.score += 150 * world.level;
    world.highScore = Math.max(world.highScore, world.score);
    world.bricks = buildWaveBricks(world.level);
    world.combo = 0;
    world.waveBannerTimer = 1.25;
    world.hitstopTimer = 0.08;
    world.shakeTrauma = 0.35;
    for (const drop of world.powerUps) {
      drop.active = false;
    }
    const dir = nextRandom(world) > 0.5 ? 1 : -1;
    world.balls = [createServeBall(world.paddleX, world.level, dir)];
    world.serveTimer = 0.9;
    emitPopup(world, 0.5, 0.52, `WAVE ${world.level}`, '#67E8F9');
    onSound?.('waveClear');
    return;
  }

  if (world.balls.length === 0) {
    world.lives -= 1;
    world.combo = 0;
    world.wideTimer = 0;
    world.pierceTimer = 0;
    world.targetPaddleW = BASE_PADDLE_W;
    world.shakeTrauma = 0.52;
    if (world.lives <= 0) {
      world.gameOver = true;
      world.gameOverLock = 0.3;
      world.highScore = Math.max(world.highScore, world.score);
      onSound?.('gameOver');
    } else {
      const dir = nextRandom(world) > 0.5 ? 1 : -1;
      world.paddleX = 0.5;
      world.balls = [createServeBall(world.paddleX, world.level, dir)];
      world.serveTimer = 0.9;
      onSound?.('lifeLost');
    }
  }
}

export function serializeTwinPaddleWorld(world: TwinPaddleWorld): Record<string, unknown> {
  return {
    score: world.score,
    highScore: Math.max(world.highScore, world.score),
    lives: world.lives,
    level: world.level,
  };
}

export function deserializeTwinPaddleWorld(
  world: TwinPaddleWorld,
  state: Record<string, unknown>
): boolean {
  if (typeof state.score !== 'number') {
    return false;
  }
  const score = Math.max(0, Math.round(state.score));
  const highScore =
    typeof state.highScore === 'number'
      ? Math.max(score, Math.round(state.highScore))
      : score;
  const lives =
    typeof state.lives === 'number' ? Math.max(1, Math.min(5, Math.round(state.lives))) : 3;
  const level =
    typeof state.level === 'number' ? Math.max(1, Math.min(20, Math.round(state.level))) : 1;

  const fresh = createTwinPaddleWorld(highScore, world.rngState);
  fresh.score = score;
  fresh.highScore = highScore;
  fresh.lives = lives;
  fresh.level = level;
  fresh.bricks = buildWaveBricks(level);
  fresh.balls = [createServeBall(0.5, level, 1)];
  Object.assign(world, fresh);
  return true;
}
