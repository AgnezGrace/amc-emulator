import { BRICK_PALETTE, PADDLE_Y, PLAYFIELD_TOP } from './engine';
import type { BrickCell, PowerUpKind, TwinPaddleWorld } from './types';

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

function drawFacetBrick(
  ctx: CanvasRenderingContext2D,
  brick: BrickCell,
  width: number,
  height: number,
  elapsed: number
): void {
  const x = brick.x * width;
  const y = brick.y * height;
  const w = brick.w * width;
  const h = brick.h * height;
  const pal = BRICK_PALETTE[brick.tone];
  const r = Math.min(4.5, h * 0.28);
  const bevel = Math.max(2, Math.min(3.5, h * 0.2));

  ctx.save();
  roundedRectPath(ctx, x, y, w, h, r);
  ctx.fillStyle = pal.main;
  ctx.fill();

  ctx.save();
  ctx.clip();

  ctx.fillStyle = pal.light;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w - bevel, y + bevel);
  ctx.lineTo(x + bevel, y + bevel);
  ctx.lineTo(x + bevel, y + h - bevel);
  ctx.lineTo(x, y + h);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = pal.dark;
  ctx.beginPath();
  ctx.moveTo(x + w, y);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x + bevel, y + h - bevel);
  ctx.lineTo(x + w - bevel, y + h - bevel);
  ctx.lineTo(x + w - bevel, y + bevel);
  ctx.closePath();
  ctx.fill();

  const innerGrad = ctx.createLinearGradient(x, y + bevel, x, y + h - bevel);
  innerGrad.addColorStop(0, pal.light);
  innerGrad.addColorStop(0.35, pal.main);
  innerGrad.addColorStop(1, pal.dark);
  ctx.fillStyle = innerGrad;
  ctx.fillRect(x + bevel, y + bevel, w - bevel * 2, h - bevel * 2);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
  ctx.fillRect(x + bevel + 1, y + bevel + 0.5, (w - bevel * 2) * 0.42, Math.max(1.5, bevel * 0.5));

  if (brick.maxHp > 1) {
    ctx.fillStyle = 'rgba(226, 232, 240, 0.55)';
    ctx.fillRect(x + 3.5, y + h * 0.5 - 1, 2.5, 2.5);
    ctx.fillRect(x + w - 6, y + h * 0.5 - 1, 2.5, 2.5);

    if (brick.hp === 1) {
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x + w * 0.28, y + 1);
      ctx.lineTo(x + w * 0.44, y + h * 0.52);
      ctx.lineTo(x + w * 0.36, y + h - 1);
      ctx.moveTo(x + w * 0.44, y + h * 0.52);
      ctx.lineTo(x + w * 0.68, y + h * 0.35);
      ctx.stroke();
    }
  }

  if (brick.guaranteedPower) {
    const pulse = 0.65 + Math.sin(elapsed * 6.5) * 0.35;
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const dr = Math.min(w, h) * 0.27;
    ctx.fillStyle = `rgba(248, 250, 252, ${pulse})`;
    ctx.beginPath();
    ctx.moveTo(cx, cy - dr);
    ctx.lineTo(cx + dr, cy);
    ctx.lineTo(cx, cy + dr);
    ctx.lineTo(cx - dr, cy);
    ctx.closePath();
    ctx.fill();
  }

  if (brick.hitFlash > 0) {
    ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.7, brick.hitFlash * 4.5)})`;
    ctx.fillRect(x, y, w, h);
  }

  ctx.restore();

  roundedRectPath(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
  ctx.lineWidth = 0.8;
  ctx.stroke();
  ctx.restore();
}

function getPowerUpVisual(kind: PowerUpKind): { bg: string; border: string; label: string } {
  switch (kind) {
    case 'wide':
      return { bg: '#0284C7', border: '#7DD3FC', label: 'W' };
    case 'multiball':
      return { bg: '#0891B2', border: '#67E8F9', label: '×3' };
    case 'pierce':
      return { bg: '#7C3AED', border: '#DDD6FE', label: '⚡' };
    case 'life':
      return { bg: '#059669', border: '#6EE7B7', label: '+1' };
  }
}

export function renderTwinPaddleMainCanvas(
  ctx: CanvasRenderingContext2D,
  world: TwinPaddleWorld,
  width: number,
  height: number
): void {
  const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
  bgGrad.addColorStop(0, '#070D19');
  bgGrad.addColorStop(0.55, '#0B1325');
  bgGrad.addColorStop(1, '#101B33');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  const glowGrad = ctx.createRadialGradient(
    width * 0.5,
    height * 0.26,
    12,
    width * 0.5,
    height * 0.26,
    Math.max(width, height) * 0.65
  );
  glowGrad.addColorStop(0, 'rgba(37, 99, 235, 0.16)');
  glowGrad.addColorStop(0.55, 'rgba(6, 182, 212, 0.05)');
  glowGrad.addColorStop(1, 'rgba(7, 13, 25, 0)');
  ctx.fillStyle = glowGrad;
  ctx.fillRect(0, 0, width, height);

  const topLineY = Math.round(PLAYFIELD_TOP * height);

  ctx.save();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.065)';
  ctx.lineWidth = 1;
  const gridStep = Math.max(22, Math.floor(width / 12));
  ctx.beginPath();
  for (let gx = gridStep; gx < width; gx += gridStep) {
    ctx.moveTo(gx + 0.5, topLineY);
    ctx.lineTo(gx + 0.5, height);
  }
  for (let gy = topLineY + gridStep; gy < height; gy += gridStep) {
    ctx.moveTo(0, gy + 0.5);
    ctx.lineTo(width, gy + 0.5);
  }
  ctx.stroke();

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(8, topLineY + 0.5);
  ctx.lineTo(width - 8, topLineY + 0.5);
  ctx.stroke();
  ctx.restore();

  const hudMidY = topLineY * 0.5;
  ctx.save();
  ctx.textBaseline = 'middle';

  ctx.textAlign = 'left';
  ctx.font = '600 8.5px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = '#64748B';
  ctx.fillText('SCORE', 12, hudMidY - 6);
  ctx.font = '700 13px "IBM Plex Mono", monospace';
  ctx.fillStyle = '#F8FAFC';
  ctx.fillText(String(world.score).padStart(5, '0'), 12, hudMidY + 6);

  ctx.textAlign = 'center';
  ctx.font = '700 10px "IBM Plex Mono", monospace';
  ctx.fillStyle = '#38BDF8';
  ctx.fillText(`WAVE ${world.level}`, width * 0.5, hudMidY - (world.wideTimer > 0 || world.pierceTimer > 0 ? 4 : 0));

  if (world.wideTimer > 0 || world.pierceTimer > 0) {
    const ratio =
      world.pierceTimer > 0
        ? Math.min(1, world.pierceTimer / 8)
        : Math.min(1, world.wideTimer / 12);
    const barW = 54;
    const barX = width * 0.5 - barW * 0.5;
    const barY = hudMidY + 6;
    roundedRectPath(ctx, barX, barY, barW, 4, 2);
    ctx.fillStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.fill();
    roundedRectPath(ctx, barX, barY, Math.max(4, barW * ratio), 4, 2);
    ctx.fillStyle = world.pierceTimer > 0 ? '#A78BFA' : '#38BDF8';
    ctx.fill();
  }

  ctx.textAlign = 'right';
  ctx.font = '600 8.5px "IBM Plex Mono", monospace';
  ctx.fillStyle = '#94A3B8';
  ctx.fillText(`★ ${Math.max(world.highScore, world.score)}`, width - 12, hudMidY - 6);

  const pipSize = 6.5;
  const pipGap = 4;
  for (let i = 0; i < 5; i += 1) {
    const px = width - 12 - i * (pipSize + pipGap) - pipSize;
    const py = hudMidY + 3;
    const active = i < world.lives;
    roundedRectPath(ctx, px, py, pipSize, pipSize, 2);
    ctx.fillStyle = active ? '#38BDF8' : 'rgba(148, 163, 184, 0.18)';
    ctx.fill();
  }
  ctx.restore();

  const shakeMag = world.shakeTrauma * world.shakeTrauma * 5.5;
  const shakeX = shakeMag > 0.1 ? Math.sin(world.elapsed * 82) * shakeMag : 0;
  const shakeY = shakeMag > 0.1 ? Math.cos(world.elapsed * 95) * shakeMag : 0;

  ctx.save();
  ctx.translate(shakeX, shakeY);

  for (let i = 0; i < world.bricks.length; i += 1) {
    drawFacetBrick(ctx, world.bricks[i], width, height, world.elapsed);
  }

  for (let i = 0; i < world.powerUps.length; i += 1) {
    const drop = world.powerUps[i];
    if (!drop.active) continue;
    const visual = getPowerUpVisual(drop.kind);
    const px = drop.x * width;
    const py = drop.y * height;
    const pw = 30;
    const ph = 15;

    ctx.save();
    const pulse = 0.26 + Math.sin(drop.phase) * 0.12;
    ctx.fillStyle = visual.border;
    ctx.globalAlpha = pulse;
    roundedRectPath(ctx, px - pw * 0.5 - 3, py - ph * 0.5 - 3, pw + 6, ph + 6, 10);
    ctx.fill();

    ctx.globalAlpha = 1;
    roundedRectPath(ctx, px - pw * 0.5, py - ph * 0.5, pw, ph, 7.5);
    ctx.fillStyle = visual.bg;
    ctx.fill();
    ctx.strokeStyle = visual.border;
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.fillStyle = '#F8FAFC';
    ctx.font = '800 9px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(visual.label, px, py + 0.5);
    ctx.restore();
  }

  const paddleW = world.paddleW * width;
  const paddleH = Math.max(11, height * 0.026);
  const paddleX = world.paddleX * width - paddleW * 0.5;
  const paddleY = PADDLE_Y * height + world.paddleRecoil;

  ctx.save();
  const thrusterGrad = ctx.createRadialGradient(
    world.paddleX * width,
    paddleY + paddleH + 3,
    2,
    world.paddleX * width,
    paddleY + paddleH + 3,
    paddleW * 0.65
  );
  thrusterGrad.addColorStop(0, world.wideTimer > 0 ? 'rgba(56, 189, 248, 0.42)' : 'rgba(37, 99, 235, 0.34)');
  thrusterGrad.addColorStop(1, 'rgba(37, 99, 235, 0)');
  ctx.fillStyle = thrusterGrad;
  ctx.fillRect(paddleX - 10, paddleY + paddleH * 0.5, paddleW + 20, 16);

  roundedRectPath(ctx, paddleX, paddleY, paddleW, paddleH, paddleH * 0.5);
  const chassisGrad = ctx.createLinearGradient(paddleX, paddleY, paddleX, paddleY + paddleH);
  chassisGrad.addColorStop(0, '#F1F5F9');
  chassisGrad.addColorStop(0.45, '#CBD5E1');
  chassisGrad.addColorStop(1, '#64748B');
  ctx.fillStyle = chassisGrad;
  ctx.fill();

  ctx.save();
  ctx.clip();
  const capW = Math.max(12, paddleW * 0.2);
  const capColor = world.wideTimer > 0 ? '#06B6D4' : '#2563EB';
  ctx.fillStyle = capColor;
  ctx.fillRect(paddleX, paddleY, capW, paddleH);
  ctx.fillRect(paddleX + paddleW - capW, paddleY, capW, paddleH);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.52)';
  ctx.fillRect(paddleX + 4, paddleY + 1.5, paddleW - 8, 2.2);

  if (world.paddleFlash > 0) {
    ctx.fillStyle = `rgba(224, 242, 254, ${Math.min(0.65, world.paddleFlash * 3.2)})`;
    ctx.fillRect(paddleX, paddleY, paddleW, paddleH);
  }
  ctx.restore();

  roundedRectPath(ctx, paddleX + 0.5, paddleY + 0.5, paddleW - 1, paddleH - 1, paddleH * 0.5);
  ctx.strokeStyle = world.wideTimer > 0 ? '#67E8F9' : '#93C5FD';
  ctx.lineWidth = 1.1;
  ctx.stroke();
  ctx.restore();

  const piercing = world.pierceTimer > 0;
  for (let bIdx = 0; bIdx < world.balls.length; bIdx += 1) {
    const ball = world.balls[bIdx];
    const br = Math.max(5.5, ball.radius * Math.min(width, height));
    const bx = ball.x * width;
    const by = ball.y * height;

    for (let t = 0; t < ball.trail.length; t += 1) {
      const pt = ball.trail[t];
      const frac = (t + 1) / (ball.trail.length + 1);
      ctx.save();
      ctx.globalAlpha = frac * 0.34;
      ctx.fillStyle = piercing ? '#A78BFA' : '#38BDF8';
      ctx.beginPath();
      ctx.arc(pt.x * width, pt.y * height, br * (0.4 + frac * 0.55), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    const orbHalo = ctx.createRadialGradient(bx, by, br * 0.3, bx, by, br * 2.2);
    orbHalo.addColorStop(0, piercing ? 'rgba(167, 139, 250, 0.55)' : 'rgba(56, 189, 248, 0.5)');
    orbHalo.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = orbHalo;
    ctx.beginPath();
    ctx.arc(bx, by, br * 2.2, 0, Math.PI * 2);
    ctx.fill();

    const orbGrad = ctx.createRadialGradient(bx - br * 0.3, by - br * 0.3, 1, bx, by, br);
    orbGrad.addColorStop(0, '#FFFFFF');
    orbGrad.addColorStop(0.55, piercing ? '#DDD6FE' : '#BAE6FD');
    orbGrad.addColorStop(1, piercing ? '#7C3AED' : '#0284C7');
    ctx.fillStyle = orbGrad;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  for (let i = 0; i < world.particles.length; i += 1) {
    const p = world.particles[i];
    if (!p.active) continue;
    const alpha = Math.max(0, p.life / p.maxLife);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x * width - p.size * 0.5, p.y * height - p.size * 0.5, p.size, p.size);
    ctx.restore();
  }

  for (let i = 0; i < world.popups.length; i += 1) {
    const pop = world.popups[i];
    if (!pop.active) continue;
    const alpha = Math.min(1, (pop.life / pop.maxLife) * 1.4);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 11px "IBM Plex Mono", monospace';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(7, 13, 25, 0.85)';
    ctx.strokeText(pop.text, pop.x * width, pop.y * height);
    ctx.fillStyle = pop.color;
    ctx.fillText(pop.text, pop.x * width, pop.y * height);
    ctx.restore();
  }

  if (world.waveBannerTimer > 0 && !world.gameOver) {
    const alpha = Math.min(1, world.waveBannerTimer * 1.5);
    ctx.save();
    ctx.globalAlpha = alpha * 0.92;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 18px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(7, 13, 25, 0.85)';
    ctx.strokeText(`WAVE ${world.level}`, width * 0.5, height * 0.56);
    ctx.fillStyle = '#E0F2FE';
    ctx.fillText(`WAVE ${world.level}`, width * 0.5, height * 0.56);
    ctx.restore();
  }

  ctx.restore();

  if (world.gameOver) {
    ctx.save();
    ctx.fillStyle = 'rgba(7, 13, 25, 0.84)';
    ctx.fillRect(0, 0, width, height);

    const cardW = Math.min(width - 44, 196);
    const cardH = 138;
    const cx = width * 0.5;
    const cy = height * 0.5;
    const cardX = cx - cardW * 0.5;
    const cardY = cy - cardH * 0.5;

    roundedRectPath(ctx, cardX, cardY, cardW, cardH, 14);
    ctx.fillStyle = '#0F1A31';
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 10px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillStyle = '#94A3B8';
    ctx.fillText('FINAL SCORE', cx, cardY + 24);

    ctx.font = '700 24px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#F8FAFC';
    ctx.fillText(String(world.score), cx, cardY + 50);

    ctx.font = '600 11px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#38BDF8';
    ctx.fillText(`★ ${Math.max(world.highScore, world.score)}`, cx, cardY + 74);

    ctx.beginPath();
    ctx.arc(cx, cardY + 106, 16, 0, Math.PI * 2);
    ctx.fillStyle = '#2563EB';
    ctx.fill();
    ctx.strokeStyle = '#60A5FA';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.moveTo(cx - 4, cardY + 99);
    ctx.lineTo(cx + 7, cardY + 106);
    ctx.lineTo(cx - 4, cardY + 113);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }
}
