import { hasAnyJustPressed, type AmcInputState } from '../../types/amc';
import { MARIO_LEVELS, cloneBlueprintTiles } from './levels';
import {
  TILE_SIZE,
  TileType,
  type EnemyEntity,
  type HeroPowerState,
  type MarioWorldState,
  type Particle,
  type PowerUpKind,
} from './types';

export const MARIO_PHYSICS = {
  MAX_WALK_SPEED: 108,
  MAX_RUN_SPEED: 168,
  GROUND_ACCEL: 340,
  RUN_ACCEL: 430,
  GROUND_DECEL: 460,
  SKID_DECEL: 780,
  AIR_ACCEL: 270,
  GRAVITY_RISE: 560,
  GRAVITY_FALL: 920,
  MAX_FALL_SPEED: 340,
  JUMP_VELOCITY: -268,
  RUN_JUMP_BONUS: -28,
  STOMP_BOUNCE: -195,
  HIGH_STOMP_BOUNCE: -260,
  COYOTE_TIME: 0.095,
  JUMP_BUFFER_TIME: 0.115,
  ENEMY_SPEED: 42,
  SHELL_SPEED: 195,
  FIREBALL_SPEED: 215,
  FIREBALL_BOUNCE: -145,
} as const;

export type MarioSoundEvent =
  | 'jump'
  | 'coin'
  | 'bump'
  | 'break'
  | 'stomp'
  | 'powerup'
  | 'fireball'
  | 'hurt'
  | 'die'
  | 'flagpole'
  | 'kick'
  | '1up';

export type SoundHandler = (event: MarioSoundEvent) => void;

export function isSolidTile(tile: number): boolean {
  return (
    tile === TileType.Ground ||
    tile === TileType.Brick ||
    tile === TileType.QuestionCoin ||
    tile === TileType.QuestionPower ||
    tile === TileType.UsedBlock ||
    tile === TileType.HardBlock ||
    tile === TileType.PipeTopLeft ||
    tile === TileType.PipeTopRight ||
    tile === TileType.PipeBodyLeft ||
    tile === TileType.PipeBodyRight
  );
}

export function getTileAt(world: MarioWorldState, col: number, row: number): number {
  if (col < 0 || col >= world.cols) {
    return TileType.HardBlock;
  }
  if (row < 0) {
    return TileType.Empty;
  }
  if (row >= world.rows) {
    return TileType.Empty;
  }
  return world.tiles[row][col];
}

function heroHeightForPower(power: HeroPowerState): number {
  return power === 'small' ? 14 : 26;
}

function createParticlePool(capacity: number): Particle[] {
  return Array.from({ length: capacity }, () => ({
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    life: 0,
    maxLife: 0.3,
    size: 2,
    color: '#FFFFFF',
    gravity: 300,
    active: false,
  }));
}

function spawnParticle(
  world: MarioWorldState,
  x: number,
  y: number,
  vx: number,
  vy: number,
  size: number,
  color: string,
  life: number,
  gravity = 360
): void {
  const pool = world.particles;
  const p = pool[world.particleCursor % pool.length];
  world.particleCursor = (world.particleCursor + 1) % pool.length;
  p.x = x;
  p.y = y;
  p.vx = vx;
  p.vy = vy;
  p.size = size;
  p.color = color;
  p.life = life;
  p.maxLife = life;
  p.gravity = gravity;
  p.active = true;
}

function spawnPopup(
  world: MarioWorldState,
  x: number,
  y: number,
  text: string,
  isCoin = false
): void {
  world.popups.push({
    x,
    y,
    vy: isCoin ? -115 : -36,
    text,
    life: isCoin ? 0.55 : 0.72,
    isCoin,
  });
}

function addCoin(world: MarioWorldState, emitSound: SoundHandler): void {
  world.coins += 1;
  world.score += 200;
  if (world.score > world.highScore) {
    world.highScore = world.score;
  }
  if (world.coins >= 100) {
    world.coins -= 100;
    world.lives = Math.min(9, world.lives + 1);
    emitSound('1up');
  } else {
    emitSound('coin');
  }
}

function addScore(world: MarioWorldState, pts: number, x?: number, y?: number): void {
  world.score += pts;
  if (world.score > world.highScore) {
    world.highScore = world.score;
  }
  if (x !== undefined && y !== undefined) {
    spawnPopup(world, x, y, String(pts));
  }
}

export function createMarioWorld(
  stageIndex = 0,
  carry?: {
    score: number;
    highScore: number;
    coins: number;
    lives: number;
    power: HeroPowerState;
  }
): MarioWorldState {
  const blueprint = MARIO_LEVELS[stageIndex % MARIO_LEVELS.length];
  const loopNum = Math.floor(stageIndex / MARIO_LEVELS.length) + 1;
  const subStage = (stageIndex % MARIO_LEVELS.length) + 1;
  const power: HeroPowerState = carry?.power ?? 'small';
  const heroH = heroHeightForPower(power);
  const spawnX = blueprint.spawnCol * TILE_SIZE + 2;
  const spawnY = (blueprint.spawnRow + 1) * TILE_SIZE - heroH;

  let nextId = 1;
  const enemies: EnemyEntity[] = blueprint.enemies.map((def) => {
    const id = nextId;
    nextId += 1;
    if (def.kind === 'piranha') {
      const baseY = def.row * TILE_SIZE;
      return {
        id,
        kind: 'piranha',
        x: def.col * TILE_SIZE + 8,
        y: baseY + 6,
        vx: 0,
        vy: 0,
        w: 16,
        h: 20,
        alive: true,
        stompedTimer: 0,
        shellState: 'walking',
        shellTimer: 0,
        facing: -1,
        animTimer: 0,
        baseY,
        phaseTimer: (id * 0.7) % 3.2,
        flipped: false,
      };
    }
    const h = def.kind === 'koopa' ? 20 : 14;
    return {
      id,
      kind: def.kind,
      x: def.col * TILE_SIZE + 1,
      y: (def.row + 1) * TILE_SIZE - h,
      vx: -MARIO_PHYSICS.ENEMY_SPEED * (1 + (loopNum - 1) * 0.12),
      vy: 0,
      w: 14,
      h,
      alive: true,
      stompedTimer: 0,
      shellState: 'walking',
      shellTimer: 0,
      facing: -1,
      animTimer: 0,
      baseY: 0,
      phaseTimer: 0,
      flipped: false,
    };
  });

  return {
    stageIndex,
    stageLabel: `${loopNum}-${subStage}`,
    theme: blueprint.theme,
    cols: blueprint.cols,
    rows: blueprint.rows,
    tiles: cloneBlueprintTiles(blueprint.tiles),
    flagCol: blueprint.flagCol,
    flagY: (13 - 8) * TILE_SIZE,
    hero: {
      x: spawnX,
      y: spawnY,
      vx: 0,
      vy: 0,
      w: 12,
      h: heroH,
      facing: 1,
      grounded: true,
      coyoteTimer: MARIO_PHYSICS.COYOTE_TIME,
      jumpBufferTimer: 0,
      jumpHeld: false,
      skidding: false,
      crouching: false,
      power,
      invulnTimer: 0,
      fireCd: 0,
      walkCycle: 0,
      scaleX: 1,
      scaleY: 1,
      stompCombo: 0,
      attackAnimTimer: 0,
    },
    enemies,
    powerUps: [],
    fireballs: Array.from({ length: 4 }, () => ({
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      active: false,
      bounces: 0,
      spin: 0,
    })),
    bumpingTiles: [],
    particles: createParticlePool(64),
    popups: [],
    cameraX: 0,
    score: carry?.score ?? 0,
    highScore: carry?.highScore ?? 0,
    coins: carry?.coins ?? 0,
    lives: carry?.lives ?? 3,
    timeLeft: 300,
    phase: 'playing',
    phaseTimer: 0,
    gameOverLock: 0,
    hitstop: 0,
    shake: 0,
    elapsed: 0,
    nextEntityId: nextId,
    particleCursor: 0,
  };
}

function rectsOverlap(
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number
): boolean {
  return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}

function hitBlockFromBelow(
  world: MarioWorldState,
  col: number,
  row: number,
  emitSound: SoundHandler
): void {
  const tile = getTileAt(world, col, row);
  const bx = col * TILE_SIZE;
  const by = row * TILE_SIZE;

  for (const enemy of world.enemies) {
    if (!enemy.alive || enemy.kind === 'piranha') continue;
    const onBlock =
      enemy.x + enemy.w > bx &&
      enemy.x < bx + TILE_SIZE &&
      Math.abs(enemy.y + enemy.h - by) <= 4;
    if (onBlock) {
      enemy.alive = false;
      enemy.flipped = true;
      enemy.vy = -170;
      enemy.vx = enemy.x > bx ? 50 : -50;
      addScore(world, 200, enemy.x + 6, enemy.y);
      emitSound('kick');
    }
  }

  if (tile === TileType.QuestionCoin) {
    world.tiles[row][col] = TileType.UsedBlock;
    world.bumpingTiles.push({ col, row, offsetY: -5, timer: 0.14 });
    addCoin(world, emitSound);
    spawnPopup(world, bx + 8, by - 4, '+200', true);
    for (let i = 0; i < 6; i += 1) {
      const ang = (Math.PI * 2 * i) / 6;
      spawnParticle(
        world,
        bx + 8,
        by - 4,
        Math.cos(ang) * 52,
        Math.sin(ang) * 52 - 30,
        2.5,
        '#38BDF8',
        0.35,
        180
      );
    }
    return;
  }

  if (tile === TileType.QuestionPower) {
    world.tiles[row][col] = TileType.UsedBlock;
    world.bumpingTiles.push({ col, row, offsetY: -5, timer: 0.14 });
    const kind: PowerUpKind = world.hero.power === 'small' ? 'mushroom' : 'fireflower';
    world.powerUps.push({
      id: world.nextEntityId,
      kind,
      x: bx + 1,
      y: by - 2,
      vx: kind === 'mushroom' ? 54 : 0,
      vy: 0,
      emergeY: by - 14,
      emerging: true,
      active: true,
    });
    world.nextEntityId += 1;
    emitSound('powerup');
    return;
  }

  if (tile === TileType.Brick) {
    if (world.hero.power !== 'small') {
      world.tiles[row][col] = TileType.Empty;
      addScore(world, 50);
      world.shake = Math.max(world.shake, 0.14);
      emitSound('break');
      const debrisColor = world.theme === 'overworld' ? '#3B82F6' : '#38BDF8';
      for (let i = 0; i < 8; i += 1) {
        spawnParticle(
          world,
          bx + 4 + (i % 2) * 8,
          by + 4 + Math.floor(i / 4) * 6,
          (i % 2 === 0 ? -1 : 1) * (45 + (i % 3) * 24),
          -145 - (i % 3) * 35,
          4,
          debrisColor,
          0.6,
          520
        );
      }
    } else {
      world.bumpingTiles.push({ col, row, offsetY: -4, timer: 0.13 });
      emitSound('bump');
    }
    return;
  }

  if (tile === TileType.UsedBlock || tile === TileType.HardBlock) {
    emitSound('bump');
  }
}

function triggerHeroHurt(world: MarioWorldState, emitSound: SoundHandler): void {
  const hero = world.hero;
  if (hero.invulnTimer > 0) return;

  if (hero.power !== 'small') {
    const oldBottom = hero.y + hero.h;
    hero.power = 'small';
    hero.h = heroHeightForPower('small');
    hero.y = oldBottom - hero.h;
    hero.invulnTimer = 2.0;
    world.hitstop = 0.055;
    world.shake = 0.25;
    emitSound('hurt');
    return;
  }

  triggerHeroDeath(world, emitSound);
}

function triggerHeroDeath(world: MarioWorldState, emitSound: SoundHandler): void {
  if (world.phase === 'dying' || world.phase === 'gameover') return;
  world.phase = 'dying';
  world.phaseTimer = 1.15;
  world.hero.vx = 0;
  world.hero.vy = -235;
  world.hero.grounded = false;
  world.shake = 0.28;
  emitSound('die');
}

function resolveHeroHorizontal(world: MarioWorldState): void {
  const hero = world.hero;
  const topRow = Math.floor((hero.y + 1) / TILE_SIZE);
  const bottomRow = Math.floor((hero.y + hero.h - 1) / TILE_SIZE);

  if (hero.vx > 0) {
    const rightCol = Math.floor((hero.x + hero.w) / TILE_SIZE);
    for (let r = topRow; r <= bottomRow; r += 1) {
      if (isSolidTile(getTileAt(world, rightCol, r))) {
        hero.x = rightCol * TILE_SIZE - hero.w;
        hero.vx = 0;
        break;
      }
    }
  } else if (hero.vx < 0) {
    const leftCol = Math.floor(hero.x / TILE_SIZE);
    for (let r = topRow; r <= bottomRow; r += 1) {
      if (isSolidTile(getTileAt(world, leftCol, r))) {
        hero.x = (leftCol + 1) * TILE_SIZE;
        hero.vx = 0;
        break;
      }
    }
  }

  if (hero.x < world.cameraX) {
    hero.x = world.cameraX;
    if (hero.vx < 0) hero.vx = 0;
  }
}

function resolveHeroVertical(world: MarioWorldState, emitSound: SoundHandler): void {
  const hero = world.hero;
  const wasGrounded = hero.grounded;
  hero.grounded = false;

  const leftCol = Math.floor((hero.x + 1) / TILE_SIZE);
  const rightCol = Math.floor((hero.x + hero.w - 1) / TILE_SIZE);

  if (hero.vy >= 0) {
    const bottomRow = Math.floor((hero.y + hero.h) / TILE_SIZE);
    let landed = false;
    for (let c = leftCol; c <= rightCol; c += 1) {
      if (isSolidTile(getTileAt(world, c, bottomRow))) {
        hero.y = bottomRow * TILE_SIZE - hero.h;
        hero.vy = 0;
        hero.grounded = true;
        hero.stompCombo = 0;
        landed = true;
        break;
      }
    }
    if (landed && !wasGrounded) {
      hero.scaleX = 1.22;
      hero.scaleY = 0.78;
      for (let i = 0; i < 4; i += 1) {
        spawnParticle(
          world,
          hero.x + hero.w * 0.5,
          hero.y + hero.h,
          (i < 2 ? -1 : 1) * (20 + (i % 2) * 18),
          -20 - (i % 2) * 14,
          2,
          '#E2E8F0',
          0.22,
          160
        );
      }
    }
  } else {
    const topRow = Math.floor(hero.y / TILE_SIZE);
    const leftSolid = isSolidTile(getTileAt(world, leftCol, topRow));
    const rightSolid = isSolidTile(getTileAt(world, rightCol, topRow));

    if (leftSolid && !rightSolid) {
      const overlap = (leftCol + 1) * TILE_SIZE - hero.x;
      if (overlap <= 4) {
        hero.x = (leftCol + 1) * TILE_SIZE;
        return;
      }
    } else if (rightSolid && !leftSolid) {
      const overlap = hero.x + hero.w - rightCol * TILE_SIZE;
      if (overlap <= 4) {
        hero.x = rightCol * TILE_SIZE - hero.w;
        return;
      }
    }

    if (leftSolid || rightSolid) {
      const centerCol = Math.floor((hero.x + hero.w * 0.5) / TILE_SIZE);
      const hitCol = isSolidTile(getTileAt(world, centerCol, topRow))
        ? centerCol
        : leftSolid
          ? leftCol
          : rightCol;
      hero.y = (topRow + 1) * TILE_SIZE;
      hero.vy = 0;
      hitBlockFromBelow(world, hitCol, topRow, emitSound);
    }
  }
}

function collectWorldCoins(world: MarioWorldState, emitSound: SoundHandler): void {
  const hero = world.hero;
  const c0 = Math.floor(hero.x / TILE_SIZE);
  const c1 = Math.floor((hero.x + hero.w - 1) / TILE_SIZE);
  const r0 = Math.floor(hero.y / TILE_SIZE);
  const r1 = Math.floor((hero.y + hero.h - 1) / TILE_SIZE);

  for (let r = r0; r <= r1; r += 1) {
    for (let c = c0; c <= c1; c += 1) {
      if (getTileAt(world, c, r) === TileType.Coin) {
        world.tiles[r][c] = TileType.Empty;
        addCoin(world, emitSound);
        spawnParticle(
          world,
          c * TILE_SIZE + 8,
          r * TILE_SIZE + 8,
          -20,
          -45,
          2.5,
          '#38BDF8',
          0.28,
          150
        );
        spawnParticle(
          world,
          c * TILE_SIZE + 8,
          r * TILE_SIZE + 8,
          20,
          -45,
          2.5,
          '#7DD3FC',
          0.28,
          150
        );
      }
    }
  }
}

function updatePowerUps(world: MarioWorldState, dt: number, emitSound: SoundHandler): void {
  const hero = world.hero;
  for (let i = world.powerUps.length - 1; i >= 0; i -= 1) {
    const item = world.powerUps[i];
    if (!item.active) {
      world.powerUps.splice(i, 1);
      continue;
    }

    if (item.emerging) {
      item.y -= 28 * dt;
      if (item.y <= item.emergeY) {
        item.y = item.emergeY;
        item.emerging = false;
      }
    } else if (item.kind === 'mushroom') {
      item.x += item.vx * dt;
      const sideCol = Math.floor((item.vx > 0 ? item.x + 14 : item.x) / TILE_SIZE);
      const midRow = Math.floor((item.y + 7) / TILE_SIZE);
      if (isSolidTile(getTileAt(world, sideCol, midRow))) {
        item.vx = -item.vx;
      }

      item.vy = Math.min(MARIO_PHYSICS.MAX_FALL_SPEED, item.vy + MARIO_PHYSICS.GRAVITY_FALL * dt);
      item.y += item.vy * dt;
      const footRow = Math.floor((item.y + 14) / TILE_SIZE);
      const leftC = Math.floor((item.x + 2) / TILE_SIZE);
      const rightC = Math.floor((item.x + 12) / TILE_SIZE);
      if (isSolidTile(getTileAt(world, leftC, footRow)) || isSolidTile(getTileAt(world, rightC, footRow))) {
        item.y = footRow * TILE_SIZE - 14;
        item.vy = 0;
      }
    }

    if (rectsOverlap(hero.x, hero.y, hero.w, hero.h, item.x, item.y, 14, 14)) {
      item.active = false;
      const oldBottom = hero.y + hero.h;
      if (item.kind === 'mushroom') {
        if (hero.power === 'small') {
          hero.power = 'big';
          hero.h = heroHeightForPower('big');
          hero.y = oldBottom - hero.h;
        }
      } else {
        hero.power = 'fire';
        hero.h = heroHeightForPower('fire');
        hero.y = oldBottom - hero.h;
      }
      addScore(world, 1000, item.x + 7, item.y);
      emitSound('powerup');
      for (let k = 0; k < 10; k += 1) {
        const ang = (Math.PI * 2 * k) / 10;
        spawnParticle(
          world,
          hero.x + hero.w * 0.5,
          hero.y + hero.h * 0.5,
          Math.cos(ang) * 70,
          Math.sin(ang) * 70,
          3,
          item.kind === 'fireflower' ? '#38BDF8' : '#10B981',
          0.4,
          120
        );
      }
    }
  }
}

function updateFireballs(world: MarioWorldState, dt: number, emitSound: SoundHandler): void {
  for (const fb of world.fireballs) {
    if (!fb.active) continue;
    fb.spin += dt * 16;
    fb.x += fb.vx * dt;
    const col = Math.floor((fb.x + (fb.vx > 0 ? 5 : 0)) / TILE_SIZE);
    const row = Math.floor((fb.y + 3) / TILE_SIZE);
    if (isSolidTile(getTileAt(world, col, row))) {
      fb.active = false;
      for (let k = 0; k < 5; k += 1) {
        spawnParticle(world, fb.x, fb.y, (k - 2) * 35, -60 - k * 10, 2.5, '#7DD3FC', 0.25, 280);
      }
      continue;
    }

    fb.vy = Math.min(280, fb.vy + 760 * dt);
    fb.y += fb.vy * dt;
    const footRow = Math.floor((fb.y + 6) / TILE_SIZE);
    const centerCol = Math.floor((fb.x + 3) / TILE_SIZE);
    if (fb.vy > 0 && isSolidTile(getTileAt(world, centerCol, footRow))) {
      fb.y = footRow * TILE_SIZE - 6;
      fb.vy = MARIO_PHYSICS.FIREBALL_BOUNCE;
      fb.bounces += 1;
      if (fb.bounces > 5) {
        fb.active = false;
      }
    }

    if (fb.x < world.cameraX - 32 || fb.x > world.cameraX + 340 || fb.y > world.rows * TILE_SIZE) {
      fb.active = false;
      continue;
    }

    for (const enemy of world.enemies) {
      if (!enemy.alive) continue;
      if (rectsOverlap(fb.x, fb.y, 6, 6, enemy.x, enemy.y, enemy.w, enemy.h)) {
        fb.active = false;
        enemy.alive = false;
        enemy.flipped = true;
        enemy.vy = -140;
        enemy.vx = fb.vx > 0 ? 55 : -55;
        addScore(world, 200, enemy.x + 6, enemy.y);
        emitSound('kick');
        for (let k = 0; k < 8; k += 1) {
          spawnParticle(
            world,
            enemy.x + 7,
            enemy.y + 7,
            (k - 3.5) * 30,
            -90 - (k % 3) * 25,
            2.5,
            '#38BDF8',
            0.35,
            340
          );
        }
        break;
      }
    }
  }
}

function updateEnemies(
  world: MarioWorldState,
  dt: number,
  input: AmcInputState,
  emitSound: SoundHandler
): void {
  const hero = world.hero;

  for (let i = world.enemies.length - 1; i >= 0; i -= 1) {
    const enemy = world.enemies[i];

    if (enemy.flipped) {
      enemy.x += enemy.vx * dt;
      enemy.vy += MARIO_PHYSICS.GRAVITY_FALL * dt;
      enemy.y += enemy.vy * dt;
      if (enemy.y > world.rows * TILE_SIZE + 40) {
        world.enemies.splice(i, 1);
      }
      continue;
    }

    if (!enemy.alive) {
      enemy.stompedTimer -= dt;
      if (enemy.stompedTimer <= 0) {
        world.enemies.splice(i, 1);
      }
      continue;
    }

    if (enemy.x > world.cameraX + 310) {
      continue;
    }

    enemy.animTimer += dt;

    if (enemy.kind === 'piranha') {
      enemy.phaseTimer = (enemy.phaseTimer + dt) % 3.4;
      const heroNearPipe = Math.abs(hero.x + hero.w * 0.5 - (enemy.x + 8)) < 22;
      let targetOffset = 18;
      if (enemy.phaseTimer < 1.2) {
        targetOffset = 18;
      } else if (enemy.phaseTimer < 1.7) {
        if (!heroNearPipe) {
          const p = (enemy.phaseTimer - 1.2) / 0.5;
          targetOffset = 18 - p * 36;
        }
      } else if (enemy.phaseTimer < 2.8) {
        targetOffset = -18;
      } else {
        const p = (enemy.phaseTimer - 2.8) / 0.6;
        targetOffset = -18 + p * 36;
      }
      enemy.y = enemy.baseY + targetOffset;
      const visibleTop = Math.min(enemy.y, enemy.baseY);
      const visibleH = Math.max(0, enemy.baseY - visibleTop);
      if (
        visibleH > 5 &&
        rectsOverlap(hero.x + 1, hero.y + 1, hero.w - 2, hero.h - 2, enemy.x + 2, enemy.y + 2, 12, visibleH - 2)
      ) {
        triggerHeroHurt(world, emitSound);
      }
      continue;
    }

    if (enemy.kind === 'koopa' && enemy.shellState === 'idle-shell') {
      enemy.shellTimer += dt;
      if (enemy.shellTimer > 4.8) {
        enemy.shellState = 'walking';
        enemy.h = 20;
        enemy.y -= 6;
        enemy.vx = enemy.facing * MARIO_PHYSICS.ENEMY_SPEED;
      }
    }

    enemy.x += enemy.vx * dt;
    if (enemy.vx !== 0) {
      enemy.facing = enemy.vx > 0 ? 1 : -1;
      const checkCol = Math.floor((enemy.vx > 0 ? enemy.x + enemy.w : enemy.x) / TILE_SIZE);
      const topR = Math.floor((enemy.y + 2) / TILE_SIZE);
      const botR = Math.floor((enemy.y + enemy.h - 2) / TILE_SIZE);
      if (isSolidTile(getTileAt(world, checkCol, topR)) || isSolidTile(getTileAt(world, checkCol, botR))) {
        if (enemy.vx > 0) {
          enemy.x = checkCol * TILE_SIZE - enemy.w;
        } else {
          enemy.x = (checkCol + 1) * TILE_SIZE;
        }
        enemy.vx = -enemy.vx;
        if (enemy.shellState === 'sliding-shell') {
          emitSound('bump');
        }
      }
    }

    enemy.vy = Math.min(MARIO_PHYSICS.MAX_FALL_SPEED, enemy.vy + MARIO_PHYSICS.GRAVITY_FALL * dt);
    enemy.y += enemy.vy * dt;
    const footRow = Math.floor((enemy.y + enemy.h) / TILE_SIZE);
    const leftC = Math.floor((enemy.x + 2) / TILE_SIZE);
    const rightC = Math.floor((enemy.x + enemy.w - 2) / TILE_SIZE);
    if (isSolidTile(getTileAt(world, leftC, footRow)) || isSolidTile(getTileAt(world, rightC, footRow))) {
      enemy.y = footRow * TILE_SIZE - enemy.h;
      enemy.vy = 0;
    }

    if (enemy.y > world.rows * TILE_SIZE + 24) {
      world.enemies.splice(i, 1);
      continue;
    }

    if (enemy.shellState === 'sliding-shell') {
      for (const other of world.enemies) {
        if (other.id === enemy.id || !other.alive || other.kind === 'piranha') continue;
        if (rectsOverlap(enemy.x, enemy.y, enemy.w, enemy.h, other.x, other.y, other.w, other.h)) {
          other.alive = false;
          other.flipped = true;
          other.vy = -155;
          other.vx = enemy.vx > 0 ? 60 : -60;
          addScore(world, 400, other.x + 6, other.y);
          emitSound('kick');
        }
      }
    }

    if (
      world.phase === 'playing' &&
      rectsOverlap(hero.x + 1, hero.y + 1, hero.w - 2, hero.h - 2, enemy.x + 1, enemy.y + 1, enemy.w - 2, enemy.h - 2)
    ) {
      const heroBottomPrev = hero.y + hero.h - hero.vy * dt;
      const isStomp = hero.vy > 0 && heroBottomPrev <= enemy.y + enemy.h * 0.58;

      if (enemy.kind === 'koopa' && enemy.shellState === 'idle-shell') {
        enemy.shellState = 'sliding-shell';
        const kickDir = hero.x + hero.w * 0.5 < enemy.x + enemy.w * 0.5 ? 1 : -1;
        enemy.vx = kickDir * MARIO_PHYSICS.SHELL_SPEED;
        enemy.x += kickDir * 4;
        emitSound('kick');
        addScore(world, 400, enemy.x + 6, enemy.y);
      } else if (isStomp) {
        hero.vy = input.held.a ? MARIO_PHYSICS.HIGH_STOMP_BOUNCE : MARIO_PHYSICS.STOMP_BOUNCE;
        hero.scaleX = 1.24;
        hero.scaleY = 0.76;
        hero.stompCombo += 1;
        const pts = Math.min(1600, 100 * Math.pow(2, hero.stompCombo - 1));
        addScore(world, pts, enemy.x + 7, enemy.y - 4);
        world.hitstop = 0.035;
        emitSound('stomp');
        for (let k = 0; k < 6; k += 1) {
          spawnParticle(
            world,
            enemy.x + 7,
            enemy.y + 6,
            (k - 2.5) * 32,
            -55 - (k % 2) * 28,
            2.5,
            '#F8FAFC',
            0.28,
            260
          );
        }

        if (enemy.kind === 'goomba') {
          enemy.alive = false;
          enemy.stompedTimer = 0.32;
          enemy.vx = 0;
        } else if (enemy.kind === 'koopa') {
          if (enemy.shellState === 'walking') {
            const oldBot = enemy.y + enemy.h;
            enemy.shellState = 'idle-shell';
            enemy.h = 13;
            enemy.y = oldBot - enemy.h;
            enemy.vx = 0;
            enemy.shellTimer = 0;
          } else {
            enemy.shellState = 'idle-shell';
            enemy.vx = 0;
            enemy.shellTimer = 0;
          }
        }
      } else {
        triggerHeroHurt(world, emitSound);
      }
    }
  }
}

export function stepMarioWorld(
  world: MarioWorldState,
  dt: number,
  input: AmcInputState,
  emitSound: SoundHandler
): void {
  world.elapsed += dt;
  world.shake = Math.max(0, world.shake - dt * 1.4);

  for (const p of world.particles) {
    if (!p.active) continue;
    p.life -= dt;
    if (p.life <= 0) {
      p.active = false;
      continue;
    }
    p.vy += p.gravity * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
  }

  for (let i = world.popups.length - 1; i >= 0; i -= 1) {
    const pop = world.popups[i];
    pop.life -= dt;
    pop.y += pop.vy * dt;
    if (pop.isCoin) {
      pop.vy += 320 * dt;
    }
    if (pop.life <= 0) {
      world.popups.splice(i, 1);
    }
  }

  for (let i = world.bumpingTiles.length - 1; i >= 0; i -= 1) {
    const bt = world.bumpingTiles[i];
    bt.timer -= dt;
    bt.offsetY = Math.min(0, bt.offsetY + 42 * dt);
    if (bt.timer <= 0) {
      world.bumpingTiles.splice(i, 1);
    }
  }

  if (world.phase === 'gameover') {
    world.gameOverLock = Math.max(0, world.gameOverLock - dt);
    if (world.gameOverLock <= 0 && hasAnyJustPressed(input)) {
      const fresh = createMarioWorld(0, {
        score: 0,
        highScore: world.highScore,
        coins: 0,
        lives: 3,
        power: 'small',
      });
      Object.assign(world, fresh);
    }
    return;
  }

  if (input.justPressed.start && (world.phase === 'playing' || world.phase === 'paused')) {
    world.phase = world.phase === 'paused' ? 'playing' : 'paused';
    return;
  }

  if (world.phase === 'paused') {
    return;
  }

  if (world.hitstop > 0) {
    world.hitstop = Math.max(0, world.hitstop - dt);
    return;
  }

  if (world.phase === 'dying') {
    world.hero.vy += MARIO_PHYSICS.GRAVITY_FALL * dt;
    world.hero.y += world.hero.vy * dt;
    world.phaseTimer -= dt;
    if (world.phaseTimer <= 0) {
      world.lives -= 1;
      if (world.lives <= 0) {
        world.phase = 'gameover';
        world.gameOverLock = 0.35;
      } else {
        const respawn = createMarioWorld(world.stageIndex, {
          score: world.score,
          highScore: world.highScore,
          coins: world.coins,
          lives: world.lives,
          power: 'small',
        });
        Object.assign(world, respawn);
      }
    }
    return;
  }

  if (world.phase === 'flagpole') {
    const groundY = 12 * TILE_SIZE - world.hero.h;
    world.hero.x = world.flagCol * TILE_SIZE - 4;
    world.hero.vx = 0;
    world.hero.vy = 0;
    world.hero.y = Math.min(groundY, world.hero.y + 92 * dt);
    world.flagY = Math.min(11 * TILE_SIZE, world.flagY + 95 * dt);
    world.phaseTimer -= dt;
    if (world.hero.y >= groundY && world.phaseTimer <= 0) {
      const timeBonus = Math.floor(world.timeLeft) * 10;
      addScore(world, timeBonus);
      world.phase = 'stage-clear';
      world.phaseTimer = 1.0;
    }
    return;
  }

  if (world.phase === 'stage-clear') {
    world.hero.vx = 68;
    world.hero.facing = 1;
    world.hero.walkCycle += dt * 10;
    world.hero.x += world.hero.vx * dt;
    world.phaseTimer -= dt;
    if (world.phaseTimer <= 0) {
      const next = createMarioWorld(world.stageIndex + 1, {
        score: world.score,
        highScore: world.highScore,
        coins: world.coins,
        lives: world.lives,
        power: world.hero.power,
      });
      Object.assign(world, next);
    }
    return;
  }

  const hero = world.hero;
  world.timeLeft = Math.max(0, world.timeLeft - dt * 1.4);
  if (world.timeLeft <= 0) {
    triggerHeroDeath(world, emitSound);
    return;
  }

  hero.invulnTimer = Math.max(0, hero.invulnTimer - dt);
  hero.fireCd = Math.max(0, hero.fireCd - dt);
  hero.attackAnimTimer = Math.max(0, hero.attackAnimTimer - dt);
  hero.scaleX += (1 - hero.scaleX) * Math.min(1, dt * 14);
  hero.scaleY += (1 - hero.scaleY) * Math.min(1, dt * 14);

  const sprinting = input.held.b;
  const maxSpeed = sprinting ? MARIO_PHYSICS.MAX_RUN_SPEED : MARIO_PHYSICS.MAX_WALK_SPEED;
  const moveDir = (input.held.right ? 1 : 0) - (input.held.left ? 1 : 0);
  hero.crouching = hero.grounded && input.held.down && hero.power !== 'small';

  hero.skidding = false;
  if (moveDir !== 0 && !hero.crouching) {
    hero.facing = moveDir > 0 ? 1 : -1;
    const reversing = hero.vx !== 0 && Math.sign(hero.vx) !== moveDir;
    if (reversing && hero.grounded) {
      hero.skidding = true;
      hero.vx += moveDir * MARIO_PHYSICS.SKID_DECEL * dt;
      if (Math.random() < dt * 18) {
        spawnParticle(
          world,
          hero.x + hero.w * 0.5,
          hero.y + hero.h,
          -moveDir * 24,
          -18,
          2,
          '#E2E8F0',
          0.22,
          120
        );
      }
    } else {
      const accel = hero.grounded
        ? sprinting
          ? MARIO_PHYSICS.RUN_ACCEL
          : MARIO_PHYSICS.GROUND_ACCEL
        : MARIO_PHYSICS.AIR_ACCEL;
      if (Math.abs(hero.vx) > maxSpeed) {
        hero.vx = Math.sign(hero.vx) * Math.max(maxSpeed, Math.abs(hero.vx) - 360 * dt);
      } else {
        hero.vx += moveDir * accel * dt;
        if (Math.abs(hero.vx) > maxSpeed) {
          hero.vx = Math.sign(hero.vx) * maxSpeed;
        }
      }
    }
  } else if (hero.grounded) {
    const decel = MARIO_PHYSICS.GROUND_DECEL * dt;
    if (Math.abs(hero.vx) <= decel) {
      hero.vx = 0;
    } else {
      hero.vx -= Math.sign(hero.vx) * decel;
    }
  }

  if (hero.grounded) {
    hero.coyoteTimer = MARIO_PHYSICS.COYOTE_TIME;
  } else {
    hero.coyoteTimer = Math.max(0, hero.coyoteTimer - dt);
  }

  if (input.justPressed.a) {
    hero.jumpBufferTimer = MARIO_PHYSICS.JUMP_BUFFER_TIME;
  } else {
    hero.jumpBufferTimer = Math.max(0, hero.jumpBufferTimer - dt);
  }

  if (hero.jumpBufferTimer > 0 && hero.coyoteTimer > 0) {
    const speedRatio = Math.min(1, Math.abs(hero.vx) / MARIO_PHYSICS.MAX_RUN_SPEED);
    hero.vy = MARIO_PHYSICS.JUMP_VELOCITY + MARIO_PHYSICS.RUN_JUMP_BONUS * speedRatio;
    hero.grounded = false;
    hero.coyoteTimer = 0;
    hero.jumpBufferTimer = 0;
    hero.jumpHeld = true;
    hero.scaleX = 0.84;
    hero.scaleY = 1.18;
    emitSound('jump');
  }

  if (!input.held.a && hero.jumpHeld && hero.vy < -60) {
    hero.vy *= 0.48;
    hero.jumpHeld = false;
  }
  if (!input.held.a) {
    hero.jumpHeld = false;
  }

  if (input.justPressed.b && hero.power === 'fire' && hero.fireCd <= 0) {
    const slot = world.fireballs.find((f) => !f.active);
    if (slot) {
      slot.active = true;
      slot.x = hero.facing > 0 ? hero.x + hero.w : hero.x - 6;
      slot.y = hero.y + 8;
      slot.vx = hero.facing * MARIO_PHYSICS.FIREBALL_SPEED;
      slot.vy = 20;
      slot.bounces = 0;
      slot.spin = 0;
      hero.fireCd = 0.28;
      hero.attackAnimTimer = 0.24;
      emitSound('fireball');
    }
  }

  const gravity =
    hero.vy < 0 && input.held.a ? MARIO_PHYSICS.GRAVITY_RISE : MARIO_PHYSICS.GRAVITY_FALL;
  hero.vy = Math.min(MARIO_PHYSICS.MAX_FALL_SPEED, hero.vy + gravity * dt);

  hero.x += hero.vx * dt;
  resolveHeroHorizontal(world);

  hero.y += hero.vy * dt;
  resolveHeroVertical(world, emitSound);

  if (hero.grounded && Math.abs(hero.vx) > 6) {
    hero.walkCycle += (Math.abs(hero.vx) / 28) * dt;
  } else if (hero.grounded) {
    hero.walkCycle = 0;
  }

  collectWorldCoins(world, emitSound);
  updatePowerUps(world, dt, emitSound);
  updateFireballs(world, dt, emitSound);
  updateEnemies(world, dt, input, emitSound);

  if (hero.y > world.rows * TILE_SIZE + 12) {
    triggerHeroDeath(world, emitSound);
    return;
  }

  const flagX = world.flagCol * TILE_SIZE + 6;
  if (hero.x + hero.w >= flagX && world.phase === 'playing') {
    const heightRatio = Math.max(0, Math.min(1, (12 * TILE_SIZE - hero.y) / (8 * TILE_SIZE)));
    const flagBonus = Math.round((400 + heightRatio * 4600) / 100) * 100;
    addScore(world, flagBonus, flagX, hero.y);
    world.phase = 'flagpole';
    world.phaseTimer = 1.1;
    emitSound('flagpole');
  }
}
