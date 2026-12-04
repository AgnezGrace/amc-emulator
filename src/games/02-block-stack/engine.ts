import { hasAnyJustPressed, type AmcInputState } from '../../types/amc';
import type {
  BlockCallout,
  BlockColorPalette,
  BlockParticle,
  BlockSoundEvent,
  BlockStackWorld,
  DropTrail,
  ShapeMatrix,
  TetrominoId,
} from './types';

export const BLOCK_COLS = 10;
export const BLOCK_ROWS = 18;
export const LOCK_DELAY_SEC = 0.42;
export const MAX_LOCK_RESETS = 12;

const PARTICLE_POOL_SIZE = 96;
const TRAIL_POOL_SIZE = 10;
const CALLOUT_POOL_SIZE = 6;

const BASE_SHAPES: Record<TetrominoId, ShapeMatrix> = {
  1: [[1, 1, 1, 1]],
  2: [
    [2, 2],
    [2, 2],
  ],
  3: [
    [0, 3, 0],
    [3, 3, 3],
  ],
  4: [
    [4, 0, 0],
    [4, 4, 4],
  ],
  5: [
    [0, 0, 5],
    [5, 5, 5],
  ],
  6: [
    [0, 6, 6],
    [6, 6, 0],
  ],
  7: [
    [7, 7, 0],
    [0, 7, 7],
  ],
};

export const TETROMINO_PALETTE: Record<TetrominoId, BlockColorPalette> = {
  1: { main: '#06B6D4', light: '#67E8F9', dark: '#0E7490', glow: 'rgba(6, 182, 212, 0.34)' },
  2: { main: '#38BDF8', light: '#BAE6FD', dark: '#0284C7', glow: 'rgba(56, 189, 248, 0.34)' },
  3: { main: '#8B5CF6', light: '#C4B5FD', dark: '#6D28D9', glow: 'rgba(139, 92, 246, 0.34)' },
  4: { main: '#2563EB', light: '#93C5FD', dark: '#1D4ED8', glow: 'rgba(37, 99, 235, 0.34)' },
  5: { main: '#0EA5E9', light: '#7DD3FC', dark: '#0369A1', glow: 'rgba(14, 165, 233, 0.34)' },
  6: { main: '#10B981', light: '#6EE7B7', dark: '#047857', glow: 'rgba(16, 185, 129, 0.34)' },
  7: { main: '#F43F5E', light: '#FDA4AF', dark: '#BE123C', glow: 'rgba(244, 63, 94, 0.34)' },
};

const ALL_TETROMINO_IDS: readonly TetrominoId[] = [1, 2, 3, 4, 5, 6, 7];

export function getShapeForPiece(id: TetrominoId): number[][] {
  return BASE_SHAPES[id].map((row) => [...row]);
}

export function rotateShapeMatrix(matrix: ShapeMatrix, cw: boolean): number[][] {
  const rows = matrix.length;
  const cols = matrix[0].length;
  const result: number[][] = Array.from({ length: cols }, () => Array<number>(rows).fill(0));
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      if (cw) {
        result[c][rows - 1 - r] = matrix[r][c];
      } else {
        result[cols - 1 - c][r] = matrix[r][c];
      }
    }
  }
  return result;
}

export function clearCompletedRows(board: number[][]): { board: number[][]; cleared: number } {
  const remaining = board.filter((row) => row.some((cell) => cell === 0));
  const cleared = board.length - remaining.length;
  const emptyRows = Array.from({ length: cleared }, () => Array<number>(BLOCK_COLS).fill(0));
  return {
    board: [...emptyRows, ...remaining],
    cleared,
  };
}

function nextRandom(world: BlockStackWorld): number {
  let t = (world.rngState + 0x6d2b79f5) | 0;
  world.rngState = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function refillBag(world: BlockStackWorld): void {
  const fresh: TetrominoId[] = [...ALL_TETROMINO_IDS];
  for (let i = fresh.length - 1; i > 0; i -= 1) {
    const j = Math.floor(nextRandom(world) * (i + 1));
    const tmp = fresh[i];
    fresh[i] = fresh[j];
    fresh[j] = tmp;
  }
  world.bag.push(...fresh);
}

function drawFromBag(world: BlockStackWorld): TetrominoId {
  if (world.bag.length === 0) {
    refillBag(world);
  }
  return world.bag.shift()!;
}

function ensureNextQueue(world: BlockStackWorld): void {
  while (world.nextQueue.length < 3) {
    world.nextQueue.push(drawFromBag(world));
  }
}

export function computeGravityInterval(level: number): number {
  const clamped = Math.max(1, level);
  return Number(Math.max(0.085, 0.78 * Math.pow(0.84, clamped - 1)).toFixed(4));
}

export function pieceCollides(
  board: readonly (readonly number[])[],
  matrix: readonly (readonly number[])[],
  ox: number,
  oy: number
): boolean {
  for (let r = 0; r < matrix.length; r += 1) {
    for (let c = 0; c < matrix[r].length; c += 1) {
      if (!matrix[r][c]) continue;
      const nx = ox + c;
      const ny = oy + r;
      if (nx < 0 || nx >= BLOCK_COLS || ny >= BLOCK_ROWS) {
        return true;
      }
      if (ny >= 0 && board[ny][nx] !== 0) {
        return true;
      }
    }
  }
  return false;
}

export function computeGhostY(world: BlockStackWorld): number {
  let gy = world.pieceY;
  while (!pieceCollides(world.board, world.pieceMatrix, world.pieceX, gy + 1)) {
    gy += 1;
  }
  return gy;
}

function createParticlePool(): BlockParticle[] {
  return Array.from({ length: PARTICLE_POOL_SIZE }, () => ({
    active: false,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    life: 0,
    maxLife: 0.35,
    size: 2.5,
    color: '#38BDF8',
  }));
}

function createTrailPool(): DropTrail[] {
  return Array.from({ length: TRAIL_POOL_SIZE }, () => ({
    active: false,
    x: 0,
    topY: 0,
    bottomY: 0,
    width: 1,
    life: 0,
    maxLife: 0.22,
    color: '#38BDF8',
  }));
}

function createCalloutPool(): BlockCallout[] {
  return Array.from({ length: CALLOUT_POOL_SIZE }, () => ({
    active: false,
    text: '',
    subText: '',
    x: 5,
    y: 9,
    life: 0,
    maxLife: 0.85,
    color: '#E0F2FE',
  }));
}

function emitParticles(
  world: BlockStackWorld,
  gx: number,
  gy: number,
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
    p.x = gx;
    p.y = gy;
    p.vx = Math.cos(angle) * speed;
    p.vy = Math.sin(angle) * speed - 1.8;
    p.maxLife = 0.28 + nextRandom(world) * 0.28;
    p.life = p.maxLife;
    p.size = 2 + nextRandom(world) * 2.4;
    p.color = colors[Math.floor(nextRandom(world) * colors.length)] ?? '#FFFFFF';
    spawned += 1;
  }
}

function emitDropTrail(
  world: BlockStackWorld,
  x: number,
  topY: number,
  bottomY: number,
  width: number,
  color: string
): void {
  for (let i = 0; i < world.dropTrails.length; i += 1) {
    const tr = world.dropTrails[i];
    if (!tr.active) {
      tr.active = true;
      tr.x = x;
      tr.topY = topY;
      tr.bottomY = bottomY;
      tr.width = width;
      tr.maxLife = 0.2;
      tr.life = 0.2;
      tr.color = color;
      return;
    }
  }
}

function emitCallout(
  world: BlockStackWorld,
  text: string,
  subText: string,
  y: number,
  color: string
): void {
  for (let i = 0; i < world.callouts.length; i += 1) {
    const c = world.callouts[i];
    if (!c.active) {
      c.active = true;
      c.text = text;
      c.subText = subText;
      c.x = BLOCK_COLS * 0.5;
      c.y = Math.max(3, Math.min(BLOCK_ROWS - 3, y));
      c.maxLife = 0.85;
      c.life = 0.85;
      c.color = color;
      return;
    }
  }
}

function spawnNextPiece(
  world: BlockStackWorld,
  onSound?: (event: BlockSoundEvent) => void
): void {
  ensureNextQueue(world);
  const nextId = world.nextQueue.shift()!;
  ensureNextQueue(world);

  const matrix = getShapeForPiece(nextId);
  world.pieceId = nextId;
  world.pieceMatrix = matrix;
  world.pieceX = Math.floor((BLOCK_COLS - matrix[0].length) / 2);
  world.pieceY = 0;
  world.dropTimer = 0;
  world.lockTimer = 0;
  world.lockResets = 0;

  if (pieceCollides(world.board, world.pieceMatrix, world.pieceX, world.pieceY)) {
    world.gameOver = true;
    world.gameOverLock = 0.3;
    world.shakeTrauma = 0.65;
    world.highScore = Math.max(world.highScore, world.score);
    onSound?.('gameOver');
  }
}

function lockActivePiece(
  world: BlockStackWorld,
  fromHardDrop: boolean,
  onSound?: (event: BlockSoundEvent) => void
): void {
  const palette = TETROMINO_PALETTE[world.pieceId];
  let landedRowsMin = BLOCK_ROWS;
  let landedRowsMax = 0;

  for (let r = 0; r < world.pieceMatrix.length; r += 1) {
    for (let c = 0; c < world.pieceMatrix[r].length; c += 1) {
      if (!world.pieceMatrix[r][c]) continue;
      const ny = world.pieceY + r;
      const nx = world.pieceX + c;
      if (ny >= 0 && ny < BLOCK_ROWS && nx >= 0 && nx < BLOCK_COLS) {
        world.board[ny][nx] = world.pieceId;
        landedRowsMin = Math.min(landedRowsMin, ny);
        landedRowsMax = Math.max(landedRowsMax, ny);
      }
    }
  }

  const fullRows: number[] = [];
  for (let r = 0; r < BLOCK_ROWS; r += 1) {
    if (world.board[r].every((cell) => cell !== 0)) {
      fullRows.push(r);
    }
  }

  if (fullRows.length > 0) {
    for (const rowIdx of fullRows) {
      world.clearFlashes.push({ row: rowIdx, timer: 0.24, maxTimer: 0.24 });
      for (let c = 0; c < BLOCK_COLS; c += 1) {
        const cellVal = world.board[rowIdx][c] as TetrominoId;
        const pal = TETROMINO_PALETTE[cellVal] ?? palette;
        emitParticles(world, c + 0.5, rowIdx + 0.5, 3, [pal.main, pal.light, '#FFFFFF'], 1.4, 5.4);
      }
    }

    const clearedResult = clearCompletedRows(world.board);
    world.board = clearedResult.board;
    const cleared = clearedResult.cleared;

    const prevLevel = world.level;
    world.lines += cleared;
    world.level = Math.floor(world.lines / 10) + 1;

    world.combo += 1;
    const baseTable = [0, 100, 300, 500, 800];
    let gained = (baseTable[cleared] ?? 800) * world.level;

    const isQuad = cleared >= 4;
    let b2bTriggered = false;
    if (isQuad) {
      if (world.backToBack) {
        gained = Math.round(gained * 1.5);
        b2bTriggered = true;
      }
      world.backToBack = true;
    } else {
      world.backToBack = false;
    }

    if (world.combo > 1) {
      gained += 50 * (world.combo - 1) * world.level;
    }

    const allClear = world.board.every((row) => row.every((cell) => cell === 0));
    if (allClear) {
      gained += 1200 * world.level;
    }

    world.score += gained;
    world.highScore = Math.max(world.highScore, world.score);
    world.shakeTrauma = Math.min(1, world.shakeTrauma + (isQuad ? 0.55 : 0.16 + cleared * 0.08));

    const label = allClear
      ? 'PERFECT!'
      : isQuad
        ? b2bTriggered
          ? 'B2B QUAD!'
          : 'QUAD!'
        : cleared === 3
          ? 'TRIPLE'
          : cleared === 2
            ? 'DOUBLE'
            : world.combo > 1
              ? `COMBO ×${world.combo}`
              : `+${gained}`;
    const subText =
      label.startsWith('+')
        ? ''
        : world.combo > 1 && !label.startsWith('COMBO')
          ? `COMBO ×${world.combo} · +${gained}`
          : `+${gained}`;

    emitCallout(
      world,
      label,
      subText,
      fullRows[0],
      isQuad || allClear ? '#67E8F9' : '#E0F2FE'
    );

    if (world.level > prevLevel) {
      onSound?.('levelUp');
    } else {
      onSound?.(isQuad ? 'quad' : 'clear');
    }
  } else {
    world.combo = 0;
    if (fromHardDrop) {
      world.boardKickY = 3.2;
      world.shakeTrauma = Math.min(1, world.shakeTrauma + 0.12);
      emitParticles(
        world,
        world.pieceX + world.pieceMatrix[0].length * 0.5,
        landedRowsMax + 0.9,
        6,
        [palette.light, '#E2E8F0'],
        0.9,
        3.2
      );
      onSound?.('hardDrop');
    } else {
      onSound?.('lock');
    }
  }

  spawnNextPiece(world, onSound);
}

export function createBlockStackWorld(highScore = 0, seed = 8842): BlockStackWorld {
  const world: BlockStackWorld = {
    board: Array.from({ length: BLOCK_ROWS }, () => Array<number>(BLOCK_COLS).fill(0)),
    pieceId: 1,
    pieceMatrix: getShapeForPiece(1),
    pieceX: 3,
    pieceY: 0,
    nextQueue: [],
    bag: [],
    score: 0,
    highScore: Math.max(0, Math.round(highScore)),
    lines: 0,
    level: 1,
    combo: 0,
    backToBack: false,
    dropTimer: 0,
    lockTimer: 0,
    lockResets: 0,
    dasTimer: 0,
    dasDir: 0,
    softDropTimer: 0,
    boardKickY: 0,
    shakeTrauma: 0,
    elapsed: 0,
    gameOver: false,
    gameOverLock: 0,
    clearFlashes: [],
    dropTrails: createTrailPool(),
    particles: createParticlePool(),
    callouts: createCalloutPool(),
    rngState: seed | 0,
  };
  ensureNextQueue(world);
  spawnNextPiece(world);
  return world;
}

function tryMoveHorizontal(
  world: BlockStackWorld,
  dx: -1 | 1,
  onSound?: (event: BlockSoundEvent) => void
): boolean {
  if (pieceCollides(world.board, world.pieceMatrix, world.pieceX + dx, world.pieceY)) {
    return false;
  }
  world.pieceX += dx;
  if (world.lockTimer > 0 && world.lockResets < MAX_LOCK_RESETS) {
    world.lockTimer = 0;
    world.lockResets += 1;
  }
  onSound?.('move');
  return true;
}

export function tryRotateActivePiece(
  world: BlockStackWorld,
  cw: boolean,
  onSound?: (event: BlockSoundEvent) => void
): boolean {
  const rotated = rotateShapeMatrix(world.pieceMatrix, cw);
  const kicks: ReadonlyArray<readonly [number, number]> = [
    [0, 0],
    [-1, 0],
    [1, 0],
    [-2, 0],
    [2, 0],
    [-3, 0],
    [3, 0],
    [0, -1],
    [-1, -1],
    [1, -1],
    [0, -2],
  ];

  for (const [kx, ky] of kicks) {
    if (!pieceCollides(world.board, rotated, world.pieceX + kx, world.pieceY + ky)) {
      world.pieceMatrix = rotated;
      world.pieceX += kx;
      world.pieceY += ky;
      if (world.lockTimer > 0 && world.lockResets < MAX_LOCK_RESETS) {
        world.lockTimer = 0;
        world.lockResets += 1;
      }
      onSound?.('rotate');
      return true;
    }
  }
  return false;
}

export function stepBlockStackWorld(
  world: BlockStackWorld,
  dt: number,
  input: AmcInputState,
  onSound?: (event: BlockSoundEvent) => void
): void {
  const clampedDt = Math.min(Math.max(dt, 0), 0.05);
  world.elapsed += clampedDt;
  world.shakeTrauma = Math.max(0, world.shakeTrauma - clampedDt * 2.8);
  world.boardKickY *= Math.max(0, 1 - clampedDt * 18);

  for (let i = world.clearFlashes.length - 1; i >= 0; i -= 1) {
    world.clearFlashes[i].timer -= clampedDt;
    if (world.clearFlashes[i].timer <= 0) {
      world.clearFlashes.splice(i, 1);
    }
  }

  for (let i = 0; i < world.dropTrails.length; i += 1) {
    const tr = world.dropTrails[i];
    if (!tr.active) continue;
    tr.life -= clampedDt;
    if (tr.life <= 0) {
      tr.active = false;
    }
  }

  for (let i = 0; i < world.particles.length; i += 1) {
    const p = world.particles[i];
    if (!p.active) continue;
    p.life -= clampedDt;
    if (p.life <= 0) {
      p.active = false;
      continue;
    }
    p.vy += 12 * clampedDt;
    p.x += p.vx * clampedDt;
    p.y += p.vy * clampedDt;
  }

  for (let i = 0; i < world.callouts.length; i += 1) {
    const c = world.callouts[i];
    if (!c.active) continue;
    c.life -= clampedDt;
    if (c.life <= 0) {
      c.active = false;
      continue;
    }
    c.y -= clampedDt * 1.4;
  }

  if (world.gameOver) {
    world.gameOverLock = Math.max(0, world.gameOverLock - clampedDt);
    if (world.gameOverLock <= 0 && hasAnyJustPressed(input)) {
      const best = Math.max(world.highScore, world.score);
      const fresh = createBlockStackWorld(best, (world.rngState + 3571) | 0);
      Object.assign(world, fresh);
      onSound?.('restart');
    }
    return;
  }

  if (input.justPressed.left) {
    world.dasDir = -1;
    world.dasTimer = 0.145;
    tryMoveHorizontal(world, -1, onSound);
  } else if (input.justPressed.right) {
    world.dasDir = 1;
    world.dasTimer = 0.145;
    tryMoveHorizontal(world, 1, onSound);
  } else {
    const heldDir: -1 | 0 | 1 =
      input.held.left && !input.held.right ? -1 : input.held.right && !input.held.left ? 1 : 0;
    if (heldDir === 0) {
      world.dasDir = 0;
      world.dasTimer = 0;
    } else if (heldDir !== world.dasDir) {
      world.dasDir = heldDir;
      world.dasTimer = 0.145;
      tryMoveHorizontal(world, heldDir, onSound);
    } else {
      world.dasTimer -= clampedDt;
      if (world.dasTimer <= 0) {
        world.dasTimer = 0.048;
        tryMoveHorizontal(world, heldDir, onSound);
      }
    }
  }

  if (input.justPressed.rotateCw) {
    tryRotateActivePiece(world, true, onSound);
  } else if (input.justPressed.rotateCcw) {
    tryRotateActivePiece(world, false, onSound);
  }

  if (input.justPressed.up) {
    const startY = world.pieceY;
    const ghostY = computeGhostY(world);
    const dropDist = Math.max(0, ghostY - startY);
    if (dropDist > 0) {
      world.score += dropDist * 2;
      world.highScore = Math.max(world.highScore, world.score);
      const pal = TETROMINO_PALETTE[world.pieceId];
      emitDropTrail(
        world,
        world.pieceX,
        startY,
        ghostY + world.pieceMatrix.length,
        world.pieceMatrix[0].length,
        pal.main
      );
    }
    world.pieceY = ghostY;
    lockActivePiece(world, true, onSound);
    return;
  }

  const grounded = pieceCollides(world.board, world.pieceMatrix, world.pieceX, world.pieceY + 1);
  if (grounded) {
    world.lockTimer += clampedDt * (input.held.down ? 2.4 : 1);
    if (world.lockTimer >= LOCK_DELAY_SEC) {
      lockActivePiece(world, false, onSound);
    }
    return;
  }

  world.lockTimer = 0;
  const gravityInterval = computeGravityInterval(world.level);
  const effectiveInterval = input.held.down ? Math.min(0.045, gravityInterval * 0.25) : gravityInterval;

  world.dropTimer += clampedDt;
  if (world.dropTimer >= effectiveInterval) {
    world.dropTimer -= effectiveInterval;
    if (!pieceCollides(world.board, world.pieceMatrix, world.pieceX, world.pieceY + 1)) {
      world.pieceY += 1;
      if (input.held.down) {
        world.score += 1;
        world.highScore = Math.max(world.highScore, world.score);
        world.softDropTimer -= clampedDt;
        if (world.softDropTimer <= 0) {
          world.softDropTimer = 0.08;
          onSound?.('softDrop');
        }
      }
    }
  }
}

export function serializeBlockStackWorld(world: BlockStackWorld): Record<string, unknown> {
  return {
    board: world.board,
    score: world.score,
    highScore: Math.max(world.highScore, world.score),
    lines: world.lines,
    level: world.level,
  };
}

export function deserializeBlockStackWorld(
  world: BlockStackWorld,
  state: Record<string, unknown>
): boolean {
  if (!Array.isArray(state.board) || state.board.length !== BLOCK_ROWS) {
    return false;
  }
  const parsedBoard: number[][] = [];
  for (const row of state.board) {
    if (!Array.isArray(row) || row.length !== BLOCK_COLS) {
      return false;
    }
    parsedBoard.push(
      row.map((v) => {
        if (typeof v !== 'number' || v <= 0) return 0;
        const clamped = Math.max(1, Math.min(7, Math.round(v)));
        return clamped;
      })
    );
  }

  const score = typeof state.score === 'number' ? Math.max(0, Math.round(state.score)) : 0;
  const highScore =
    typeof state.highScore === 'number'
      ? Math.max(score, Math.round(state.highScore))
      : score;
  const lines = typeof state.lines === 'number' ? Math.max(0, Math.round(state.lines)) : 0;
  const level =
    typeof state.level === 'number'
      ? Math.max(1, Math.round(state.level))
      : Math.floor(lines / 10) + 1;

  const fresh = createBlockStackWorld(highScore, world.rngState);
  fresh.board = parsedBoard;
  fresh.score = score;
  fresh.highScore = highScore;
  fresh.lines = lines;
  fresh.level = level;
  Object.assign(world, fresh);
  return true;
}
