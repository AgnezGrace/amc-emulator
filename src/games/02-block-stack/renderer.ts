import {
  BLOCK_COLS,
  BLOCK_ROWS,
  LOCK_DELAY_SEC,
  TETROMINO_PALETTE,
  computeGhostY,
  getShapeForPiece,
} from './engine';
import type { BlockStackWorld, TetrominoId } from './types';

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawJewelCell(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  pieceId: TetrominoId,
  options?: { lockRatio?: number; alpha?: number }
): void {
  const pal = TETROMINO_PALETTE[pieceId] ?? TETROMINO_PALETTE[1];
  const pad = Math.max(1, size * 0.055);
  const bx = x + pad;
  const by = y + pad;
  const bw = size - pad * 2;
  const bh = size - pad * 2;
  const r = Math.max(2, bw * 0.19);
  const bevel = Math.max(2, bw * 0.16);

  ctx.save();
  if (options?.alpha !== undefined && options.alpha < 1) {
    ctx.globalAlpha = options.alpha;
  }

  roundedRectPath(ctx, bx, by, bw, bh, r);
  ctx.fillStyle = pal.main;
  ctx.fill();

  ctx.save();
  ctx.clip();

  ctx.fillStyle = pal.light;
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.lineTo(bx + bw, by);
  ctx.lineTo(bx + bw - bevel, by + bevel);
  ctx.lineTo(bx + bevel, by + bevel);
  ctx.lineTo(bx + bevel, by + bh - bevel);
  ctx.lineTo(bx, by + bh);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = pal.dark;
  ctx.beginPath();
  ctx.moveTo(bx + bw, by);
  ctx.lineTo(bx + bw, by + bh);
  ctx.lineTo(bx, by + bh);
  ctx.lineTo(bx + bevel, by + bh - bevel);
  ctx.lineTo(bx + bw - bevel, by + bh - bevel);
  ctx.lineTo(bx + bw - bevel, by + bevel);
  ctx.closePath();
  ctx.fill();

  const innerGrad = ctx.createLinearGradient(bx + bevel, by + bevel, bx + bw - bevel, by + bh - bevel);
  innerGrad.addColorStop(0, pal.light);
  innerGrad.addColorStop(0.28, pal.main);
  innerGrad.addColorStop(1, pal.dark);
  ctx.fillStyle = innerGrad;
  ctx.fillRect(bx + bevel, by + bevel, bw - bevel * 2, bh - bevel * 2);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
  ctx.fillRect(bx + bevel + 1, by + bevel + 1, Math.max(2, (bw - bevel * 2) * 0.45), Math.max(1.5, bevel * 0.55));

  if (options?.lockRatio && options.lockRatio > 0) {
    ctx.fillStyle = `rgba(255, 255, 255, ${0.14 + options.lockRatio * 0.28})`;
    ctx.fillRect(bx, by, bw, bh);
  }

  ctx.restore();

  roundedRectPath(ctx, bx + 0.5, by + 0.5, bw - 1, bh - 1, r);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 0.85;
  ctx.stroke();

  ctx.restore();
}

function drawGhostCell(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  pieceId: TetrominoId
): void {
  const pal = TETROMINO_PALETTE[pieceId] ?? TETROMINO_PALETTE[1];
  const pad = Math.max(1.5, size * 0.08);
  const bx = x + pad;
  const by = y + pad;
  const bw = size - pad * 2;
  const bh = size - pad * 2;
  const r = Math.max(2, bw * 0.18);

  ctx.save();
  roundedRectPath(ctx, bx, by, bw, bh, r);
  ctx.globalAlpha = 0.14;
  ctx.fillStyle = pal.main;
  ctx.fill();

  ctx.globalAlpha = 0.58;
  ctx.strokeStyle = pal.light;
  ctx.lineWidth = 1.3;
  ctx.stroke();
  ctx.restore();
}

function drawMiniPiece(
  ctx: CanvasRenderingContext2D,
  pieceId: TetrominoId,
  cx: number,
  cy: number,
  miniCell: number,
  alpha: number
): void {
  const matrix = getShapeForPiece(pieceId);
  const rows = matrix.length;
  const cols = matrix[0].length;
  const totalW = cols * miniCell;
  const totalH = rows * miniCell;
  const startX = cx - totalW * 0.5;
  const startY = cy - totalH * 0.5;

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      if (!matrix[r][c]) continue;
      drawJewelCell(ctx, startX + c * miniCell, startY + r * miniCell, miniCell, pieceId, { alpha });
    }
  }
}

export function renderBlockStackMainCanvas(
  ctx: CanvasRenderingContext2D,
  world: BlockStackWorld,
  width: number,
  height: number
): void {
  const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
  bgGrad.addColorStop(0, '#070D19');
  bgGrad.addColorStop(0.55, '#0B1325');
  bgGrad.addColorStop(1, '#0F1A31');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  const radialGlow = ctx.createRadialGradient(
    width * 0.38,
    height * 0.2,
    12,
    width * 0.38,
    height * 0.2,
    Math.max(width, height) * 0.7
  );
  radialGlow.addColorStop(0, 'rgba(37, 99, 235, 0.14)');
  radialGlow.addColorStop(0.6, 'rgba(6, 182, 212, 0.04)');
  radialGlow.addColorStop(1, 'rgba(7, 13, 25, 0)');
  ctx.fillStyle = radialGlow;
  ctx.fillRect(0, 0, width, height);

  const topBarH = 38;
  const marginX = 10;
  const gap = 8;
  const sidePanelW = Math.max(66, Math.min(88, Math.floor(width * 0.24)));

  const availW = width - marginX * 2 - sidePanelW - gap;
  const availH = height - topBarH - 14;
  const cell = Math.max(10, Math.floor(Math.min(availW / BLOCK_COLS, availH / BLOCK_ROWS)));
  const boardW = cell * BLOCK_COLS;
  const boardH = cell * BLOCK_ROWS;
  const totalGroupW = boardW + gap + sidePanelW;
  const groupLeft = Math.floor((width - totalGroupW) * 0.5);
  const ox = groupLeft;
  const oy = topBarH + Math.floor((height - topBarH - boardH) * 0.5);

  const hudY = Math.max(18, oy - 19);
  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.font = '600 9px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = '#64748B';
  ctx.textAlign = 'left';
  ctx.fillText('SCORE', ox, hudY - 6);

  ctx.font = '700 13px "IBM Plex Mono", monospace';
  ctx.fillStyle = '#F8FAFC';
  ctx.fillText(String(world.score).padStart(6, '0'), ox, hudY + 6);

  const rightEdge = groupLeft + totalGroupW;
  ctx.textAlign = 'right';
  ctx.font = '600 9px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = '#38BDF8';
  ctx.fillText('★ BEST', rightEdge, hudY - 6);

  ctx.font = '700 12px "IBM Plex Mono", monospace';
  ctx.fillStyle = '#CBD5E1';
  ctx.fillText(String(Math.max(world.highScore, world.score)).padStart(6, '0'), rightEdge, hudY + 6);
  ctx.restore();

  const shakeMag = world.shakeTrauma * world.shakeTrauma * 5.5;
  const shakeX = shakeMag > 0.1 ? Math.sin(world.elapsed * 78) * shakeMag : 0;
  const shakeY = shakeMag > 0.1 ? Math.cos(world.elapsed * 93) * shakeMag : 0;
  const kickY = world.boardKickY;

  ctx.save();
  ctx.translate(shakeX, shakeY + kickY);

  roundedRectPath(ctx, ox - 2, oy - 2, boardW + 4, boardH + 4, 8);
  const wellGrad = ctx.createLinearGradient(ox, oy, ox, oy + boardH);
  wellGrad.addColorStop(0, '#091020');
  wellGrad.addColorStop(1, '#101B33');
  ctx.fillStyle = wellGrad;
  ctx.fill();

  let topDanger = false;
  for (let r = 0; r < 4 && !topDanger; r += 1) {
    for (let c = 0; c < BLOCK_COLS; c += 1) {
      if (world.board[r][c] !== 0) {
        topDanger = true;
        break;
      }
    }
  }

  ctx.save();
  roundedRectPath(ctx, ox, oy, boardW, boardH, 6);
  ctx.clip();

  if (topDanger && !world.gameOver) {
    const pulse = 0.12 + Math.sin(world.elapsed * 7.5) * 0.08;
    const dangerGrad = ctx.createLinearGradient(ox, oy, ox, oy + cell * 3.5);
    dangerGrad.addColorStop(0, `rgba(244, 63, 94, ${pulse})`);
    dangerGrad.addColorStop(1, 'rgba(244, 63, 94, 0)');
    ctx.fillStyle = dangerGrad;
    ctx.fillRect(ox, oy, boardW, cell * 3.5);
  }

  if (!world.gameOver) {
    let minCol = BLOCK_COLS;
    let maxCol = -1;
    for (let r = 0; r < world.pieceMatrix.length; r += 1) {
      for (let c = 0; c < world.pieceMatrix[r].length; c += 1) {
        if (!world.pieceMatrix[r][c]) continue;
        minCol = Math.min(minCol, world.pieceX + c);
        maxCol = Math.max(maxCol, world.pieceX + c);
      }
    }
    if (minCol <= maxCol) {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.045)';
      ctx.fillRect(ox + minCol * cell, oy, (maxCol - minCol + 1) * cell, boardH);
    }
  }

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.085)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let c = 1; c < BLOCK_COLS; c += 1) {
    const gx = ox + c * cell + 0.5;
    ctx.moveTo(gx, oy);
    ctx.lineTo(gx, oy + boardH);
  }
  for (let r = 1; r < BLOCK_ROWS; r += 1) {
    const gy = oy + r * cell + 0.5;
    ctx.moveTo(ox, gy);
    ctx.lineTo(ox + boardW, gy);
  }
  ctx.stroke();

  for (let i = 0; i < world.dropTrails.length; i += 1) {
    const tr = world.dropTrails[i];
    if (!tr.active) continue;
    const alpha = Math.max(0, tr.life / tr.maxLife);
    const tx = ox + tr.x * cell;
    const ty = oy + tr.topY * cell;
    const th = Math.max(cell, (tr.bottomY - tr.topY) * cell);
    const tw = tr.width * cell;
    const beamGrad = ctx.createLinearGradient(tx, ty, tx, ty + th);
    beamGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
    beamGrad.addColorStop(0.65, tr.color);
    beamGrad.addColorStop(1, '#E0F2FE');
    ctx.save();
    ctx.globalAlpha = alpha * 0.34;
    ctx.fillStyle = beamGrad;
    ctx.fillRect(tx + 2, ty, tw - 4, th);
    ctx.restore();
  }

  for (let r = 0; r < BLOCK_ROWS; r += 1) {
    for (let c = 0; c < BLOCK_COLS; c += 1) {
      const cellVal = world.board[r][c];
      if (cellVal !== 0) {
        const clampedId = Math.max(1, Math.min(7, cellVal)) as TetrominoId;
        drawJewelCell(ctx, ox + c * cell, oy + r * cell, cell, clampedId);
      }
    }
  }

  if (!world.gameOver) {
    const ghostY = computeGhostY(world);
    if (ghostY > world.pieceY) {
      for (let r = 0; r < world.pieceMatrix.length; r += 1) {
        for (let c = 0; c < world.pieceMatrix[r].length; c += 1) {
          if (!world.pieceMatrix[r][c]) continue;
          const gy = ghostY + r;
          if (gy >= 0 && gy < BLOCK_ROWS) {
            drawGhostCell(ctx, ox + (world.pieceX + c) * cell, oy + gy * cell, cell, world.pieceId);
          }
        }
      }
    }

    const lockRatio = world.lockTimer > 0 ? Math.min(1, world.lockTimer / LOCK_DELAY_SEC) : 0;
    for (let r = 0; r < world.pieceMatrix.length; r += 1) {
      for (let c = 0; c < world.pieceMatrix[r].length; c += 1) {
        if (!world.pieceMatrix[r][c]) continue;
        const py = world.pieceY + r;
        if (py >= 0 && py < BLOCK_ROWS) {
          drawJewelCell(ctx, ox + (world.pieceX + c) * cell, oy + py * cell, cell, world.pieceId, {
            lockRatio,
          });
        }
      }
    }
  }

  for (let i = 0; i < world.clearFlashes.length; i += 1) {
    const fl = world.clearFlashes[i];
    const t = Math.max(0, fl.timer / fl.maxTimer);
    const fy = oy + fl.row * cell;
    const sweepGrad = ctx.createLinearGradient(ox, fy, ox + boardW, fy);
    sweepGrad.addColorStop(0, `rgba(56, 189, 248, ${t * 0.25})`);
    sweepGrad.addColorStop(0.5, `rgba(224, 242, 254, ${t * 0.92})`);
    sweepGrad.addColorStop(1, `rgba(56, 189, 248, ${t * 0.25})`);
    ctx.fillStyle = sweepGrad;
    ctx.fillRect(ox, fy, boardW, cell);
  }

  for (let i = 0; i < world.particles.length; i += 1) {
    const p = world.particles[i];
    if (!p.active) continue;
    const alpha = Math.max(0, p.life / p.maxLife);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    const px = ox + p.x * cell;
    const py = oy + p.y * cell;
    ctx.fillRect(px - p.size * 0.5, py - p.size * 0.5, p.size, p.size);
    ctx.restore();
  }

  for (let i = 0; i < world.callouts.length; i += 1) {
    const co = world.callouts[i];
    if (!co.active) continue;
    const alpha = Math.min(1, (co.life / co.maxLife) * 1.4);
    const cx = ox + co.x * cell;
    const cy = oy + co.y * cell;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 13px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = 'rgba(7, 13, 25, 0.85)';
    ctx.strokeText(co.text, cx, cy);
    ctx.fillStyle = co.color;
    ctx.fillText(co.text, cx, cy);

    if (co.subText) {
      ctx.font = '700 10px "IBM Plex Mono", monospace';
      ctx.strokeText(co.subText, cx, cy + 14);
      ctx.fillStyle = '#F8FAFC';
      ctx.fillText(co.subText, cx, cy + 14);
    }
    ctx.restore();
  }

  ctx.restore();

  roundedRectPath(ctx, ox - 2, oy - 2, boardW + 4, boardH + 4, 8);
  ctx.strokeStyle = topDanger && !world.gameOver ? 'rgba(244, 63, 94, 0.55)' : 'rgba(56, 189, 248, 0.28)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.restore();

  const railX = ox + boardW + gap;
  const railY = oy;
  const nextCardH = Math.min(boardH * 0.54, 176);

  roundedRectPath(ctx, railX, railY, sidePanelW, nextCardH, 8);
  ctx.fillStyle = 'rgba(14, 23, 43, 0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 9px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = '#64748B';
  ctx.fillText('NEXT', railX + sidePanelW * 0.5, railY + 13);

  const slotsTop = railY + 24;
  const slotsHeight = nextCardH - 30;
  const slotStep = slotsHeight / 3;
  const primaryMiniCell = Math.max(8, Math.min(13, Math.floor((sidePanelW - 14) / 4.2)));
  const secondaryMiniCell = Math.max(7, Math.floor(primaryMiniCell * 0.82));

  for (let i = 0; i < 3; i += 1) {
    const pieceId = world.nextQueue[i];
    if (!pieceId) continue;
    const cy = slotsTop + slotStep * (i + 0.5);
    if (i === 0) {
      roundedRectPath(ctx, railX + 5, slotsTop + 1, sidePanelW - 10, slotStep - 3, 6);
      ctx.fillStyle = 'rgba(37, 99, 235, 0.14)';
      ctx.fill();
    }
    drawMiniPiece(
      ctx,
      pieceId,
      railX + sidePanelW * 0.5,
      cy,
      i === 0 ? primaryMiniCell : secondaryMiniCell,
      i === 0 ? 1 : i === 1 ? 0.82 : 0.64
    );
  }
  ctx.restore();

  const statCardH = 44;
  const lvlY = railY + nextCardH + 8;
  roundedRectPath(ctx, railX, lvlY, sidePanelW, statCardH, 8);
  ctx.fillStyle = 'rgba(14, 23, 43, 0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 8.5px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = '#64748B';
  ctx.fillText('LEVEL', railX + sidePanelW * 0.5, lvlY + 13);
  ctx.font = '700 16px "IBM Plex Mono", monospace';
  ctx.fillStyle = '#38BDF8';
  ctx.fillText(String(world.level), railX + sidePanelW * 0.5, lvlY + 30);
  ctx.restore();

  const linesY = lvlY + statCardH + 8;
  roundedRectPath(ctx, railX, linesY, sidePanelW, statCardH, 8);
  ctx.fillStyle = 'rgba(14, 23, 43, 0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 8.5px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = '#64748B';
  ctx.fillText('LINES', railX + sidePanelW * 0.5, linesY + 13);
  ctx.font = '700 15px "IBM Plex Mono", monospace';
  ctx.fillStyle = '#F1F5F9';
  ctx.fillText(String(world.lines), railX + sidePanelW * 0.5, linesY + 30);
  ctx.restore();

  const badgeY = linesY + statCardH + 8;
  if (badgeY + 26 <= oy + boardH && (world.combo > 1 || world.backToBack)) {
    roundedRectPath(ctx, railX, badgeY, sidePanelW, 26, 7);
    ctx.fillStyle = world.backToBack ? 'rgba(6, 182, 212, 0.22)' : 'rgba(139, 92, 246, 0.22)';
    ctx.fill();
    ctx.strokeStyle = world.backToBack ? 'rgba(103, 232, 249, 0.55)' : 'rgba(196, 181, 253, 0.55)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 9.5px "IBM Plex Mono", monospace';
    ctx.fillStyle = world.backToBack ? '#67E8F9' : '#DDD6FE';
    ctx.fillText(
      world.combo > 1 ? `COMBO ×${world.combo}` : 'B2B READY',
      railX + sidePanelW * 0.5,
      badgeY + 13.5
    );
    ctx.restore();
  }

  if (world.gameOver) {
    ctx.save();
    roundedRectPath(ctx, ox, oy, boardW, boardH, 6);
    ctx.fillStyle = 'rgba(7, 13, 25, 0.84)';
    ctx.fill();

    const cardW = Math.min(boardW - 22, 176);
    const cardH = 132;
    const cx = ox + boardW * 0.5;
    const cy = oy + boardH * 0.5;
    const cardX = cx - cardW * 0.5;
    const cardY = cy - cardH * 0.5;

    roundedRectPath(ctx, cardX, cardY, cardW, cardH, 12);
    ctx.fillStyle = '#0F1A31';
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 10px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillStyle = '#94A3B8';
    ctx.fillText('FINAL SCORE', cx, cardY + 22);

    ctx.font = '700 24px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#F8FAFC';
    ctx.fillText(String(world.score), cx, cardY + 48);

    ctx.font = '600 11px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#38BDF8';
    ctx.fillText(`★ ${Math.max(world.highScore, world.score)}`, cx, cardY + 71);

    ctx.beginPath();
    ctx.arc(cx, cardY + 102, 16, 0, Math.PI * 2);
    ctx.fillStyle = '#2563EB';
    ctx.fill();
    ctx.strokeStyle = '#60A5FA';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.moveTo(cx - 4, cardY + 95);
    ctx.lineTo(cx + 7, cardY + 102);
    ctx.lineTo(cx - 4, cardY + 109);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }
}
