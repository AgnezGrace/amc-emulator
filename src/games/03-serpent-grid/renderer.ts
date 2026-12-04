import { PLAYER_SKIN, WILD_SKINS, skinColor, type SerpentSkin } from './wildSkins';
import { MIN_SERPENT_LENGTH, computeDifficultyProfile } from './engine';
import type { ArenaRock, PreyEntity, SerpentWorldState } from './types';

type Vec2 = {
  x: number;
  y: number;
};

type SpineSample = {
  x: number;
  y: number;
  tx: number;
  ty: number;
  ratio: number;
  dist: number;
  radius: number;
};

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeOutQuad(t: number): number {
  return 1 - (1 - t) * (1 - t);
}

function blendHex(hexA: string, hexB: string, t: number): string {
  const clamped = Math.max(0, Math.min(1, t));
  const a = parseInt(hexA.slice(1), 16);
  const b = parseInt(hexB.slice(1), 16);
  const r = Math.round(lerp((a >> 16) & 255, (b >> 16) & 255, clamped));
  const g = Math.round(lerp((a >> 8) & 255, (b >> 8) & 255, clamped));
  const bl = Math.round(lerp(a & 255, b & 255, clamped));
  return `rgb(${r}, ${g}, ${bl})`;
}

function tileHash(x: number, y: number, salt: number): number {
  let h = (x * 374761393 + y * 668265263 + salt * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function drawLightningGlyph(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  fill: string
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(size * 0.14, -size * 0.56);
  ctx.lineTo(-size * 0.42, size * 0.08);
  ctx.lineTo(-size * 0.04, size * 0.08);
  ctx.lineTo(-size * 0.18, size * 0.56);
  ctx.lineTo(size * 0.42, -size * 0.08);
  ctx.lineTo(size * 0.04, -size * 0.08);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

type CanopyBush = {
  gx: number;
  gy: number;
  variant: number;
  scaleFactor: number;
  spriteKind: number;
};

const canopyLayoutCache = new Map<string, CanopyBush[]>();

function getCanopyBushes(gridCols: number, gridRows: number): readonly CanopyBush[] {
  const key = `${gridCols}x${gridRows}:v3`;
  const cached = canopyLayoutCache.get(key);
  if (cached) {
    return cached;
  }

  const bushes: CanopyBush[] = [];
  const midX = Math.floor(gridCols * 0.5);
  const midY = Math.floor(gridRows * 0.5);
  const sectorCols = 4;
  const sectorRows = 5;
  const sectorW = gridCols / sectorCols;
  const sectorH = gridRows / sectorRows;

  for (let sy = 0; sy < sectorRows; sy += 1) {
    for (let sx = 0; sx < sectorCols; sx += 1) {
      const baseX = (sx + 0.5) * sectorW;
      const baseY = (sy + 0.5) * sectorH;
      const jx = (tileHash(sx, sy, 521) - 0.5) * sectorW * 0.54;
      const jy = (tileHash(sx, sy, 541) - 0.5) * sectorH * 0.54;
      const gx = Math.max(1.35, Math.min(gridCols - 1.35, baseX + jx));
      const gy = Math.max(1.35, Math.min(gridRows - 1.35, baseY + jy));

      if (gx >= midX - 4.4 && gx <= midX + 3.8 && gy >= midY - 1.6 && gy <= midY + 1.6) {
        continue;
      }

      const roll = tileHash(sx, sy, 563);
      if (roll < 0.88) {
        const variant = tileHash(sx, sy, 577);
        const scaleFactor = 1.08 + tileHash(sx, sy, 593) * 0.34;
        const spriteKind = Math.floor(variant * 4) % 4;
        bushes.push({
          gx,
          gy,
          variant,
          scaleFactor,
          spriteKind,
        });
      }
    }
  }

  canopyLayoutCache.set(key, bushes);
  return bushes;
}

function drawCanopyGroundShadow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  cell: number,
  scaleFactor: number
): void {
  const scale = cell * scaleFactor;
  ctx.save();
  ctx.translate(cx, cy);

  ctx.fillStyle = 'rgba(4, 13, 7, 0.42)';
  ctx.beginPath();
  ctx.ellipse(scale * 0.09, scale * 0.32, scale * 1.06, scale * 0.52, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(6, 18, 10, 0.32)';
  ctx.beginPath();
  ctx.ellipse(0, scale * 0.22, scale * 0.82, scale * 0.4, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawBotanicalCanopyArtwork(
  ctx: CanvasRenderingContext2D,
  scale: number,
  spriteKind: number
): void {
  if (spriteKind === 0) {
    const outerLobes: readonly [number, number, number, number, number][] = [
      [-0.64, 0.14, 0.36, 0.25, -0.45],
      [0.64, 0.12, 0.35, 0.24, 0.42],
      [-0.52, -0.26, 0.34, 0.23, -0.68],
      [0.52, -0.24, 0.34, 0.23, 0.65],
      [-0.22, -0.46, 0.33, 0.24, -0.24],
      [0.24, -0.44, 0.32, 0.23, 0.26],
      [-0.3, 0.34, 0.35, 0.23, -0.18],
      [0.3, 0.34, 0.35, 0.23, 0.18],
      [0.0, 0.42, 0.34, 0.21, 0.0],
    ];
    ctx.fillStyle = '#0D2C17';
    ctx.strokeStyle = '#06150B';
    ctx.lineWidth = Math.max(0.85, scale * 0.042);
    for (const [lx, ly, rx, ry, rot] of outerLobes) {
      ctx.beginPath();
      ctx.ellipse(lx * scale, ly * scale, rx * scale, ry * scale, rot, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    const midLobes: readonly [number, number, number, number, number][] = [
      [-0.44, 0.04, 0.3, 0.2, -0.42],
      [0.44, 0.04, 0.29, 0.2, 0.42],
      [-0.28, -0.28, 0.29, 0.19, -0.35],
      [0.28, -0.26, 0.28, 0.19, 0.32],
      [-0.14, 0.2, 0.28, 0.18, -0.15],
      [0.18, 0.18, 0.27, 0.18, 0.16],
      [0.0, -0.02, 0.32, 0.22, 0.0],
    ];
    ctx.fillStyle = '#1B572F';
    for (const [lx, ly, rx, ry, rot] of midLobes) {
      ctx.beginPath();
      ctx.ellipse(lx * scale, ly * scale, rx * scale, ry * scale, rot, 0, Math.PI * 2);
      ctx.fill();
    }

    const crownLeaves: readonly [number, number, number, number, number][] = [
      [-0.32, -0.14, 0.21, 0.125, -0.52],
      [0.24, -0.2, 0.2, 0.12, 0.38],
      [-0.04, -0.3, 0.19, 0.11, -0.12],
      [0.34, 0.04, 0.18, 0.105, 0.44],
      [-0.26, 0.14, 0.18, 0.105, -0.32],
      [0.02, 0.02, 0.22, 0.13, -0.16],
    ];
    ctx.fillStyle = '#38964D';
    for (const [lx, ly, rx, ry, rot] of crownLeaves) {
      ctx.beginPath();
      ctx.ellipse(lx * scale, ly * scale, rx * scale, ry * scale, rot, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = '#84E695';
    ctx.beginPath();
    ctx.ellipse(-scale * 0.32, -scale * 0.18, scale * 0.11, scale * 0.055, -0.5, 0, Math.PI * 2);
    ctx.ellipse(scale * 0.2, -scale * 0.24, scale * 0.1, scale * 0.05, 0.3, 0, Math.PI * 2);
    ctx.ellipse(-scale * 0.02, -scale * 0.04, scale * 0.09, scale * 0.045, -0.15, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#FEF08A';
    ctx.beginPath();
    ctx.arc(-scale * 0.18, -scale * 0.08, Math.max(1.2, scale * 0.068), 0, Math.PI * 2);
    ctx.arc(scale * 0.26, -scale * 0.06, Math.max(1.1, scale * 0.06), 0, Math.PI * 2);
    ctx.arc(scale * 0.04, scale * 0.18, Math.max(1.05, scale * 0.056), 0, Math.PI * 2);
    ctx.fill();
  } else if (spriteKind === 1) {
    const frondCount = 11;
    for (let i = 0; i < frondCount; i += 1) {
      const ang = (i / frondCount) * Math.PI * 2 - Math.PI * 0.5;
      const len = scale * (0.86 + (i % 2) * 0.22);
      const tipX = Math.cos(ang) * len;
      const tipY = Math.sin(ang) * len * 0.86;
      const perpX = -Math.sin(ang);
      const perpY = Math.cos(ang) * 0.86;

      ctx.fillStyle = i % 2 === 0 ? '#0F361D' : '#1E5E34';
      ctx.strokeStyle = '#07190E';
      ctx.lineWidth = Math.max(0.75, scale * 0.036);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(
        tipX * 0.48 + perpX * scale * 0.24,
        tipY * 0.48 + perpY * scale * 0.24,
        tipX,
        tipY
      );
      ctx.quadraticCurveTo(
        tipX * 0.48 - perpX * scale * 0.24,
        tipY * 0.48 - perpY * scale * 0.24,
        0,
        0
      );
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = i % 2 === 0 ? '#4FB665' : '#78DC8A';
      ctx.lineWidth = Math.max(0.7, scale * 0.032);
      ctx.beginPath();
      ctx.moveTo(tipX * 0.1, tipY * 0.1);
      ctx.lineTo(tipX * 0.86, tipY * 0.86);
      ctx.stroke();
    }

    ctx.fillStyle = '#082011';
    ctx.beginPath();
    ctx.arc(0, 0, scale * 0.16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#86EFAC';
    ctx.beginPath();
    ctx.arc(-scale * 0.04, -scale * 0.04, scale * 0.068, 0, Math.PI * 2);
    ctx.fill();
  } else if (spriteKind === 2) {
    ctx.strokeStyle = '#332418';
    ctx.lineWidth = Math.max(1.1, scale * 0.055);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-scale * 0.48, scale * 0.28);
    ctx.lineTo(scale * 0.18, -scale * 0.18);
    ctx.moveTo(scale * 0.42, scale * 0.26);
    ctx.lineTo(-scale * 0.12, -scale * 0.14);
    ctx.stroke();

    const brambleClusters: readonly [number, number, number, string][] = [
      [-0.54, 0.16, 0.36, '#0D2F1A'],
      [0.52, 0.16, 0.34, '#0C2C18'],
      [-0.22, -0.28, 0.38, '#133D22'],
      [0.28, -0.22, 0.35, '#164627'],
      [0.0, 0.24, 0.34, '#133C21'],
      [-0.38, -0.02, 0.29, '#205D34'],
      [0.24, 0.06, 0.28, '#266A3C'],
      [-0.1, -0.26, 0.26, '#39914F'],
      [0.24, -0.2, 0.23, '#44A15A'],
    ];
    ctx.strokeStyle = '#07170D';
    ctx.lineWidth = Math.max(0.75, scale * 0.036);
    for (let i = 0; i < brambleClusters.length; i += 1) {
      const [lx, ly, r, col] = brambleClusters[i];
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(lx * scale, ly * scale, r * scale, 0, Math.PI * 2);
      ctx.fill();
      if (i < 5) {
        ctx.stroke();
      }
    }

    ctx.fillStyle = '#82E494';
    ctx.beginPath();
    ctx.ellipse(-scale * 0.2, -scale * 0.32, scale * 0.13, scale * 0.062, -0.35, 0, Math.PI * 2);
    ctx.ellipse(scale * 0.24, -scale * 0.24, scale * 0.11, scale * 0.055, 0.25, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#FB7185';
    ctx.beginPath();
    ctx.arc(-scale * 0.3, scale * 0.04, Math.max(1.1, scale * 0.06), 0, Math.PI * 2);
    ctx.arc(scale * 0.2, scale * 0.1, Math.max(1.1, scale * 0.058), 0, Math.PI * 2);
    ctx.arc(-scale * 0.04, -scale * 0.12, Math.max(1.0, scale * 0.054), 0, Math.PI * 2);
    ctx.fill();
  } else {
    const broadLeaves: readonly [number, number, number, number, number, string][] = [
      [-0.56, 0.08, 0.44, 0.24, -0.32, '#10351D'],
      [0.54, 0.12, 0.42, 0.23, 0.34, '#0E311B'],
      [-0.36, -0.36, 0.42, 0.23, -0.82, '#144124'],
      [0.38, -0.34, 0.4, 0.22, 0.78, '#154426'],
      [0.0, 0.38, 0.42, 0.22, 0.05, '#123A20'],
      [-0.32, 0.16, 0.34, 0.19, -0.28, '#216237'],
      [0.3, 0.12, 0.33, 0.18, 0.28, '#24693B'],
      [-0.14, -0.24, 0.34, 0.18, -0.52, '#2B7743'],
      [0.18, -0.2, 0.31, 0.17, 0.48, '#32854B'],
      [0.0, 0.0, 0.3, 0.19, -0.1, '#44A25B'],
    ];
    ctx.strokeStyle = '#07180D';
    ctx.lineWidth = Math.max(0.75, scale * 0.036);
    for (let i = 0; i < broadLeaves.length; i += 1) {
      const [lx, ly, rx, ry, rot, col] = broadLeaves[i];
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.ellipse(lx * scale, ly * scale, rx * scale, ry * scale, rot, 0, Math.PI * 2);
      ctx.fill();
      if (i < 5) {
        ctx.stroke();
      }
    }

    ctx.fillStyle = '#8BE89C';
    ctx.beginPath();
    ctx.ellipse(-scale * 0.18, -scale * 0.26, scale * 0.12, scale * 0.052, -0.5, 0, Math.PI * 2);
    ctx.ellipse(scale * 0.18, -scale * 0.18, scale * 0.1, scale * 0.048, 0.45, 0, Math.PI * 2);
    ctx.ellipse(0, -scale * 0.02, scale * 0.09, scale * 0.045, -0.1, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#E0F2FE';
    ctx.beginPath();
    ctx.arc(-scale * 0.22, scale * 0.08, Math.max(1.0, scale * 0.052), 0, Math.PI * 2);
    ctx.arc(scale * 0.24, -scale * 0.06, Math.max(1.0, scale * 0.05), 0, Math.PI * 2);
    ctx.fill();
  }
}

type BushSpriteEntry = {
  canvas: HTMLCanvasElement;
  logicalSize: number;
};

const bushSpriteCache = new Map<string, BushSpriteEntry>();

function getBushSprite(
  spriteKind: number,
  scale: number,
  dpr: number
): BushSpriteEntry | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const quantizedScale = Math.max(8, Math.round(scale * 2) / 2);
  const key = `${spriteKind}:${quantizedScale}:${dpr}`;
  const cached = bushSpriteCache.get(key);
  if (cached) {
    return cached;
  }

  if (bushSpriteCache.size > 48) {
    bushSpriteCache.clear();
  }

  const logicalSize = Math.ceil(quantizedScale * 2.75);
  const offscreen = document.createElement('canvas');
  offscreen.width = Math.max(1, Math.round(logicalSize * dpr));
  offscreen.height = Math.max(1, Math.round(logicalSize * dpr));
  const octx = offscreen.getContext('2d');
  if (!octx) {
    return null;
  }

  octx.scale(dpr, dpr);
  octx.translate(logicalSize * 0.5, logicalSize * 0.5);
  drawBotanicalCanopyArtwork(octx, quantizedScale, spriteKind);

  const entry: BushSpriteEntry = { canvas: offscreen, logicalSize };
  bushSpriteCache.set(key, entry);
  return entry;
}

function drawGroundPebbles(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  cell: number,
  variant: number
): void {
  const s = cell * (0.37 + variant * 0.11);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((variant - 0.5) * 1.5);

  ctx.fillStyle = 'rgba(6, 16, 10, 0.46)';
  ctx.beginPath();
  ctx.ellipse(-s * 0.34, s * 0.52, s * 0.96, s * 0.48, 0, 0, Math.PI * 2);
  ctx.ellipse(s * 0.82, s * 0.34, s * 0.64, s * 0.36, 0, 0, Math.PI * 2);
  ctx.ellipse(-s * 0.14, -s * 0.72, s * 0.42, s * 0.25, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#47514D';
  ctx.strokeStyle = '#181E1C';
  ctx.lineWidth = Math.max(0.85, cell * 0.042);
  ctx.beginPath();
  ctx.moveTo(-s * 1.22, s * 0.26);
  ctx.lineTo(-s * 1.02, -s * 0.44);
  ctx.lineTo(-s * 0.22, -s * 0.64);
  ctx.lineTo(s * 0.34, -s * 0.16);
  ctx.lineTo(s * 0.18, s * 0.46);
  ctx.lineTo(-s * 0.74, s * 0.54);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#7A8982';
  ctx.beginPath();
  ctx.moveTo(-s * 0.96, -s * 0.38);
  ctx.lineTo(-s * 0.24, -s * 0.57);
  ctx.lineTo(s * 0.22, -s * 0.16);
  ctx.lineTo(-s * 0.42, s * 0.06);
  ctx.lineTo(-s * 0.98, s * 0.12);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#A4B4AC';
  ctx.beginPath();
  ctx.moveTo(-s * 0.82, -s * 0.34);
  ctx.lineTo(-s * 0.28, -s * 0.5);
  ctx.lineTo(-s * 0.05, -s * 0.22);
  ctx.lineTo(-s * 0.56, -s * 0.1);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(20, 26, 24, 0.55)';
  ctx.lineWidth = Math.max(0.6, cell * 0.026);
  ctx.beginPath();
  ctx.moveTo(-s * 0.46, -s * 0.45);
  ctx.lineTo(-s * 0.32, -s * 0.06);
  ctx.lineTo(s * 0.04, s * 0.24);
  ctx.stroke();

  ctx.fillStyle = '#535F5A';
  ctx.strokeStyle = '#181E1C';
  ctx.lineWidth = Math.max(0.8, cell * 0.038);
  ctx.beginPath();
  ctx.moveTo(s * 0.34, s * 0.2);
  ctx.lineTo(s * 0.54, -s * 0.32);
  ctx.lineTo(s * 1.12, -s * 0.24);
  ctx.lineTo(s * 1.24, s * 0.24);
  ctx.lineTo(s * 0.78, s * 0.42);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#7E8C86';
  ctx.beginPath();
  ctx.moveTo(s * 0.56, -s * 0.27);
  ctx.lineTo(s * 1.04, -s * 0.2);
  ctx.lineTo(s * 0.84, s * 0.02);
  ctx.lineTo(s * 0.48, -s * 0.01);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#5E6B65';
  ctx.beginPath();
  ctx.moveTo(-s * 0.48, -s * 0.76);
  ctx.lineTo(-s * 0.14, -s * 1.06);
  ctx.lineTo(s * 0.22, -s * 0.84);
  ctx.lineTo(s * 0.04, -s * 0.58);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = 'rgba(226, 232, 228, 0.52)';
  ctx.fillRect(-s * 0.58, -s * 0.26, Math.max(0.95, s * 0.16), Math.max(0.95, s * 0.16));
  ctx.fillRect(s * 0.74, -s * 0.14, Math.max(0.85, s * 0.14), Math.max(0.85, s * 0.14));

  ctx.fillStyle = '#2D6B3B';
  ctx.beginPath();
  ctx.ellipse(-s * 0.62, s * 0.36, s * 0.28, s * 0.13, 0.15, 0, Math.PI * 2);
  ctx.ellipse(s * 0.52, s * 0.28, s * 0.2, s * 0.1, -0.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawStaticGrassTuft(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  cell: number,
  variant: number
): void {
  const h = cell * (0.34 + variant * 0.15);
  const tilt = (variant - 0.5) * cell * 0.09;
  ctx.save();
  ctx.translate(cx, cy);

  ctx.fillStyle = 'rgba(6, 18, 10, 0.3)';
  ctx.beginPath();
  ctx.ellipse(0, cell * 0.02, cell * 0.16, cell * 0.055, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.lineCap = 'round';
  ctx.strokeStyle = '#143D22';
  ctx.lineWidth = Math.max(1.15, cell * 0.056);
  ctx.beginPath();
  ctx.moveTo(-cell * 0.07, 0);
  ctx.quadraticCurveTo(-cell * 0.14, -h * 0.45, -cell * 0.19 + tilt, -h * 0.8);
  ctx.moveTo(cell * 0.07, 0);
  ctx.quadraticCurveTo(cell * 0.14, -h * 0.42, cell * 0.19 + tilt, -h * 0.74);
  ctx.stroke();

  ctx.strokeStyle = variant > 0.5 ? '#3E9251' : '#2F7841';
  ctx.lineWidth = Math.max(1.0, cell * 0.048);
  ctx.beginPath();
  ctx.moveTo(-cell * 0.03, 0);
  ctx.quadraticCurveTo(-cell * 0.06, -h * 0.52, -cell * 0.09 + tilt, -h * 0.98);
  ctx.moveTo(0.01 * cell, 0);
  ctx.quadraticCurveTo(cell * 0.03, -h * 0.58, cell * 0.05 + tilt, -h * 1.06);
  ctx.moveTo(cell * 0.04, 0);
  ctx.quadraticCurveTo(cell * 0.1, -h * 0.46, cell * 0.13 + tilt, -h * 0.84);
  ctx.stroke();

  ctx.restore();
}

type TerrainCache = {
  key: string;
  canvas: HTMLCanvasElement;
};

let terrainCache: TerrainCache | null = null;

function buildStaticTerrainCanvas(
  gridCols: number,
  gridRows: number,
  boardW: number,
  boardH: number,
  cell: number,
  intensityBucket: number,
  dpr: number
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const offscreen = document.createElement('canvas');
  offscreen.width = Math.max(1, Math.round(boardW * dpr));
  offscreen.height = Math.max(1, Math.round(boardH * dpr));
  const octx = offscreen.getContext('2d');
  if (!octx) {
    return null;
  }
  octx.scale(dpr, dpr);

  const intensity = intensityBucket / 10;
  const tileLight = blendHex('#2D603C', '#255233', intensity);
  const tileDark = blendHex('#265233', '#1E462B', intensity);

  for (let y = 0; y < gridRows; y += 1) {
    for (let x = 0; x < gridCols; x += 1) {
      const base = (x + y) % 2 === 0 ? tileLight : tileDark;
      octx.fillStyle = base;
      octx.fillRect(x * cell, y * cell, cell + 0.6, cell + 0.6);

      const dapple = tileHash(x, y, 7);
      if (dapple > 0.72) {
        octx.fillStyle = 'rgba(116, 214, 136, 0.055)';
        octx.fillRect(x * cell, y * cell, cell, cell);
      } else if (dapple < 0.22) {
        octx.fillStyle = 'rgba(7, 22, 12, 0.09)';
        octx.fillRect(x * cell, y * cell, cell, cell);
      }

      const speck = tileHash(x, y, 103);
      if (speck > 0.45) {
        octx.fillStyle = speck > 0.74 ? 'rgba(134, 239, 172, 0.09)' : 'rgba(12, 34, 18, 0.16)';
        const sx = (x + 0.2 + tileHash(x, y, 11) * 0.6) * cell;
        const sy = (y + 0.2 + tileHash(x, y, 19) * 0.6) * cell;
        octx.fillRect(sx, sy, Math.max(1.2, cell * 0.07), Math.max(1.2, cell * 0.07));
      }
    }
  }

  octx.strokeStyle = 'rgba(167, 243, 208, 0.065)';
  octx.lineWidth = 1;
  octx.beginPath();
  for (let x = 1; x < gridCols; x += 1) {
    const px = Math.round(x * cell) + 0.5;
    octx.moveTo(px, 0);
    octx.lineTo(px, boardH);
  }
  for (let y = 1; y < gridRows; y += 1) {
    const py = Math.round(y * cell) + 0.5;
    octx.moveTo(0, py);
    octx.lineTo(boardW, py);
  }
  octx.stroke();

  const bushes = getCanopyBushes(gridCols, gridRows);
  for (let i = 0; i < bushes.length; i += 1) {
    const b = bushes[i];
    drawCanopyGroundShadow(octx, b.gx * cell, b.gy * cell, cell, b.scaleFactor);
  }

  for (let y = 0; y < gridRows; y += 1) {
    for (let x = 0; x < gridCols; x += 1) {
      const roll = tileHash(x, y, 17);
      const offsetX = (tileHash(x, y, 31) - 0.5) * cell * 0.36;
      const offsetY = (tileHash(x, y, 53) - 0.5) * cell * 0.36;
      const variant = tileHash(x, y, 79);
      const cx = (x + 0.5) * cell + offsetX;
      const cy = (y + 0.5) * cell + offsetY;

      if (roll >= 0.14 && roll < 0.215) {
        const nearBush = bushes.some(
          (b) => Math.hypot(b.gx * cell - cx, b.gy * cell - cy) < cell * 1.45
        );
        if (!nearBush) {
          drawGroundPebbles(octx, cx, cy, cell, variant);
        }
      } else if (roll >= 0.28 && roll < 0.38) {
        drawStaticGrassTuft(octx, cx, cy + cell * 0.16, cell, variant);
      }
    }
  }

  return offscreen;
}

function drawArenaTerrain(
  ctx: CanvasRenderingContext2D,
  world: SerpentWorldState,
  ox: number,
  oy: number,
  cell: number,
  intensity: number
): void {
  const boardW = Math.round(world.gridCols * cell);
  const boardH = Math.round(world.gridRows * cell);
  const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
  const intensityBucket = Math.round(Math.max(0, Math.min(1, intensity)) * 10);
  const cacheKey = `${world.gridCols}x${world.gridRows}:${boardW}x${boardH}:${intensityBucket}:${dpr}:v3`;

  if (!terrainCache || terrainCache.key !== cacheKey) {
    const built = buildStaticTerrainCanvas(
      world.gridCols,
      world.gridRows,
      boardW,
      boardH,
      cell,
      intensityBucket,
      dpr
    );
    if (built) {
      terrainCache = { key: cacheKey, canvas: built };
    }
  }

  if (terrainCache) {
    ctx.drawImage(terrainCache.canvas, ox, oy, boardW, boardH);
  }
}

function drawForegroundCanopies(
  ctx: CanvasRenderingContext2D,
  world: SerpentWorldState,
  ox: number,
  oy: number,
  cell: number
): void {
  const bushes = getCanopyBushes(world.gridCols, world.gridRows);
  const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
  const moveT = world.gameOver ? 1 : world.moveProgress;
  const preyT = easeOutQuad(world.prey.moveProgress);
  const preyPxX = ox + (lerp(world.prey.prevX, world.prey.x, preyT) + 0.5) * cell;
  const preyPxY = oy + (lerp(world.prey.prevY, world.prey.y, preyT) + 0.5) * cell;

  const segCoords: Vec2[] = [];
  for (let i = 0; i < world.segments.length; i += 1) {
    const curr = world.segments[i];
    const prev = world.prevSegments[i] ?? curr;
    segCoords.push({
      x: ox + (lerp(prev.x, curr.x, moveT) + 0.5) * cell,
      y: oy + (lerp(prev.y, curr.y, moveT) + 0.5) * cell,
    });
  }

  const wild = world.wildlife.active;
  if (wild) for (let i = 0; i < wild.segments.length; i += 1) {
    const curr = wild.segments[i], prev = wild.prevSegments[i] ?? curr;
    segCoords.push({ x: ox + (lerp(prev.x, curr.x, wild.moveProgress) + 0.5) * cell,
      y: oy + (lerp(prev.y, curr.y, wild.moveProgress) + 0.5) * cell });
  }
  for (let i = 0; i < bushes.length; i += 1) {
    const b = bushes[i];
    const cx = ox + b.gx * cell;
    const cy = oy + b.gy * cell;
    const scale = cell * b.scaleFactor;
    const triggerRadius = scale * 1.28;

    let minDist = Math.hypot(preyPxX - cx, preyPxY - cy);
    for (let s = 0; s < segCoords.length; s += 1) {
      const d = Math.hypot(segCoords[s].x - cx, segCoords[s].y - cy);
      if (d < minDist) {
        minDist = d;
      }
    }

    const coverFactor =
      minDist < triggerRadius
        ? Math.max(0, Math.min(1, 1 - (minDist / triggerRadius) * 0.82))
        : 0;

    const sprite = getBushSprite(b.spriteKind, scale, dpr);
    const ambientRot = Math.sin(world.elapsedTime * 1.6 + b.gx * 1.3 + b.gy * 0.9) * 0.022;
    const rustleRot =
      coverFactor > 0.01
        ? Math.sin(world.elapsedTime * 24 + b.gx * 2.1 + b.gy * 1.7) * 0.095 * coverFactor
        : 0;
    const rustleShiftX =
      coverFactor > 0.01
        ? Math.cos(world.elapsedTime * 21 + b.gy * 1.9) * scale * 0.045 * coverFactor
        : 0;
    const partScale = 1 + coverFactor * 0.075;
    const alpha = lerp(0.97, 0.38, easeOutQuad(coverFactor));

    ctx.save();
    ctx.translate(cx + rustleShiftX, cy);
    ctx.rotate(ambientRot + rustleRot);
    ctx.scale(partScale, partScale);
    ctx.globalAlpha = alpha;

    if (sprite) {
      const half = sprite.logicalSize * 0.5;
      ctx.drawImage(sprite.canvas, -half, -half, sprite.logicalSize, sprite.logicalSize);
    } else {
      drawBotanicalCanopyArtwork(ctx, scale, b.spriteKind);
    }
    ctx.restore();
  }
}

function drawRock(
  ctx: CanvasRenderingContext2D,
  rock: ArenaRock,
  ox: number,
  oy: number,
  cell: number,
  time: number
): void {
  const cx = ox + (rock.x + 0.5) * cell;
  const cy = oy + (rock.y + 0.5) * cell;

  if (!rock.solid) {
    const pulse = 0.5 + 0.5 * Math.sin(time * 12);
    const tremorX = Math.sin(time * 38 + rock.seed * 10) * 1.1;
    ctx.save();
    ctx.translate(cx + tremorX, cy);
    ctx.strokeStyle = `rgba(253, 224, 71, ${0.42 + pulse * 0.45})`;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.arc(0, 0, cell * (0.34 + pulse * 0.08), 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = 'rgba(138, 152, 145, 0.72)';
    ctx.beginPath();
    ctx.arc(-cell * 0.12, cell * 0.08, cell * 0.11, 0, Math.PI * 2);
    ctx.arc(cell * 0.11, -cell * 0.06, cell * 0.09, 0, Math.PI * 2);
    ctx.arc(0, cell * 0.14, cell * 0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1.28, 1.28);

  ctx.fillStyle = 'rgba(5, 16, 9, 0.54)';
  ctx.beginPath();
  ctx.ellipse(cell * 0.03, cell * 0.27, cell * 0.45, cell * 0.22, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#3C4643';
  ctx.strokeStyle = '#141B18';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-cell * 0.4, cell * 0.2);
  ctx.lineTo(-cell * 0.36, -cell * 0.18);
  ctx.lineTo(-cell * 0.1, -cell * 0.4);
  ctx.lineTo(cell * 0.26, -cell * 0.3);
  ctx.lineTo(cell * 0.42, cell * 0.06);
  ctx.lineTo(cell * 0.27, cell * 0.32);
  ctx.lineTo(-cell * 0.22, cell * 0.34);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#5F6D68';
  ctx.beginPath();
  ctx.moveTo(-cell * 0.33, -cell * 0.14);
  ctx.lineTo(-cell * 0.08, -cell * 0.36);
  ctx.lineTo(cell * 0.22, -cell * 0.26);
  ctx.lineTo(cell * 0.1, 0.02 * cell);
  ctx.lineTo(-cell * 0.24, cell * 0.08);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#82938C';
  ctx.beginPath();
  ctx.moveTo(-cell * 0.26, -cell * 0.15);
  ctx.lineTo(-cell * 0.08, -cell * 0.32);
  ctx.lineTo(cell * 0.12, -cell * 0.24);
  ctx.lineTo(-cell * 0.06, -cell * 0.06);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(20, 27, 24, 0.68)';
  ctx.lineWidth = Math.max(0.8, cell * 0.04);
  ctx.beginPath();
  ctx.moveTo(cell * 0.05, -cell * 0.14);
  ctx.lineTo(cell * 0.14, cell * 0.04);
  ctx.lineTo(cell * 0.04, cell * 0.22);
  ctx.moveTo(cell * 0.14, cell * 0.04);
  ctx.lineTo(cell * 0.3, cell * 0.08);
  ctx.stroke();

  ctx.fillStyle = 'rgba(226, 235, 230, 0.48)';
  ctx.fillRect(-cell * 0.18, -cell * 0.12, cell * 0.06, cell * 0.06);
  ctx.fillRect(cell * 0.18, -cell * 0.06, cell * 0.05, cell * 0.05);

  ctx.fillStyle = '#14532D';
  ctx.beginPath();
  ctx.ellipse(-cell * 0.06, -cell * 0.25, cell * 0.24, cell * 0.12, -0.15, 0, Math.PI * 2);
  ctx.ellipse(cell * 0.14, -cell * 0.22, cell * 0.14, cell * 0.08, 0.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#2E8547';
  ctx.beginPath();
  ctx.ellipse(-cell * 0.09, -cell * 0.27, cell * 0.16, cell * 0.075, -0.15, 0, Math.PI * 2);
  ctx.ellipse(cell * 0.11, -cell * 0.24, cell * 0.09, cell * 0.045, 0.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#6BCB7E';
  ctx.beginPath();
  ctx.ellipse(-cell * 0.13, -cell * 0.29, cell * 0.07, cell * 0.032, -0.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawPrey(
  ctx: CanvasRenderingContext2D,
  prey: PreyEntity,
  ox: number,
  oy: number,
  cell: number,
  time: number,
  aiTier: number
): void {
  const eased = easeOutQuad(prey.moveProgress);
  const gx = lerp(prey.prevX, prey.x, eased);
  const gy = lerp(prey.prevY, prey.y, eased);
  const hopArc =
    prey.moveProgress < 1
      ? Math.sin(prey.moveProgress * Math.PI) * cell * 0.38
      : Math.abs(Math.sin(prey.hopPhase)) * cell * (prey.alerted ? 0.11 : 0.04);

  const jitterX = prey.alerted && prey.moveProgress >= 1 ? Math.sin(time * 42) * 1.1 : 0;
  const cx = ox + (gx + 0.5) * cell + jitterX;
  const cy = oy + (gy + 0.5) * cell;

  ctx.save();

  if (prey.alerted) {
    const ringPhase = (time * 2.6) % 1;
    ctx.strokeStyle =
      aiTier >= 3
        ? `rgba(244, 92, 127, ${(1 - ringPhase) * 0.62})`
        : prey.species === 'firefly'
          ? `rgba(56, 189, 248, ${(1 - ringPhase) * 0.62})`
          : `rgba(110, 231, 183, ${(1 - ringPhase) * 0.55})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy + cell * 0.05, cell * (0.28 + ringPhase * 0.38), 0, Math.PI * 2);
    ctx.stroke();
  }

  const shadowScale = Math.max(0.55, 1 - hopArc / (cell * 0.8));
  ctx.fillStyle = 'rgba(4, 8, 14, 0.45)';
  ctx.beginPath();
  ctx.ellipse(
    cx,
    cy + cell * 0.2,
    cell * 0.23 * shadowScale,
    cell * 0.105 * shadowScale,
    0,
    0,
    Math.PI * 2
  );
  ctx.fill();

  ctx.translate(cx, cy - hopArc);
  ctx.scale(0.78, 0.78);
  const flipX = prey.facingX < 0 ? -1 : 1;

  if (prey.species === 'mouse') {
    ctx.save();
    ctx.scale(flipX, 1);

    ctx.strokeStyle = '#FDA4AF';
    ctx.lineWidth = Math.max(1.4, cell * 0.09);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-cell * 0.24, cell * 0.06);
    ctx.quadraticCurveTo(
      -cell * 0.44,
      cell * 0.14 + Math.sin(time * 10) * 2,
      -cell * 0.42,
      -cell * 0.06
    );
    ctx.stroke();

    ctx.fillStyle = '#CBD5E1';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(0, cell * 0.03, cell * 0.3, cell * 0.23, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#F1F5F9';
    ctx.beginPath();
    ctx.ellipse(cell * 0.02, -cell * 0.04, cell * 0.18, cell * 0.11, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#CBD5E1';
    ctx.beginPath();
    ctx.arc(cell * 0.04, -cell * 0.2, cell * 0.13, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FDA4AF';
    ctx.beginPath();
    ctx.arc(cell * 0.05, -cell * 0.2, cell * 0.07, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.arc(cell * 0.15, -cell * 0.03, Math.max(1.5, cell * 0.07), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(cell * 0.17, -cell * 0.05, Math.max(0.7, cell * 0.025), 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#FB7185';
    ctx.beginPath();
    ctx.arc(cell * 0.29, cell * 0.02, Math.max(1.5, cell * 0.07), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (prey.species === 'frog') {
    ctx.save();
    ctx.scale(flipX, 1);

    ctx.fillStyle = '#15803D';
    ctx.strokeStyle = '#052E16';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(-cell * 0.16, cell * 0.14, cell * 0.15, cell * 0.1, -0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#34D399';
    ctx.beginPath();
    ctx.ellipse(0, cell * 0.04, cell * 0.3, cell * 0.23, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#A7F3D0';
    ctx.beginPath();
    ctx.ellipse(cell * 0.08, cell * 0.1, cell * 0.16, cell * 0.09, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#E2E8F0';
    ctx.beginPath();
    ctx.arc(cell * 0.1, -cell * 0.17, cell * 0.11, 0, Math.PI * 2);
    ctx.arc(cell * 0.22, -cell * 0.14, cell * 0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.arc(cell * 0.12, -cell * 0.17, cell * 0.045, 0, Math.PI * 2);
    ctx.arc(cell * 0.24, -cell * 0.14, cell * 0.045, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else {
    const hoverY = Math.sin(time * 9) * cell * 0.1;
    ctx.translate(0, hoverY);

    ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
    ctx.beginPath();
    ctx.arc(0, 0, cell * 0.44, 0, Math.PI * 2);
    ctx.fill();

    const wingFlap = Math.sin(time * 34) * 0.35;
    ctx.fillStyle = 'rgba(224, 242, 254, 0.88)';
    ctx.save();
    ctx.rotate(-0.45 + wingFlap);
    ctx.beginPath();
    ctx.ellipse(-cell * 0.14, -cell * 0.14, cell * 0.22, cell * 0.1, -0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.rotate(0.45 - wingFlap);
    ctx.beginPath();
    ctx.ellipse(cell * 0.14, -cell * 0.14, cell * 0.22, cell * 0.1, 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = '#0284C7';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.ellipse(0, -cell * 0.04, cell * 0.16, cell * 0.14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#38BDF8';
    ctx.beginPath();
    ctx.arc(0, cell * 0.13, cell * 0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#F8FAFC';
    ctx.beginPath();
    ctx.arc(-cell * 0.04, cell * 0.09, cell * 0.055, 0, Math.PI * 2);
    ctx.fill();
  }

  if (prey.alerted) {
    ctx.fillStyle = aiTier >= 3 ? '#F45C7F' : '#E2E8F0';
    ctx.strokeStyle = '#0B111A';
    ctx.lineWidth = 2.4;
    ctx.font = `800 ${Math.max(10, Math.round(cell * 0.56))}px "IBM Plex Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeText('!', 0, -cell * 0.55);
    ctx.fillText('!', 0, -cell * 0.55);
  }

  ctx.restore();
}

function buildSmoothSpine(
  rawPoints: readonly Vec2[],
  cell: number,
  world: SerpentWorldState,
  bodyWidth = 1
): SpineSample[] {
  const subdivided: Vec2[] = [];

  if (rawPoints.length === 1) {
    subdivided.push(rawPoints[0]);
  } else {
    subdivided.push(rawPoints[0]);
    const stepsPerCurve = 6;

    for (let i = 1; i < rawPoints.length - 1; i += 1) {
      const prev = rawPoints[i - 1];
      const curr = rawPoints[i];
      const next = rawPoints[i + 1];
      const startX = i === 1 ? prev.x : (prev.x + curr.x) * 0.5;
      const startY = i === 1 ? prev.y : (prev.y + curr.y) * 0.5;
      const endX = (curr.x + next.x) * 0.5;
      const endY = (curr.y + next.y) * 0.5;

      for (let s = 1; s <= stepsPerCurve; s += 1) {
        const u = s / stepsPerCurve;
        const inv = 1 - u;
        const px = inv * inv * startX + 2 * inv * u * curr.x + u * u * endX;
        const py = inv * inv * startY + 2 * inv * u * curr.y + u * u * endY;
        subdivided.push({ x: px, y: py });
      }
    }

    const last = rawPoints[rawPoints.length - 1];
    const beforeLast = rawPoints[rawPoints.length - 2];
    const tailAnchorX = rawPoints.length > 2 ? (beforeLast.x + last.x) * 0.5 : beforeLast.x;
    const tailAnchorY = rawPoints.length > 2 ? (beforeLast.y + last.y) * 0.5 : beforeLast.y;

    const tailDx = last.x - beforeLast.x;
    const tailDy = last.y - beforeLast.y;
    const tailLen = Math.hypot(tailDx, tailDy) || 1;
    const tailTipX = last.x + (tailDx / tailLen) * cell * 0.42;
    const tailTipY = last.y + (tailDy / tailLen) * cell * 0.42;

    for (let s = 1; s <= 6; s += 1) {
      const u = s / 6;
      const inv = 1 - u;
      subdivided.push({
        x: inv * inv * tailAnchorX + 2 * inv * u * last.x + u * u * tailTipX,
        y: inv * inv * tailAnchorY + 2 * inv * u * last.y + u * u * tailTipY,
      });
    }
  }

  const cumulative: number[] = [0];
  let totalLen = 0;
  for (let i = 1; i < subdivided.length; i += 1) {
    totalLen += Math.hypot(
      subdivided[i].x - subdivided[i - 1].x,
      subdivided[i].y - subdivided[i - 1].y
    );
    cumulative.push(totalLen);
  }
  const safeTotal = Math.max(1, totalLen);

  const samples: SpineSample[] = [];
  const lungePulse = world.lungeFlashTimer > 0 ? 1.35 : 1;

  for (let i = 0; i < subdivided.length; i += 1) {
    const prev = subdivided[Math.max(0, i - 1)];
    const next = subdivided[Math.min(subdivided.length - 1, i + 1)];
    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    const tLen = Math.hypot(tx, ty);
    if (tLen > 0.0001) {
      tx /= tLen;
      ty /= tLen;
    } else {
      tx = -world.dir.x;
      ty = -world.dir.y;
    }

    const ratio = cumulative[i] / safeTotal;
    const neckPinch = ratio < 0.1 ? lerp(0.62, 1, ratio / 0.1) : 1;
    const tailTaper =
      ratio < 0.34
        ? lerp(1, 0.96, ratio / 0.34)
        : Math.pow(Math.max(0, 1 - (ratio - 0.34) / 0.66), 0.78) * 0.96;

    const digestBoost =
      world.digestPulse >= 0
        ? Math.max(0, 1 - Math.abs(ratio - world.digestPulse) * 4.5) * 0.22
        : 0;

    const baseR = cell * (0.275 * neckPinch * tailTaper + digestBoost * 0.19);
    const radius = i === subdivided.length - 1 ? Math.max(0.55, cell * 0.02) : Math.max(0.9, baseR * bodyWidth);

    const swayWeight = Math.max(0, (ratio - 0.5) / 0.5);
    const sway =
      world.gameOver
        ? 0
        : Math.sin(world.elapsedTime * 7.8 * lungePulse - ratio * 11.5) *
          cell *
          0.07 *
          swayWeight *
          swayWeight;

    const nx = -ty;
    const ny = tx;

    samples.push({
      x: subdivided[i].x + nx * sway,
      y: subdivided[i].y + ny * sway,
      tx,
      ty,
      ratio,
      dist: cumulative[i],
      radius,
    });
  }

  return samples;
}

function buildBodyContourPath(
  ctx: CanvasRenderingContext2D,
  samples: readonly SpineSample[],
  offsetX = 0,
  offsetY = 0
): void {
  if (samples.length < 2) return;

  const left: Vec2[] = [];
  const right: Vec2[] = [];

  for (let i = 0; i < samples.length; i += 1) {
    const s = samples[i];
    const nx = -s.ty;
    const ny = s.tx;
    left.push({
      x: s.x + nx * s.radius + offsetX,
      y: s.y + ny * s.radius + offsetY,
    });
    right.push({
      x: s.x - nx * s.radius + offsetX,
      y: s.y - ny * s.radius + offsetY,
    });
  }

  const tip = samples[samples.length - 1];

  ctx.beginPath();
  ctx.moveTo(left[0].x, left[0].y);
  for (let i = 1; i < left.length; i += 1) {
    ctx.lineTo(left[i].x, left[i].y);
  }
  ctx.lineTo(
    tip.x + tip.tx * Math.max(2.5, tip.radius * 2.2) + offsetX,
    tip.y + tip.ty * Math.max(2.5, tip.radius * 2.2) + offsetY
  );
  for (let i = right.length - 1; i >= 0; i -= 1) {
    ctx.lineTo(right[i].x, right[i].y);
  }
  ctx.closePath();
}

function drawLungeStreak(
  ctx: CanvasRenderingContext2D,
  world: SerpentWorldState,
  ox: number,
  oy: number,
  cell: number
): void {
  if (world.lungeFlashTimer <= 0 || !world.lungeFrom || !world.lungeTo) return;
  const alpha = Math.max(0, Math.min(1, world.lungeFlashTimer / 0.28));
  const fx = ox + (world.lungeFrom.x + 0.5) * cell;
  const fy = oy + (world.lungeFrom.y + 0.5) * cell;
  const tx = ox + (world.lungeTo.x + 0.5) * cell;
  const ty = oy + (world.lungeTo.y + 0.5) * cell;
  const dx = tx - fx;
  const dy = ty - fy;
  const len = Math.hypot(dx, dy);
  if (len < 2) return;
  const angle = Math.atan2(dy, dx);

  ctx.save();
  ctx.translate(fx, fy);
  ctx.rotate(angle);

  ctx.fillStyle = `rgba(225, 54, 96, ${alpha * 0.34})`;
  ctx.beginPath();
  ctx.moveTo(0, -cell * 0.14);
  ctx.lineTo(len, -cell * 0.36);
  ctx.lineTo(len + cell * 0.26, 0);
  ctx.lineTo(len, cell * 0.36);
  ctx.lineTo(0, cell * 0.14);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = `rgba(248, 250, 252, ${alpha * 0.78})`;
  ctx.lineWidth = Math.max(1.4, cell * 0.08);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cell * 0.15, 0);
  ctx.lineTo(len - cell * 0.1, 0);
  ctx.stroke();

  const chevrons = Math.max(1, Math.min(3, world.lungeSteps));
  ctx.strokeStyle = `rgba(244, 92, 127, ${alpha * 0.85})`;
  ctx.lineWidth = 1.6;
  for (let i = 0; i < chevrons; i += 1) {
    const cx = len * ((i + 0.55) / (chevrons + 0.3));
    ctx.beginPath();
    ctx.moveTo(cx - cell * 0.22, -cell * 0.26);
    ctx.lineTo(cx + cell * 0.08, 0);
    ctx.lineTo(cx - cell * 0.22, cell * 0.26);
    ctx.stroke();
  }

  ctx.restore();
}

function drawSerpent(
  ctx: CanvasRenderingContext2D,
  world: SerpentWorldState,
  ox: number,
  oy: number,
  cell: number,
  skin: SerpentSkin = PLAYER_SKIN
): void {
  const segs = world.segments;
  if (segs.length === 0) return;

  const t = world.gameOver ? 1 : world.moveProgress;
  const rawPoints: Vec2[] = [];
  for (let i = 0; i < segs.length; i += 1) {
    const curr = segs[i];
    const prev = world.prevSegments[i] ?? curr;
    const gx = lerp(prev.x, curr.x, t);
    const gy = lerp(prev.y, curr.y, t);
    rawPoints.push({
      x: ox + (gx + 0.5) * cell,
      y: oy + (gy + 0.5) * cell,
    });
  }

  const samples = buildSmoothSpine(rawPoints, cell, world, skin.bodyWidth);
  const lunging = world.lungeFlashTimer > 0 && !world.gameOver;

  ctx.save();
  ctx.lineJoin = 'miter';
  ctx.lineCap = 'round';

  buildBodyContourPath(ctx, samples, 0, cell * 0.12);
  ctx.fillStyle = 'rgba(5, 8, 14, 0.44)';
  ctx.fill();

  if (lunging) {
    const pulse = Math.max(0, Math.min(1, world.lungeFlashTimer / 0.28));
    buildBodyContourPath(ctx, samples);
    ctx.strokeStyle = `rgba(244, 92, 127, ${pulse * 0.62})`;
    ctx.lineWidth = 5.5;
    ctx.stroke();
  }

  ctx.save();
  buildBodyContourPath(ctx, samples);
  ctx.clip();

  ctx.fillStyle = skinColor(skin, '#5A0B21');
  ctx.fill();

  const scaleSpacing = Math.max(3.2, cell * 0.36 * skin.spacing);
  let nextScaleDist = cell * 0.18;
  let scaleIndex = 0;

  for (let i = 1; i < samples.length - 1; i += 1) {
    const s = samples[i];
    if (s.dist < nextScaleDist || s.ratio > 0.96) continue;
    const stepSpan = scaleSpacing * lerp(1, 0.52, s.ratio);
    nextScaleDist = s.dist + stepSpan;

    const segAngle = Math.atan2(s.ty, s.tx);
    const r = s.radius;
    const halfLen = Math.max(r * 0.68, stepSpan * 0.56);

    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(segAngle);

    ctx.fillStyle = skinColor(skin, '#871333');
    ctx.strokeStyle = skinColor(skin, '#320511');
    ctx.lineWidth = Math.max(0.85, cell * 0.048);

    ctx.beginPath();
    ctx.moveTo(halfLen * 0.15, -r * 0.98);
    ctx.lineTo(halfLen * 0.72, -r * 0.42);
    ctx.lineTo(halfLen * 0.15, -r * 0.14);
    ctx.lineTo(-halfLen * 0.48, -r * 0.52);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(halfLen * 0.15, r * 0.98);
    ctx.lineTo(halfLen * 0.72, r * 0.42);
    ctx.lineTo(halfLen * 0.15, r * 0.14);
    ctx.lineTo(-halfLen * 0.48, r * 0.52);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    const digestGlow =
      world.digestPulse >= 0
        ? Math.max(0, 1 - Math.abs(s.ratio - world.digestPulse) * 4.5)
        : 0;

    ctx.fillStyle =
      digestGlow > 0.2
        ? skinColor(skin, '#E13660')
        : lunging
          ? skinColor(skin, '#D62854')
          : scaleIndex % 2 === 0
            ? skinColor(skin, '#B51B44')
            : skinColor(skin, '#A1163C');
    ctx.strokeStyle = skinColor(skin, '#320511');
    ctx.lineWidth = Math.max(0.95, cell * 0.055);
    ctx.beginPath();
    ctx.moveTo(halfLen * 0.96, 0);
    ctx.lineTo(0, -r * 0.72);
    ctx.lineTo(-halfLen * 0.96, 0);
    ctx.lineTo(0, r * 0.72);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (r > cell * 0.11) {
      ctx.fillStyle =
        digestGlow > 0.2 ? skinColor(skin, '#F8FAFC') : lunging ? skinColor(skin, '#F45C7F') : skinColor(skin, '#E13660');
      ctx.beginPath();
      ctx.moveTo(halfLen * 0.48, 0);
      ctx.lineTo(0, -r * 0.34);
      ctx.lineTo(-halfLen * 0.48, 0);
      ctx.lineTo(0, r * 0.34);
      ctx.closePath();
      ctx.fill();
    }

    if (skin.pattern !== 'diamond' && r > cell * 0.14) {
      ctx.strokeStyle = skinColor(skin, '#320511');
      ctx.lineWidth = Math.max(0.7, cell * 0.045);
      ctx.beginPath();
      if (skin.pattern === 'band' && scaleIndex % 3 === 0) {
        ctx.moveTo(-halfLen * 0.35, -r * 0.91); ctx.lineTo(-halfLen * 0.35, r * 0.91);
      } else if (skin.pattern === 'split') {
        ctx.moveTo(-halfLen * 0.75, 0); ctx.lineTo(halfLen * 0.75, 0);
      } else if (skin.pattern === 'chevron') {
        ctx.moveTo(-halfLen * 0.45, -r * 0.66); ctx.lineTo(halfLen * 0.55, 0); ctx.lineTo(-halfLen * 0.45, r * 0.66);
      }
      ctx.stroke();
    }

    if (r > cell * 0.22) {
      ctx.fillStyle = skinColor(skin, '#F25A7E');
      ctx.beginPath();
      ctx.moveTo(halfLen * 0.18, 0);
      ctx.lineTo(0, -r * 0.12);
      ctx.lineTo(-halfLen * 0.18, 0);
      ctx.lineTo(0, r * 0.12);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
    scaleIndex += 1;
  }

  ctx.restore();

  buildBodyContourPath(ctx, samples);
  ctx.strokeStyle = skinColor(skin, '#2B040E');
  ctx.lineWidth = 1.7;
  ctx.stroke();

  const head = rawPoints[0];
  const neck =
    samples[Math.min(3, samples.length - 1)] ?? {
      x: head.x - world.dir.x * cell,
      y: head.y - world.dir.y * cell,
    };
  const angle = Math.atan2(head.y - neck.y, head.x - neck.x);

  ctx.save();
  ctx.translate(head.x, head.y);
  ctx.rotate(angle);

  if (!world.gameOver && (lunging || Math.sin(world.tonguePhase) > 0.24)) {
    const flick = lunging ? 1 : (Math.sin(world.tonguePhase) - 0.24) / 0.76;
    const tongueLen = cell * (0.3 + flick * 0.38);
    ctx.strokeStyle = skinColor(skin, '#F43F5E');
    ctx.lineWidth = Math.max(1.4, cell * 0.08);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cell * 0.56, 0);
    ctx.lineTo(cell * 0.56 + tongueLen, 0);
    ctx.lineTo(cell * 0.56 + tongueLen + cell * 0.14, -cell * 0.12);
    ctx.moveTo(cell * 0.56 + tongueLen, 0);
    ctx.lineTo(cell * 0.56 + tongueLen + cell * 0.14, cell * 0.12);
    ctx.stroke();
  }

  const gulpScale = world.digestPulse >= 0 && world.digestPulse < 0.18 ? 1.12 : 1;
  const headScale = 0.78 * gulpScale;
  ctx.scale(headScale * skin.headLength, headScale * skin.headWidth);

  ctx.fillStyle = skinColor(skin, '#5A0B21');
  ctx.strokeStyle = skinColor(skin, '#2B040E');
  ctx.lineWidth = Math.max(1.35, cell * 0.1);
  ctx.beginPath();
  ctx.moveTo(cell * 0.66, 0);
  ctx.lineTo(cell * 0.44, -cell * 0.22);
  ctx.lineTo(cell * 0.08, -cell * 0.43);
  ctx.lineTo(-cell * 0.24, -cell * 0.54);
  ctx.lineTo(-cell * 0.44, -cell * 0.24);
  ctx.lineTo(-cell * 0.36, 0);
  ctx.lineTo(-cell * 0.44, cell * 0.24);
  ctx.lineTo(-cell * 0.24, cell * 0.54);
  ctx.lineTo(cell * 0.08, cell * 0.43);
  ctx.lineTo(cell * 0.44, cell * 0.22);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = skinColor(skin, '#99163B');
  ctx.strokeStyle = skinColor(skin, '#320511');
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(-cell * 0.02, -cell * 0.38);
  ctx.lineTo(-cell * 0.23, -cell * 0.47);
  ctx.lineTo(-cell * 0.38, -cell * 0.21);
  ctx.lineTo(-cell * 0.14, -cell * 0.11);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-cell * 0.02, cell * 0.38);
  ctx.lineTo(-cell * 0.23, cell * 0.47);
  ctx.lineTo(-cell * 0.38, cell * 0.21);
  ctx.lineTo(-cell * 0.14, cell * 0.11);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = skinColor(skin, '#C8204B');
  ctx.strokeStyle = skinColor(skin, '#320511');
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(cell * 0.48, 0);
  ctx.lineTo(cell * 0.14, -cell * 0.16);
  ctx.lineTo(-cell * 0.26, -cell * 0.24);
  ctx.lineTo(-cell * 0.34, 0);
  ctx.lineTo(-cell * 0.26, cell * 0.24);
  ctx.lineTo(cell * 0.14, cell * 0.16);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = skinColor(skin, '#E93E6A');
  ctx.beginPath();
  ctx.moveTo(cell * 0.26, 0);
  ctx.lineTo(-cell * 0.05, -cell * 0.14);
  ctx.lineTo(-cell * 0.25, 0);
  ctx.lineTo(-cell * 0.05, cell * 0.14);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = skinColor(skin, '#F8A0B6');
  ctx.beginPath();
  ctx.moveTo(cell * 0.08, 0);
  ctx.lineTo(-cell * 0.05, -cell * 0.06);
  ctx.lineTo(-cell * 0.15, 0);
  ctx.lineTo(-cell * 0.05, cell * 0.06);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = skinColor(skin, '#2B040E');
  ctx.beginPath();
  ctx.ellipse(cell * 0.5, -cell * 0.075, cell * 0.04, cell * 0.022, -0.3, 0, Math.PI * 2);
  ctx.ellipse(cell * 0.5, cell * 0.075, cell * 0.04, cell * 0.022, 0.3, 0, Math.PI * 2);
  ctx.fill();

  const preyPxX = ox + (world.prey.x + 0.5) * cell;
  const preyPxY = oy + (world.prey.y + 0.5) * cell;
  const worldToPrey = Math.atan2(preyPxY - head.y, preyPxX - head.x) - angle;
  const pupilDx = Math.cos(worldToPrey) * cell * 0.032;
  const pupilDy = Math.sin(worldToPrey) * cell * 0.024;

  const eyeSides = [-1, 1];
  for (const side of eyeSides) {
    const ey = side * cell * 0.23;
    const ex = cell * 0.2;

    if (world.gameOver) {
      ctx.strokeStyle = skinColor(skin, '#E2E8F0');
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(ex - cell * 0.06, ey - cell * 0.06);
      ctx.lineTo(ex + cell * 0.06, ey + cell * 0.06);
      ctx.moveTo(ex + cell * 0.06, ey - cell * 0.06);
      ctx.lineTo(ex - cell * 0.06, ey + cell * 0.06);
      ctx.stroke();
    } else {
      ctx.save();
      ctx.translate(ex, ey);
      ctx.rotate(side * 0.34);

      ctx.fillStyle = skinColor(skin, '#F8FAFC');
      ctx.strokeStyle = skinColor(skin, '#24030C');
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(cell * 0.19, 0);
      ctx.quadraticCurveTo(0, -side * cell * 0.145, -cell * 0.16, side * cell * 0.02);
      ctx.quadraticCurveTo(0, side * cell * 0.14, cell * 0.19, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = skinColor(skin, '#140208');
      ctx.beginPath();
      ctx.ellipse(
        pupilDx * 0.7,
        pupilDy * 0.6,
        Math.max(1.2, cell * 0.036),
        Math.max(2.6, cell * 0.088),
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();

      ctx.fillStyle = skinColor(skin, '#FFFFFF');
      ctx.beginPath();
      ctx.arc(cell * 0.055, -side * cell * 0.022, Math.max(0.9, cell * 0.028), 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
  }

  ctx.restore();
  ctx.restore();
}

export function renderSerpentMainCanvas(
  ctx: CanvasRenderingContext2D,
  world: SerpentWorldState,
  width: number,
  height: number
): void {
  const profile = computeDifficultyProfile(world.elapsedTime, world.eatenCount);
  const bgTop = blendHex('#132A1B', '#0F2216', profile.intensity);
  const bgBottom = blendHex('#0C1D13', '#09160E', profile.intensity);

  const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
  bgGrad.addColorStop(0, bgTop);
  bgGrad.addColorStop(1, bgBottom);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  const uiScale = Math.max(0.84, Math.min(1.16, width / 350));
  const hudHeight = Math.round(34 * uiScale);
  const padX = Math.max(6, Math.round(9 * uiScale));
  const padBottom = Math.max(6, Math.round(9 * uiScale));
  const availW = Math.max(80, width - padX * 2);
  const availH = Math.max(80, height - hudHeight - padBottom);
  const cell = Math.min(availW / world.gridCols, availH / world.gridRows);
  const boardW = Math.round(cell * world.gridCols);
  const boardH = Math.round(cell * world.gridRows);
  const ox = Math.floor((width - boardW) / 2);
  const oy = Math.floor(hudHeight + (availH - boardH) / 2);

  const shakeMag = world.shakeTrauma * world.shakeTrauma * 7;
  const shakeX = shakeMag > 0.1 ? Math.sin(world.elapsedTime * 95) * shakeMag : 0;
  const shakeY = shakeMag > 0.1 ? Math.cos(world.elapsedTime * 110) * shakeMag : 0;

  ctx.save();
  const scoreFontPx = Math.round(14 * uiScale);
  const metaFontPx = Math.round(11.5 * uiScale);
  const hudMidY = oy - Math.round(15 * uiScale);

  ctx.font = `700 ${scoreFontPx}px "IBM Plex Mono", monospace`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#F0FDF4';
  ctx.fillText(String(world.score).padStart(4, '0'), ox + 2, hudMidY);

  if (world.streak > 1 && !world.gameOver) {
    ctx.font = `700 ${Math.round(10.5 * uiScale)}px "IBM Plex Mono", monospace`;
    ctx.fillStyle = '#86EFAC';
    ctx.fillText(`×${world.streak}`, ox + Math.round(44 * uiScale), hudMidY);
  }

  const lungeCharges = Math.max(0, world.segments.length - MIN_SERPENT_LENGTH);
  const lungeActive = world.lungeFlashTimer > 0 && !world.gameOver;
  const lungeDenied = world.boostDeniedFlash > 0;
  const centerX = width / 2;

  const boltColor = lungeActive
    ? '#F8FAFC'
    : lungeDenied
      ? '#FB7185'
      : lungeCharges > 0
        ? '#E13660'
        : '#6B8F77';

  drawLightningGlyph(ctx, centerX - Math.round(10 * uiScale), hudMidY, Math.round(12.5 * uiScale), boltColor);

  ctx.font = `700 ${metaFontPx}px "IBM Plex Mono", monospace`;
  ctx.textAlign = 'left';
  ctx.fillStyle = lungeActive
    ? '#F8FAFC'
    : lungeDenied
      ? '#FDA4AF'
      : lungeCharges > 0
        ? '#FDE2E8'
        : '#6B8F77';
  ctx.fillText(String(lungeCharges), centerX - 2, hudMidY + 0.5);

  ctx.font = `600 ${metaFontPx}px "IBM Plex Mono", monospace`;
  ctx.textAlign = 'right';
  ctx.fillStyle = '#86B896';
  ctx.fillText(
    `★ ${String(Math.max(world.highScore, world.score)).padStart(4, '0')}`,
    ox + boardW - 2,
    hudMidY
  );
  ctx.restore();

  ctx.save();
  ctx.translate(shakeX, shakeY);

  ctx.fillStyle = '#09160E';
  ctx.beginPath();
  ctx.roundRect(ox - 4, oy - 4, boardW + 8, boardH + 8, 13);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(ox, oy, boardW, boardH, 10);
  ctx.clip();

  drawArenaTerrain(ctx, world, ox, oy, cell, profile.intensity);

  for (let i = 0; i < world.rocks.length; i += 1) {
    drawRock(ctx, world.rocks[i], ox, oy, cell, world.elapsedTime);
  }

  drawLungeStreak(ctx, world, ox, oy, cell);
  drawPrey(ctx, world.prey, ox, oy, cell, world.elapsedTime, profile.aiTier);
  const wild = world.wildlife.active;
  if (wild) {
    const target = wild.mode === 'hunt' ? world.segments[0] : world.prey;
    drawSerpent(ctx, { ...world, segments: wild.segments, prevSegments: wild.prevSegments,
      dir: wild.dir, moveProgress: wild.moveProgress, gameOver: false,
      lungeFlashTimer: 0, digestPulse: wild.digestPulse, tonguePhase: wild.age * 6.2,
      prey: { ...world.prey, x: target.x, y: target.y } }, ox, oy, cell, WILD_SKINS[wild.species]);
  }
  drawSerpent(ctx, world, ox, oy, cell);
  drawForegroundCanopies(ctx, world, ox, oy, cell);

  for (let i = 0; i < world.particles.length; i += 1) {
    const p = world.particles[i];
    if (!p.active) continue;
    const alpha = Math.max(0, p.life / p.maxLife);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(ox + p.x * cell, oy + p.y * cell, p.size * (0.55 + alpha * 0.45), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  for (let i = 0; i < world.floatingScores.length; i += 1) {
    const fs = world.floatingScores[i];
    if (!fs.active) continue;
    const alpha = Math.max(0, Math.min(1, (fs.life / fs.maxLife) * 1.4));
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `800 ${Math.round(11.5 * uiScale)}px "IBM Plex Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = 'rgba(9, 22, 14, 0.9)';
    ctx.lineWidth = 3;
    ctx.strokeText(fs.text, ox + fs.x * cell, oy + fs.y * cell);
    ctx.fillStyle = fs.color;
    ctx.fillText(fs.text, ox + fs.x * cell, oy + fs.y * cell);
    ctx.restore();
  }

  ctx.restore();

  ctx.strokeStyle =
    lungeActive
      ? 'rgba(225, 54, 96, 0.85)'
      : 'rgba(134, 239, 172, 0.26)';
  ctx.lineWidth = lungeActive ? 2.2 : 1.5;
  ctx.beginPath();
  ctx.roundRect(ox, oy, boardW, boardH, 10);
  ctx.stroke();

  if (world.gameOver) {
    ctx.fillStyle = 'rgba(8, 20, 13, 0.72)';
    ctx.beginPath();
    ctx.roundRect(ox, oy, boardW, boardH, 10);
    ctx.fill();

    const cardW = Math.min(196 * uiScale, boardW * 0.72);
    const cardH = Math.min(128 * uiScale, boardH * 0.52);
    const cx = ox + boardW / 2;
    const cy = oy + boardH / 2;

    ctx.fillStyle = 'rgba(15, 34, 22, 0.96)';
    ctx.strokeStyle = 'rgba(134, 239, 172, 0.34)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(cx - cardW / 2, cy - cardH / 2, cardW, cardH, 20);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#F0FDF4';
    ctx.font = '700 28px "IBM Plex Mono", monospace';
    ctx.fillText(String(world.score), cx, cy - 26);

    ctx.fillStyle = '#86EFAC';
    ctx.font = '600 11px "IBM Plex Mono", monospace';
    ctx.fillText(`★ ${Math.max(world.highScore, world.score)}`, cx, cy + 2);

    ctx.fillStyle = '#C8204B';
    ctx.beginPath();
    ctx.arc(cx, cy + 36, 17, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.moveTo(cx - 4.5, cy + 29);
    ctx.lineTo(cx + 7.5, cy + 36);
    ctx.lineTo(cx - 4.5, cy + 43);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}
