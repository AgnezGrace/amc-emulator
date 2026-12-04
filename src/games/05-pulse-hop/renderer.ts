import {
  CEILING_Y,
  FLOOR_Y,
  SUB_X,
  getZoneForScore,
} from './engine';
import type { PulseHopState, ReefGate, SeaZone } from './types';

type ZonePalette = {
  skyTop: string;
  skyMid: string;
  skyBot: string;
  rayColor: string;
  archFar: string;
  kelpMid: string;
  sandTop: string;
  sandDark: string;
  rockDark: string;
  rockMid: string;
  rockLight: string;
  coralBase: string;
  coralGlow: string;
};

const ZONE_PALETTES: Record<SeaZone, ZonePalette> = {
  lagoon: {
    skyTop: '#0E7490',
    skyMid: '#0F4C75',
    skyBot: '#082F49',
    rayColor: 'rgba(165, 243, 252, 0.13)',
    archFar: 'rgba(12, 74, 110, 0.45)',
    kelpMid: 'rgba(6, 78, 59, 0.55)',
    sandTop: '#D97706',
    sandDark: '#78350F',
    rockDark: '#1E293B',
    rockMid: '#334155',
    rockLight: '#475569',
    coralBase: '#0D9488',
    coralGlow: '#5EEAD4',
  },
  twilight: {
    skyTop: '#1E3A8A',
    skyMid: '#172554',
    skyBot: '#090E24',
    rayColor: 'rgba(147, 197, 253, 0.1)',
    archFar: 'rgba(30, 41, 59, 0.5)',
    kelpMid: 'rgba(17, 24, 39, 0.62)',
    sandTop: '#475569',
    sandDark: '#1E293B',
    rockDark: '#0F172A',
    rockMid: '#1E293B',
    rockLight: '#334155',
    coralBase: '#0284C7',
    coralGlow: '#38BDF8',
  },
  abyss: {
    skyTop: '#0F172A',
    skyMid: '#082F49',
    skyBot: '#020617',
    rayColor: 'rgba(45, 212, 191, 0.08)',
    archFar: 'rgba(15, 23, 42, 0.65)',
    kelpMid: 'rgba(6, 78, 59, 0.48)',
    sandTop: '#334155',
    sandDark: '#0F172A',
    rockDark: '#020617',
    rockMid: '#0F172A',
    rockLight: '#1E293B',
    coralBase: '#0F766E',
    coralGlow: '#2DD4BF',
  },
};

function drawBackdrop(
  ctx: CanvasRenderingContext2D,
  state: PulseHopState,
  palette: ZonePalette,
  w: number,
  h: number
): void {
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, palette.skyTop);
  grad.addColorStop(0.55, palette.skyMid);
  grad.addColorStop(1, palette.skyBot);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  for (let i = 0; i < 4; i += 1) {
    const sway = Math.sin(state.elapsed * 0.7 + i * 1.4) * w * 0.05;
    const baseX = ((i * 0.31 - (state.scrollDistance * 0.08) % 0.31) + 0.15) * w + sway;
    const topW = w * 0.08;
    const botW = w * 0.22;
    const rayGrad = ctx.createLinearGradient(baseX, 0, baseX - w * 0.08, h * 0.78);
    rayGrad.addColorStop(0, palette.rayColor);
    rayGrad.addColorStop(1, 'rgba(165, 243, 252, 0)');
    ctx.fillStyle = rayGrad;
    ctx.beginPath();
    ctx.moveTo(baseX - topW * 0.5, 0);
    ctx.lineTo(baseX + topW * 0.5, 0);
    ctx.lineTo(baseX + botW * 0.5 - w * 0.09, h * 0.8);
    ctx.lineTo(baseX - botW * 0.5 - w * 0.09, h * 0.8);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  const floorPx = FLOOR_Y * h;
  const ridgeSpan = w * 0.52;
  const ridgeOffset = -((state.scrollDistance * w * 0.18) % ridgeSpan);
  ctx.fillStyle = palette.archFar;
  for (let x = ridgeOffset - ridgeSpan; x < w + ridgeSpan; x += ridgeSpan) {
    ctx.beginPath();
    ctx.moveTo(x, floorPx + 8);
    ctx.quadraticCurveTo(x + ridgeSpan * 0.25, floorPx - h * 0.28, x + ridgeSpan * 0.52, floorPx - h * 0.1);
    ctx.quadraticCurveTo(x + ridgeSpan * 0.78, floorPx - h * 0.22, x + ridgeSpan, floorPx + 8);
    ctx.closePath();
    ctx.fill();
  }

  for (const j of state.jellies) {
    const jx = j.x * w;
    const jy = j.y * h;
    const jr = Math.min(w, h) * 0.026 * j.scale;
    const pulse = 1 + Math.sin(j.phase) * 0.12;

    ctx.save();
    ctx.translate(jx, jy);
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = palette.coralGlow;
    ctx.beginPath();
    ctx.ellipse(0, 0, jr * pulse, jr * 0.74 / pulse, 0, Math.PI, 0);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = palette.coralGlow;
    ctx.lineWidth = Math.max(1, jr * 0.12);
    for (let t = -1; t <= 1; t += 1) {
      ctx.beginPath();
      ctx.moveTo(t * jr * 0.42, 0);
      ctx.quadraticCurveTo(
        t * jr * 0.55 + Math.sin(j.phase + t) * jr * 0.35,
        jr * 0.9,
        t * jr * 0.35 - Math.sin(j.phase + t) * jr * 0.28,
        jr * 1.65
      );
      ctx.stroke();
    }
    ctx.restore();
  }

  const kelpSpan = w * 0.26;
  const kelpOffset = -((state.scrollDistance * w * 0.35) % kelpSpan);
  ctx.strokeStyle = palette.kelpMid;
  ctx.lineCap = 'round';
  for (let x = kelpOffset - kelpSpan; x < w + kelpSpan; x += kelpSpan) {
    const sway = Math.sin(state.elapsed * 2.1 + x * 0.04) * 10;
    const kelpH = h * 0.19;
    ctx.lineWidth = Math.max(4, w * 0.016);
    ctx.beginPath();
    ctx.moveTo(x + 14, floorPx + 4);
    ctx.bezierCurveTo(
      x + 14 + sway,
      floorPx - kelpH * 0.4,
      x + 14 - sway * 0.8,
      floorPx - kelpH * 0.72,
      x + 14 + sway * 0.5,
      floorPx - kelpH
    );
    ctx.stroke();

    ctx.lineWidth = Math.max(3, w * 0.011);
    ctx.beginPath();
    ctx.moveTo(x + 30, floorPx + 4);
    ctx.bezierCurveTo(
      x + 30 - sway * 0.7,
      floorPx - kelpH * 0.35,
      x + 30 + sway * 0.7,
      floorPx - kelpH * 0.65,
      x + 30 - sway * 0.3,
      floorPx - kelpH * 0.78
    );
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(224, 242, 254, 0.24)';
  for (let i = 0; i < 14; i += 1) {
    const px = (((i * 0.173 + 0.07) - state.scrollDistance * (0.22 + (i % 3) * 0.06)) % 1 + 1) % 1;
    const py = 0.12 + ((i * 0.29) % 0.72) + Math.sin(state.elapsed * 1.4 + i) * 0.014;
    ctx.beginPath();
    ctx.arc(px * w, py * h, 1.1 + (i % 3) * 0.6, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawSurfaceAndSeabed(
  ctx: CanvasRenderingContext2D,
  state: PulseHopState,
  palette: ZonePalette,
  w: number,
  h: number
): void {
  const ceilPx = CEILING_Y * h;
  const waveGrad = ctx.createLinearGradient(0, 0, 0, ceilPx + 6);
  waveGrad.addColorStop(0, '#BAE6FD');
  waveGrad.addColorStop(0.55, '#38BDF8');
  waveGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = waveGrad;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(w, 0);
  ctx.lineTo(w, ceilPx);
  const steps = 16;
  for (let i = steps; i >= 0; i -= 1) {
    const t = i / steps;
    const wy = ceilPx + Math.sin(t * Math.PI * 6 + state.elapsed * 4.5 + state.scrollDistance * 12) * 3.2;
    ctx.lineTo(t * w, wy);
  }
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(240, 249, 255, 0.65)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const wy = ceilPx - 1 + Math.sin(t * Math.PI * 6 + state.elapsed * 4.5 + state.scrollDistance * 12) * 3.2;
    if (i === 0) ctx.moveTo(t * w, wy);
    else ctx.lineTo(t * w, wy);
  }
  ctx.stroke();

  const floorPx = FLOOR_Y * h;
  const floorGrad = ctx.createLinearGradient(0, floorPx - 4, 0, h);
  floorGrad.addColorStop(0, palette.sandTop);
  floorGrad.addColorStop(0.45, palette.sandDark);
  floorGrad.addColorStop(1, '#0F172A');
  ctx.fillStyle = floorGrad;
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let i = 0; i <= 18; i += 1) {
    const t = i / 18;
    const dune = Math.sin(t * Math.PI * 4 + state.scrollDistance * 14) * 3;
    ctx.lineTo(t * w, floorPx + dune);
  }
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(254, 243, 199, 0.35)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  for (let i = 0; i <= 18; i += 1) {
    const t = i / 18;
    const dune = Math.sin(t * Math.PI * 4 + state.scrollDistance * 14) * 3;
    if (i === 0) ctx.moveTo(t * w, floorPx + dune);
    else ctx.lineTo(t * w, floorPx + dune);
  }
  ctx.stroke();

  const pebbleSpan = w * 0.16;
  const pebbleOffset = -((state.scrollDistance * w) % pebbleSpan);
  for (let x = pebbleOffset - pebbleSpan; x < w + pebbleSpan; x += pebbleSpan) {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
    ctx.beginPath();
    ctx.ellipse(x + 12, floorPx + 13, 6, 3.2, 0, 0, Math.PI * 2);
    ctx.ellipse(x + 34, floorPx + 18, 4, 2.3, 0.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = palette.coralBase;
    ctx.beginPath();
    ctx.arc(x + 24, floorPx + 2, 4.2, Math.PI, 0);
    ctx.fill();
  }
}

function drawReefColumn(
  ctx: CanvasRenderingContext2D,
  x: number,
  topY: number,
  height: number,
  colW: number,
  isTop: boolean,
  gate: ReefGate,
  palette: ZonePalette,
  elapsed: number
): void {
  if (height <= 4) return;

  const cx = x + colW * 0.5;
  const baseW = colW * 1.18;
  const tipW = colW * 0.86;
  const baseY = isTop ? topY : topY + height;
  const tipY = isTop ? topY + height : topY;
  const dir = isTop ? 1 : -1;

  const rockGrad = ctx.createLinearGradient(x - 4, 0, x + colW + 4, 0);
  rockGrad.addColorStop(0, palette.rockDark);
  rockGrad.addColorStop(0.28, palette.rockLight);
  rockGrad.addColorStop(0.62, palette.rockMid);
  rockGrad.addColorStop(1, palette.rockDark);

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx - baseW * 0.5, baseY);

  const segs = Math.max(3, Math.floor(height / 34));
  for (let i = 1; i < segs; i += 1) {
    const t = i / segs;
    const halfW = (baseW * (1 - t) + tipW * t) * 0.5;
    const jag = Math.sin(i * 2.4 + gate.variant * 1.7) * (colW * 0.08);
    ctx.lineTo(cx - halfW + jag, baseY + dir * height * t);
  }

  ctx.lineTo(cx - tipW * 0.44, tipY - dir * 5);
  ctx.quadraticCurveTo(cx, tipY + dir * 2, cx + tipW * 0.44, tipY - dir * 5);

  for (let i = segs - 1; i >= 1; i -= 1) {
    const t = i / segs;
    const halfW = (baseW * (1 - t) + tipW * t) * 0.5;
    const jag = Math.cos(i * 2.1 + gate.variant * 2.3) * (colW * 0.08);
    ctx.lineTo(cx + halfW + jag, baseY + dir * height * t);
  }

  ctx.lineTo(cx + baseW * 0.5, baseY);
  ctx.closePath();
  ctx.fillStyle = rockGrad;
  ctx.fill();

  ctx.strokeStyle = '#020617';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  ctx.clip();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.beginPath();
  ctx.moveTo(cx - baseW * 0.44, baseY);
  ctx.lineTo(cx - tipW * 0.3, tipY);
  ctx.lineTo(cx - tipW * 0.04, tipY);
  ctx.lineTo(cx - baseW * 0.14, baseY);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(2, 6, 23, 0.34)';
  ctx.lineWidth = 1.2;
  for (let d = 18; d < height - 16; d += 22) {
    const ly = baseY + dir * d;
    ctx.beginPath();
    ctx.moveTo(cx - baseW * 0.5, ly);
    ctx.lineTo(cx - colW * 0.06, ly + dir * 5);
    ctx.lineTo(cx + baseW * 0.5, ly - dir * 3);
    ctx.stroke();
  }
  ctx.restore();

  const pulse = 0.62 + 0.38 * Math.sin(elapsed * 4.6 + gate.variant * 2.1);
  const glowColor = gate.passFlash > 0 ? '#FEF08A' : palette.coralGlow;

  ctx.save();
  const coralBaseY = tipY - dir * 7;
  ctx.fillStyle = palette.coralBase;
  ctx.strokeStyle = '#020617';
  ctx.lineWidth = 1.4;
  for (let i = -1; i <= 1; i += 1) {
    const ox = cx + i * (tipW * 0.28);
    const r = i === 0 ? 5.6 : 4.2;
    ctx.beginPath();
    ctx.arc(ox, coralBaseY, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.fillStyle = glowColor;
  ctx.globalAlpha = gate.passFlash > 0 ? 1 : 0.65 + 0.35 * pulse;
  for (let i = -1; i <= 1; i += 1) {
    const ox = cx + i * (tipW * 0.28);
    const r = i === 0 ? 2.6 : 1.9;
    ctx.beginPath();
    ctx.arc(ox, coralBaseY + dir * 1.4, r, 0, Math.PI * 2);
    ctx.fill();
  }

  if (height > 54) {
    const side = (gate.variant + (isTop ? 0 : 1)) % 2 === 0 ? -1 : 1;
    const budY = baseY + dir * (height * 0.48);
    const budX = cx + side * (colW * 0.46);
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = palette.coralBase;
    ctx.beginPath();
    ctx.ellipse(budX, budY, 4.5, 2.8, side * 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = glowColor;
    ctx.beginPath();
    ctx.arc(budX + side * 1.4, budY, 1.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawSubmarine(
  ctx: CanvasRenderingContext2D,
  state: PulseHopState,
  w: number,
  h: number
): void {
  const sx = SUB_X * w;
  const sy = state.y * h;
  const unit = Math.min(w, h) * 0.044;

  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(state.pitch);

  const kick = state.finKick;
  const hullW = unit * 1.38;
  const hullH = unit * 0.88;

  ctx.save();
  ctx.translate(-hullW * 0.94, 0);
  const bladeScale = Math.cos(state.propAngle);
  ctx.fillStyle = '#B45309';
  ctx.strokeStyle = '#1C1917';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.ellipse(0, -unit * 0.24 * bladeScale, unit * 0.14, Math.max(2, Math.abs(unit * 0.38 * bladeScale)), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(0, unit * 0.24 * bladeScale, unit * 0.14, Math.max(2, Math.abs(unit * 0.38 * bladeScale)), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#F59E0B';
  ctx.beginPath();
  ctx.arc(unit * 0.06, 0, unit * 0.16, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#0F766E';
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-hullW * 0.22, -hullH * 0.72);
  ctx.lineTo(-hullW * 0.22, -hullH * 1.34);
  ctx.lineTo(hullW * 0.16, -hullH * 1.34);
  ctx.lineTo(hullW * 0.16, -hullH * 1.04);
  ctx.lineTo(-hullW * 0.01, -hullH * 1.04);
  ctx.lineTo(-hullW * 0.01, -hullH * 0.72);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#67E8F9';
  ctx.beginPath();
  ctx.arc(hullW * 0.15, -hullH * 1.19, unit * 0.12, 0, Math.PI * 2);
  ctx.fill();

  const hullGrad = ctx.createLinearGradient(0, -hullH, 0, hullH);
  hullGrad.addColorStop(0, '#FB923C');
  hullGrad.addColorStop(0.45, '#EA580C');
  hullGrad.addColorStop(0.75, '#C2410C');
  hullGrad.addColorStop(1, '#7C2D12');

  ctx.fillStyle = hullGrad;
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(0, 0, hullW, hullH, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#FDBA74';
  ctx.globalAlpha = 0.45;
  ctx.beginPath();
  ctx.ellipse(hullW * 0.05, -hullH * 0.54, hullW * 0.62, hullH * 0.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  ctx.fillStyle = '#1E293B';
  ctx.beginPath();
  ctx.roundRect(-hullW * 0.72, hullH * 0.2, hullW * 1.38, hullH * 0.22, 3);
  ctx.fill();

  ctx.fillStyle = '#FACC15';
  for (let i = -2; i <= 1; i += 1) {
    ctx.beginPath();
    ctx.arc(i * hullW * 0.28, hullH * 0.31, unit * 0.06, 0, Math.PI * 2);
    ctx.fill();
  }

  const glassX = hullW * 0.26;
  const glassY = -hullH * 0.06;
  const glassR = unit * 0.46;

  ctx.fillStyle = '#F59E0B';
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(glassX, glassY, glassR + unit * 0.12, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  const glassGrad = ctx.createRadialGradient(
    glassX - glassR * 0.3,
    glassY - glassR * 0.3,
    glassR * 0.1,
    glassX,
    glassY,
    glassR
  );
  glassGrad.addColorStop(0, '#ECFEFF');
  glassGrad.addColorStop(0.45, '#22D3EE');
  glassGrad.addColorStop(1, '#0E7490');
  ctx.fillStyle = glassGrad;
  ctx.beginPath();
  ctx.arc(glassX, glassY, glassR, 0, Math.PI * 2);
  ctx.fill();

  if (state.gameOver) {
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(glassX - glassR * 0.45, glassY - glassR * 0.35);
    ctx.lineTo(glassX + glassR * 0.1, glassY + glassR * 0.05);
    ctx.lineTo(glassX + glassR * 0.45, glassY - glassR * 0.2);
    ctx.moveTo(glassX + glassR * 0.1, glassY + glassR * 0.05);
    ctx.lineTo(glassX - glassR * 0.1, glassY + glassR * 0.55);
    ctx.stroke();
  } else {
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.ellipse(glassX - glassR * 0.32, glassY - glassR * 0.3, glassR * 0.26, glassR * 0.15, -0.55, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.save();
  ctx.translate(-hullW * 0.18, hullH * 0.18);
  ctx.rotate(-0.2 + kick * 0.72);
  ctx.fillStyle = '#14B8A6';
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(-unit * 0.55, unit * 0.45, -unit * 0.85, unit * 0.18);
  ctx.quadraticCurveTo(-unit * 0.45, -unit * 0.16, 0, -unit * 0.16);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  if (!state.gameOver) {
    const beamGrad = ctx.createLinearGradient(hullW * 0.9, 0, hullW * 3.1, 0);
    beamGrad.addColorStop(0, 'rgba(254, 249, 195, 0.28)');
    beamGrad.addColorStop(1, 'rgba(254, 249, 195, 0)');
    ctx.fillStyle = beamGrad;
    ctx.beginPath();
    ctx.moveTo(hullW * 0.9, -unit * 0.1);
    ctx.lineTo(hullW * 3.1, -unit * 0.9);
    ctx.lineTo(hullW * 3.1, unit * 0.9);
    ctx.lineTo(hullW * 0.9, unit * 0.1);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

function drawParticles(
  ctx: CanvasRenderingContext2D,
  state: PulseHopState,
  w: number,
  h: number
): void {
  const minDim = Math.min(w, h);

  for (const r of state.rings) {
    const alpha = Math.max(0, r.life / r.maxLife) * 0.55;
    ctx.strokeStyle = `rgba(103, 232, 249, ${alpha.toFixed(3)})`;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(r.x * w, r.y * h, r.radius * minDim, 0, Math.PI * 2);
    ctx.stroke();
  }

  for (const b of state.bubbles) {
    const alpha = Math.min(0.85, (b.life / b.maxLife) * 1.1);
    const bx = b.x * w;
    const by = b.y * h;
    const br = Math.max(2, b.radius * minDim);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(186, 230, 253, 0.35)';
    ctx.strokeStyle = '#E0F2FE';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(bx - br * 0.32, by - br * 0.32, br * 0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  for (const s of state.sparks) {
    const alpha = Math.max(0, s.life / s.maxLife);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = s.color;
    ctx.beginPath();
    ctx.arc(s.x * w, s.y * h, Math.max(1.5, s.size * minDim), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawMedalEmblem(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  score: number
): void {
  if (score < 5) return;
  const tierColor =
    score >= 25
      ? ['#E0F2FE', '#38BDF8', '#0369A1']
      : score >= 15
        ? ['#FEF08A', '#FACC15', '#B45309']
        : ['#F1F5F9', '#CBD5E1', '#64748B'];

  ctx.save();
  ctx.translate(cx, cy);
  const grad = ctx.createRadialGradient(-3, -3, 1, 0, 0, 12);
  grad.addColorStop(0, tierColor[0]);
  grad.addColorStop(0.6, tierColor[1]);
  grad.addColorStop(1, tierColor[2]);
  ctx.fillStyle = grad;
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(-3, -3, 2.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function renderPulseHopCanvas(
  ctx: CanvasRenderingContext2D,
  state: PulseHopState,
  w: number,
  h: number
): void {
  const zone = getZoneForScore(state.score);
  const palette = ZONE_PALETTES[zone];

  ctx.save();
  if (state.shakeTimer > 0) {
    const mag = state.shakeTimer * 18;
    const ox = Math.sin(state.elapsed * 95) * mag;
    const oy = Math.cos(state.elapsed * 110) * mag;
    ctx.translate(ox, oy);
  }

  drawBackdrop(ctx, state, palette, w, h);

  const colW = Math.max(28, w * 0.115);
  for (const g of state.gates) {
    const gx = g.x * w - colW * 0.5;
    const topH = Math.max(0, (g.gapY - g.gapH * 0.5) * h);
    const botY = (g.gapY + g.gapH * 0.5) * h;
    const botH = Math.max(0, FLOOR_Y * h - botY + 6);
    drawReefColumn(ctx, gx, 0, topH, colW, true, g, palette, state.elapsed);
    drawReefColumn(ctx, gx, botY, botH, colW, false, g, palette, state.elapsed);
  }

  drawSurfaceAndSeabed(ctx, state, palette, w, h);
  drawParticles(ctx, state, w, h);
  drawSubmarine(ctx, state, w, h);

  if (!state.gameOver) {
    const scale = 1 + state.scorePulse * 0.18;
    const scoreY = Math.max(48, CEILING_Y * h + 24);
    ctx.save();
    ctx.translate(w * 0.5, scoreY);
    ctx.scale(scale, scale);
    ctx.font = '800 28px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = 'rgba(2, 6, 23, 0.72)';
    ctx.lineWidth = 4.5;
    ctx.lineJoin = 'round';
    ctx.strokeText(String(state.score), 0, 0);
    ctx.fillStyle = '#F8FAFC';
    ctx.fillText(String(state.score), 0, 0);
    ctx.restore();
  } else {
    ctx.fillStyle = 'rgba(2, 6, 23, 0.58)';
    ctx.fillRect(0, 0, w, h);

    const cardW = Math.min(184, w * 0.64);
    const cardH = 136;
    const cx = w * 0.5;
    const cy = h * 0.48;

    ctx.fillStyle = '#0F172A';
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(cx - cardW * 0.5, cy - cardH * 0.5, cardW, cardH, 16);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#F8FAFC';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 32px "IBM Plex Mono", monospace';
    ctx.fillText(String(state.score), cx, cy - 30);

    drawMedalEmblem(ctx, cx - 44, cy - 30, state.score);

    ctx.fillStyle = '#94A3B8';
    ctx.font = '700 12px "IBM Plex Mono", monospace';
    ctx.fillText(`BEST ${state.best}`, cx, cy + 4);

    ctx.fillStyle = '#EA580C';
    ctx.beginPath();
    ctx.arc(cx, cy + 38, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.moveTo(cx - 5, cy + 31);
    ctx.lineTo(cx + 8, cy + 38);
    ctx.lineTo(cx - 5, cy + 45);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}
