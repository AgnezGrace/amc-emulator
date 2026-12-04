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
    ctx.strokeStyle = `rgba(110, 231, 183, ${0.42 + pulse * 0.42})`;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.arc(0, 0, cell * (0.34 + pulse * 0.08), 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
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

  ctx.fillStyle = 'rgba(4, 15, 12, 0.42)';
  ctx.beginPath();
  ctx.ellipse(0, cell * 0.24, cell * 0.4, cell * 0.2, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#334155';
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-cell * 0.36, cell * 0.18);
  ctx.lineTo(-cell * 0.32, -cell * 0.18);
  ctx.lineTo(-cell * 0.08, -cell * 0.36);
  ctx.lineTo(cell * 0.24, -cell * 0.28);
  ctx.lineTo(cell * 0.38, cell * 0.04);
  ctx.lineTo(cell * 0.26, cell * 0.28);
  ctx.lineTo(-cell * 0.18, cell * 0.3);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#64748B';
  ctx.beginPath();
  ctx.moveTo(-cell * 0.28, -cell * 0.14);
  ctx.lineTo(-cell * 0.06, -cell * 0.31);
  ctx.lineTo(cell * 0.2, -cell * 0.24);
  ctx.lineTo(cell * 0.04, 0);
  ctx.lineTo(-cell * 0.22, cell * 0.02);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#10B981';
  ctx.beginPath();
  ctx.ellipse(-cell * 0.04, -cell * 0.24, cell * 0.2, cell * 0.11, -0.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#6EE7B7';
  ctx.beginPath();
  ctx.ellipse(-cell * 0.09, -cell * 0.27, cell * 0.09, cell * 0.045, -0.15, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawPrey(
  ctx: CanvasRenderingContext2D,
  prey: PreyEntity,
  ox: number,
  oy: number,
  cell: number,
  time: number
): void {
  const eased = easeOutQuad(prey.moveProgress);
  const gx = lerp(prey.prevX, prey.x, eased);
  const gy = lerp(prey.prevY, prey.y, eased);
  const hopArc =
    prey.moveProgress < 1
      ? Math.sin(prey.moveProgress * Math.PI) * cell * 0.36
      : Math.abs(Math.sin(prey.hopPhase)) * cell * (prey.alerted ? 0.11 : 0.04);

  const jitterX = prey.alerted && prey.moveProgress >= 1 ? Math.sin(time * 42) * 1.1 : 0;
  const cx = ox + (gx + 0.5) * cell + jitterX;
  const cy = oy + (gy + 0.5) * cell;

  ctx.save();

  if (prey.alerted) {
    const ringPhase = (time * 2.6) % 1;
    ctx.strokeStyle =
      prey.species === 'firefly'
        ? `rgba(253, 224, 71, ${(1 - ringPhase) * 0.55})`
        : `rgba(110, 231, 183, ${(1 - ringPhase) * 0.55})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy + cell * 0.05, cell * (0.28 + ringPhase * 0.36), 0, Math.PI * 2);
    ctx.stroke();
  }

  const shadowScale = Math.max(0.55, 1 - hopArc / (cell * 0.8));
  ctx.fillStyle = 'rgba(4, 15, 12, 0.38)';
  ctx.beginPath();
  ctx.ellipse(
    cx,
    cy + cell * 0.24,
    cell * 0.28 * shadowScale,
    cell * 0.13 * shadowScale,
    0,
    0,
    Math.PI * 2
  );
  ctx.fill();

  ctx.translate(cx, cy - hopArc);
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

    ctx.fillStyle = '#E2E8F0';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.ellipse(0, cell * 0.03, cell * 0.3, cell * 0.23, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#F8FAFC';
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

    ctx.fillStyle = '#16A34A';
    ctx.strokeStyle = '#052E16';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.ellipse(-cell * 0.16, cell * 0.14, cell * 0.15, cell * 0.1, -0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#4ADE80';
    ctx.beginPath();
    ctx.ellipse(0, cell * 0.04, cell * 0.3, cell * 0.23, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#BBF7D0';
    ctx.beginPath();
    ctx.ellipse(cell * 0.08, cell * 0.1, cell * 0.16, cell * 0.09, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#FDE047';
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

    const glow = ctx.createRadialGradient(0, 0, cell * 0.05, 0, 0, cell * 0.62);
    glow.addColorStop(0, 'rgba(253, 224, 71, 0.55)');
    glow.addColorStop(0.55, 'rgba(56, 189, 248, 0.24)');
    glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, cell * 0.62, 0, Math.PI * 2);
    ctx.fill();

    const wingFlap = Math.sin(time * 34) * 0.35;
    ctx.fillStyle = 'rgba(224, 242, 254, 0.85)';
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

    ctx.fillStyle = '#0EA5E9';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(0, -cell * 0.04, cell * 0.16, cell * 0.14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#FDE047';
    ctx.beginPath();
    ctx.arc(0, cell * 0.13, cell * 0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(-cell * 0.04, cell * 0.09, cell * 0.055, 0, Math.PI * 2);
    ctx.fill();
  }

  if (prey.alerted) {
    ctx.fillStyle = '#FDE047';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2.2;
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
  world: SerpentWorldState
): SpineSample[] {
  const subdivided: Vec2[] = [];

  if (rawPoints.length === 1) {
    subdivided.push(rawPoints[0]);
  } else {
    subdivided.push(rawPoints[0]);
    const stepsPerCurve = 5;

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
    const tailTipX = last.x + (tailDx / tailLen) * cell * 0.36;
    const tailTipY = last.y + (tailDy / tailLen) * cell * 0.36;

    for (let s = 1; s <= 5; s += 1) {
      const u = s / 5;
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
  const boostFactor = world.boostTimer > 0 ? 1.45 : 1;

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
    const neckPinch = ratio < 0.1 ? lerp(0.76, 1, ratio / 0.1) : 1;
    const tailTaper =
      ratio < 0.45
        ? lerp(1, 0.96, ratio / 0.45)
        : Math.pow(Math.max(0, 1 - (ratio - 0.45) / 0.55), 0.82) * 0.96;

    const digestBoost =
      world.digestPulse >= 0
        ? Math.max(0, 1 - Math.abs(ratio - world.digestPulse) * 4.5) * 0.24
        : 0;

    const baseR = cell * (0.405 * neckPinch * tailTaper + digestBoost * 0.28);
    const radius = i === subdivided.length - 1 ? Math.max(0.8, cell * 0.03) : Math.max(1.2, baseR);

    const swayWeight = Math.max(0, (ratio - 0.55) / 0.45);
    const sway =
      world.gameOver
        ? 0
        : Math.sin(world.elapsedTime * 8.2 * boostFactor - ratio * 12) *
          cell *
          0.075 *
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
  ctx.quadraticCurveTo(
    tip.x + tip.tx * tip.radius * 1.8 + offsetX,
    tip.y + tip.ty * tip.radius * 1.8 + offsetY,
    right[right.length - 1].x,
    right[right.length - 1].y
  );
  for (let i = right.length - 2; i >= 0; i -= 1) {
    ctx.lineTo(right[i].x, right[i].y);
  }
  ctx.closePath();
}

function drawSerpent(
  ctx: CanvasRenderingContext2D,
  world: SerpentWorldState,
  ox: number,
  oy: number,
  cell: number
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

  const samples = buildSmoothSpine(rawPoints, cell, world);
  const boosting = world.boostTimer > 0 && !world.gameOver;

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  buildBodyContourPath(ctx, samples, 0, cell * 0.13);
  ctx.fillStyle = 'rgba(4, 15, 12, 0.36)';
  ctx.fill();

  if (boosting) {
    buildBodyContourPath(ctx, samples);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
    ctx.lineWidth = 6.5;
    ctx.stroke();
  }

  ctx.save();
  buildBodyContourPath(ctx, samples);
  ctx.clip();

  const headPt = samples[0];
  const tailPt = samples[samples.length - 1];
  const bodyGrad = ctx.createLinearGradient(headPt.x, headPt.y, tailPt.x, tailPt.y);
  bodyGrad.addColorStop(0, boosting ? '#34D399' : '#22C55E');
  bodyGrad.addColorStop(0.52, '#16A34A');
  bodyGrad.addColorStop(1, '#0F766E');
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  ctx.strokeStyle = 'rgba(5, 46, 22, 0.42)';
  ctx.lineWidth = cell * 0.22;
  buildBodyContourPath(ctx, samples, 0, cell * 0.08);
  ctx.stroke();

  const scaleSpacing = Math.max(4.5, cell * 0.36);
  let nextScaleDist = cell * 0.28;
  let scaleIndex = 0;

  for (let i = 1; i < samples.length - 1; i += 1) {
    const s = samples[i];
    if (s.dist < nextScaleDist || s.ratio > 0.95) continue;
    nextScaleDist = s.dist + scaleSpacing * lerp(1, 0.62, s.ratio);

    const segAngle = Math.atan2(s.ty, s.tx);
    const r = s.radius;

    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(segAngle);

    ctx.fillStyle =
      scaleIndex % 2 === 0 ? 'rgba(6, 78, 59, 0.44)' : 'rgba(5, 46, 22, 0.34)';
    ctx.beginPath();
    ctx.moveTo(r * 0.56, 0);
    ctx.quadraticCurveTo(r * 0.05, -r * 0.82, -r * 0.62, -r * 0.96);
    ctx.lineTo(-r * 0.24, 0);
    ctx.lineTo(-r * 0.62, r * 0.96);
    ctx.quadraticCurveTo(r * 0.05, r * 0.82, r * 0.56, 0);
    ctx.closePath();
    ctx.fill();

    const digestGlow =
      world.digestPulse >= 0
        ? Math.max(0, 1 - Math.abs(s.ratio - world.digestPulse) * 4.5)
        : 0;

    ctx.fillStyle =
      digestGlow > 0.15
        ? 'rgba(220, 252, 231, 0.85)'
        : boosting
          ? 'rgba(125, 211, 252, 0.68)'
          : scaleIndex % 2 === 0
            ? 'rgba(134, 239, 172, 0.58)'
            : 'rgba(74, 222, 128, 0.44)';

    ctx.beginPath();
    ctx.moveTo(r * 0.58, 0);
    ctx.lineTo(0, -r * 0.44);
    ctx.lineTo(-r * 0.52, 0);
    ctx.lineTo(0, r * 0.44);
    ctx.closePath();
    ctx.fill();

    if (r > cell * 0.18) {
      ctx.fillStyle = 'rgba(220, 252, 231, 0.42)';
      ctx.beginPath();
      ctx.moveTo(r * 0.3, -r * 0.06);
      ctx.lineTo(0, -r * 0.26);
      ctx.lineTo(-r * 0.22, -r * 0.06);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
    scaleIndex += 1;
  }

  ctx.beginPath();
  for (let i = 0; i < samples.length - 1; i += 1) {
    const s = samples[i];
    const sheenOffset = s.radius * 0.34;
    const sx = s.x - s.ty * sheenOffset * 0.25;
    const sy = s.y - sheenOffset * 0.6;
    if (i === 0) {
      ctx.moveTo(sx, sy);
    } else {
      ctx.lineTo(sx, sy);
    }
  }
  ctx.strokeStyle = boosting ? 'rgba(224, 242, 254, 0.68)' : 'rgba(187, 247, 208, 0.34)';
  ctx.lineWidth = Math.max(1.2, cell * 0.11);
  ctx.stroke();

  if (boosting && samples.length > 4) {
    ctx.beginPath();
    for (let i = 0; i < samples.length - 1; i += 1) {
      const s = samples[i];
      const jitter = Math.sin(world.elapsedTime * 52 + i * 2.1) * s.radius * 0.42;
      const ax = s.x + -s.ty * jitter;
      const ay = s.y + s.tx * jitter;
      if (i === 0) {
        ctx.moveTo(ax, ay);
      } else {
        ctx.lineTo(ax, ay);
      }
    }
    ctx.strokeStyle = 'rgba(253, 224, 71, 0.82)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  ctx.restore();

  buildBodyContourPath(ctx, samples);
  ctx.strokeStyle = '#052E16';
  ctx.lineWidth = 1.75;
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

  if (!world.gameOver && Math.sin(world.tonguePhase) > 0.26) {
    const flick = (Math.sin(world.tonguePhase) - 0.26) / 0.74;
    const tongueLen = cell * (0.34 + flick * 0.38);
    ctx.strokeStyle = boosting ? '#38BDF8' : '#F43F5E';
    ctx.lineWidth = Math.max(1.5, cell * 0.085);
    ctx.beginPath();
    ctx.moveTo(cell * 0.42, 0);
    ctx.lineTo(cell * 0.42 + tongueLen, 0);
    ctx.lineTo(cell * 0.42 + tongueLen + cell * 0.13, -cell * 0.11);
    ctx.moveTo(cell * 0.42 + tongueLen, 0);
    ctx.lineTo(cell * 0.42 + tongueLen + cell * 0.13, cell * 0.11);
    ctx.stroke();
  }

  const gulpScale = world.digestPulse >= 0 && world.digestPulse < 0.18 ? 1.12 : 1;
  ctx.scale(gulpScale, gulpScale);

  const headGrad = ctx.createLinearGradient(-cell * 0.35, -cell * 0.4, cell * 0.48, cell * 0.4);
  headGrad.addColorStop(0, boosting ? '#34D399' : '#22C55E');
  headGrad.addColorStop(0.65, '#16A34A');
  headGrad.addColorStop(1, '#15803D');

  ctx.fillStyle = headGrad;
  ctx.strokeStyle = '#052E16';
  ctx.lineWidth = 1.75;
  ctx.beginPath();
  ctx.moveTo(cell * 0.52, 0);
  ctx.bezierCurveTo(cell * 0.5, -cell * 0.26, cell * 0.22, -cell * 0.45, -cell * 0.12, -cell * 0.42);
  ctx.bezierCurveTo(-cell * 0.36, -cell * 0.4, -cell * 0.46, -cell * 0.22, -cell * 0.4, 0);
  ctx.bezierCurveTo(-cell * 0.46, cell * 0.22, -cell * 0.36, cell * 0.4, -cell * 0.12, cell * 0.42);
  ctx.bezierCurveTo(cell * 0.22, cell * 0.45, cell * 0.5, cell * 0.26, cell * 0.52, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = boosting ? 'rgba(125, 211, 252, 0.72)' : 'rgba(134, 239, 172, 0.62)';
  ctx.beginPath();
  ctx.moveTo(cell * 0.18, 0);
  ctx.lineTo(-cell * 0.05, -cell * 0.17);
  ctx.lineTo(-cell * 0.28, 0);
  ctx.lineTo(-cell * 0.05, cell * 0.17);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(220, 252, 231, 0.44)';
  ctx.beginPath();
  ctx.ellipse(cell * 0.08, -cell * 0.08, cell * 0.22, cell * 0.1, -0.08, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#052E16';
  ctx.beginPath();
  ctx.arc(cell * 0.36, -cell * 0.085, Math.max(1, cell * 0.03), 0, Math.PI * 2);
  ctx.arc(cell * 0.36, cell * 0.085, Math.max(1, cell * 0.03), 0, Math.PI * 2);
  ctx.fill();

  const preyPxX = ox + (world.prey.x + 0.5) * cell;
  const preyPxY = oy + (world.prey.y + 0.5) * cell;
  const worldToPrey = Math.atan2(preyPxY - head.y, preyPxX - head.x) - angle;
  const pupilDx = Math.cos(worldToPrey) * cell * 0.042;
  const pupilDy = Math.sin(worldToPrey) * cell * 0.042;

  const eyeOffsets = [-cell * 0.21, cell * 0.21];
  for (const ey of eyeOffsets) {
    if (world.gameOver) {
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(cell * 0.1, ey - cell * 0.08);
      ctx.lineTo(cell * 0.22, ey + cell * 0.08);
      ctx.moveTo(cell * 0.22, ey - cell * 0.08);
      ctx.lineTo(cell * 0.1, ey + cell * 0.08);
      ctx.stroke();
    } else {
      ctx.fillStyle = boosting ? '#E0F2FE' : '#FEF9C3';
      ctx.strokeStyle = '#052E16';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.ellipse(cell * 0.15, ey, cell * 0.135, cell * 0.12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.ellipse(
        cell * 0.165 + pupilDx,
        ey + pupilDy,
        cell * 0.055,
        cell * 0.075,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(
        cell * 0.185 + pupilDx * 0.5,
        ey - cell * 0.03 + pupilDy * 0.5,
        cell * 0.025,
        0,
        Math.PI * 2
      );
      ctx.fill();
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
  const bgTop = blendHex('#102E26', '#0B232B', profile.intensity);
  const bgBottom = blendHex('#091E18', '#07171E', profile.intensity);

  const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
  bgGrad.addColorStop(0, bgTop);
  bgGrad.addColorStop(1, bgBottom);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  const hudHeight = 36;
  const padX = 10;
  const padBottom = 10;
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
  ctx.font = '700 15px "IBM Plex Mono", monospace';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ECFDF5';
  ctx.fillText(String(world.score).padStart(4, '0'), ox + 2, oy - 16);

  if (world.streak > 1 && !world.gameOver) {
    ctx.font = '700 11px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#6EE7B7';
    ctx.fillText(`×${world.streak}`, ox + 46, oy - 16);
  }

  const boostCharges = Math.max(0, world.segments.length - MIN_SERPENT_LENGTH);
  const boostActive = world.boostTimer > 0 && !world.gameOver;
  const boostDenied = world.boostDeniedFlash > 0;
  const centerX = width / 2;
  const centerY = oy - 16;

  const boltColor = boostActive
    ? '#FDE047'
    : boostDenied
      ? '#FB7185'
      : boostCharges > 0
        ? '#38BDF8'
        : '#64748B';

  drawLightningGlyph(ctx, centerX - 11, centerY, 13, boltColor);

  ctx.font = '700 12px "IBM Plex Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillStyle = boostActive
    ? '#E0F2FE'
    : boostDenied
      ? '#FDA4AF'
      : boostCharges > 0
        ? '#BAE6FD'
        : '#64748B';
  ctx.fillText(String(boostCharges), centerX - 2, centerY + 0.5);

  if (boostActive) {
    const barW = 46;
    const ratio = Math.max(0, Math.min(1, world.boostTimer / Math.max(0.1, world.boostDurationMax)));
    ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
    ctx.beginPath();
    ctx.roundRect(centerX - barW / 2, oy - 6, barW, 2.5, 1.25);
    ctx.fill();
    ctx.fillStyle = '#38BDF8';
    ctx.beginPath();
    ctx.roundRect(centerX - barW / 2, oy - 6, barW * ratio, 2.5, 1.25);
    ctx.fill();
  }

  ctx.font = '600 12px "IBM Plex Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#94A3B8';
  ctx.fillText(
    `★ ${String(Math.max(world.highScore, world.score)).padStart(4, '0')}`,
    ox + boardW - 2,
    oy - 16
  );
  ctx.restore();

  ctx.save();
  ctx.translate(shakeX, shakeY);

  ctx.fillStyle = '#071712';
  ctx.beginPath();
  ctx.roundRect(ox - 4, oy - 4, boardW + 8, boardH + 8, 13);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(ox, oy, boardW, boardH, 10);
  ctx.clip();

  const tileLight = blendHex('#1E5240', '#164547', profile.intensity);
  const tileDark = blendHex('#184536', '#113A3D', profile.intensity);

  for (let y = 0; y < world.gridRows; y += 1) {
    for (let x = 0; x < world.gridCols; x += 1) {
      ctx.fillStyle = (x + y) % 2 === 0 ? tileLight : tileDark;
      ctx.fillRect(ox + x * cell, oy + y * cell, cell + 0.6, cell + 0.6);

      const hash = ((x * 73856093) ^ (y * 19349663)) & 31;
      if (hash === 3 || hash === 19 || hash === 27) {
        const bx = ox + (x + 0.25 + (hash & 3) * 0.14) * cell;
        const by = oy + (y + 0.72) * cell;
        ctx.strokeStyle = 'rgba(134, 239, 172, 0.16)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx - 1.5, by - cell * 0.18);
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + 2, by - cell * 0.15);
        ctx.stroke();
      }
    }
  }

  const sunShift = Math.sin(world.elapsedTime * 0.32) * boardW * 0.12;
  const sunGrad = ctx.createLinearGradient(
    ox + sunShift,
    oy,
    ox + boardW + sunShift,
    oy + boardH
  );
  sunGrad.addColorStop(0, 'rgba(167, 243, 208, 0.08)');
  sunGrad.addColorStop(0.5, 'rgba(56, 189, 248, 0.03)');
  sunGrad.addColorStop(1, 'rgba(0, 0, 0, 0.14)');
  ctx.fillStyle = sunGrad;
  ctx.fillRect(ox, oy, boardW, boardH);

  for (let i = 0; i < world.rocks.length; i += 1) {
    drawRock(ctx, world.rocks[i], ox, oy, cell, world.elapsedTime);
  }

  drawPrey(ctx, world.prey, ox, oy, cell, world.elapsedTime);
  drawSerpent(ctx, world, ox, oy, cell);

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
    ctx.font = '800 12px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = 'rgba(6, 20, 16, 0.85)';
    ctx.lineWidth = 3;
    ctx.strokeText(fs.text, ox + fs.x * cell, oy + fs.y * cell);
    ctx.fillStyle = fs.color;
    ctx.fillText(fs.text, ox + fs.x * cell, oy + fs.y * cell);
    ctx.restore();
  }

  ctx.restore();

  ctx.strokeStyle =
    world.boostTimer > 0 && !world.gameOver
      ? 'rgba(56, 189, 248, 0.72)'
      : 'rgba(134, 239, 172, 0.3)';
  ctx.lineWidth = world.boostTimer > 0 && !world.gameOver ? 2.2 : 1.6;
  ctx.beginPath();
  ctx.roundRect(ox, oy, boardW, boardH, 10);
  ctx.stroke();

  if (world.gameOver) {
    ctx.fillStyle = 'rgba(6, 20, 16, 0.72)';
    ctx.beginPath();
    ctx.roundRect(ox, oy, boardW, boardH, 10);
    ctx.fill();

    const cardW = Math.min(196, boardW * 0.68);
    const cardH = 128;
    const cx = ox + boardW / 2;
    const cy = oy + boardH / 2;

    ctx.fillStyle = 'rgba(15, 38, 32, 0.94)';
    ctx.strokeStyle = 'rgba(110, 231, 183, 0.38)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(cx - cardW / 2, cy - cardH / 2, cardW, cardH, 20);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ECFDF5';
    ctx.font = '700 28px "IBM Plex Mono", monospace';
    ctx.fillText(String(world.score), cx, cy - 26);

    ctx.fillStyle = '#6EE7B7';
    ctx.font = '600 11px "IBM Plex Mono", monospace';
    ctx.fillText(`★ ${Math.max(world.highScore, world.score)}`, cx, cy + 2);

    ctx.fillStyle = '#10B981';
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
