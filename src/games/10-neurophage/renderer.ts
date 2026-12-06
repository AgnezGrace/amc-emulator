import { clamp, computeArenaTransform, lerp, lerpAngle } from './arena';
import {
  buildOrganismContour,
  computeEffectiveBodyRadius,
  computeLimbSocketWorld,
} from './morphology';
import type {
  Appendage,
  NeurophageWorld,
  OrganismState,
  Vec2,
} from './types';

type OrganismPalette = {
  bodyBase: string;
  bodyInner: string;
  bodyRim: string;
  specular: string;
  nucleus: string;
  limbMain: string;
  limbHighlight: string;
  padFill: string;
  padAnchorRing: string;
  strikeFill: string;
  strikeEdge: string;
};

const PLAYER_PALETTE: OrganismPalette = {
  bodyBase: '#CBD4E1',
  bodyInner: '#E4EAF2',
  bodyRim: '#7C8AA0',
  specular: 'rgba(255, 255, 255, 0.56)',
  nucleus: '#313B4B',
  limbMain: '#B2BECE',
  limbHighlight: 'rgba(241, 245, 251, 0.42)',
  padFill: '#9AA8BC',
  padAnchorRing: 'rgba(203, 212, 225, 0.34)',
  strikeFill: '#DCE4F0',
  strikeEdge: '#8A98AE',
};

const ENEMY_PALETTE: OrganismPalette = {
  bodyBase: '#2A313D',
  bodyInner: '#394252',
  bodyRim: '#6A768C',
  specular: 'rgba(195, 208, 228, 0.32)',
  nucleus: '#C69E63',
  limbMain: '#384150',
  limbHighlight: 'rgba(130, 145, 170, 0.34)',
  padFill: '#4D586B',
  padAnchorRing: 'rgba(155, 168, 190, 0.28)',
  strikeFill: '#475265',
  strikeEdge: '#8B98AE',
};

export type NeurophageRendererCache = {
  playerContour: Vec2[];
  enemyContour: Vec2[];
};

export function createRendererCache(): NeurophageRendererCache {
  return {
    playerContour: [],
    enemyContour: [],
  };
}

function traceSmoothClosedLoop(ctx: CanvasRenderingContext2D, points: readonly Vec2[]): void {
  const n = points.length;
  if (n < 3) {
    return;
  }
  const last = points[n - 1];
  const first = points[0];
  ctx.beginPath();
  ctx.moveTo((last.x + first.x) * 0.5, (last.y + first.y) * 0.5);
  for (let i = 0; i < n; i += 1) {
    const curr = points[i];
    const next = points[(i + 1) % n];
    const midX = (curr.x + next.x) * 0.5;
    const midY = (curr.y + next.y) * 0.5;
    ctx.quadraticCurveTo(curr.x, curr.y, midX, midY);
  }
  ctx.closePath();
}

function drawArenaSurface(
  ctx: CanvasRenderingContext2D,
  world: NeurophageWorld
): void {
  const w = world.arenaWidth;
  const h = world.arenaHeight;
  const m = world.wallMargin;

  ctx.fillStyle = '#0B0E13';
  ctx.fillRect(0, 0, w, h);

  const grad = ctx.createRadialGradient(
    w * 0.5,
    h * 0.5,
    18,
    w * 0.5,
    h * 0.5,
    Math.max(w, h) * 0.64
  );
  grad.addColorStop(0, '#161B24');
  grad.addColorStop(0.68, '#11151C');
  grad.addColorStop(1, '#0C0F15');

  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(m, m, w - m * 2, h - m * 2, 22);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(m, m, w - m * 2, h - m * 2, 22);
  ctx.clip();

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.045)';
  ctx.lineWidth = 1;

  const cx = w * 0.5;
  const cy = h * 0.5;
  ctx.beginPath();
  ctx.arc(cx, cy, 78, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, 152, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(m + 24, cy);
  ctx.lineTo(w - m - 24, cy);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(cx, m + 36);
  ctx.lineTo(cx, h - m - 36);
  ctx.stroke();

  ctx.restore();

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(m, m, w - m * 2, h - m * 2, 22);
  ctx.stroke();
}

function drawSurfaceRipples(ctx: CanvasRenderingContext2D, world: NeurophageWorld): void {
  if (world.player.alive && world.player.intent.kind === 'move') {
    const t = world.player.intent.target;
    const pulse = 0.5 + 0.5 * Math.sin(world.time * 5.2);
    ctx.save();
    ctx.strokeStyle = `rgba(203, 213, 225, ${0.18 + pulse * 0.14})`;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(t.x, t.y, 4.5 + pulse * 1.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(226, 232, 240, 0.34)';
    ctx.beginPath();
    ctx.arc(t.x, t.y, 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  for (let i = 0; i < world.ripples.length; i += 1) {
    const r = world.ripples[i];
    const u = clamp(r.age / Math.max(0.01, r.maxAge), 0, 1);
    const alpha = (1 - u) * (1 - u);
    ctx.save();
    if (r.kind === 'move') {
      ctx.strokeStyle = `rgba(203, 213, 225, ${alpha * 0.42})`;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 6 + u * 22, 0, Math.PI * 2);
      ctx.stroke();
    } else if (r.kind === 'target') {
      const radius = 34 - u * 12;
      ctx.strokeStyle = `rgba(218, 66, 76, ${alpha * 0.72})`;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
      ctx.stroke();
    } else if (r.kind === 'venom') {
      ctx.strokeStyle = `rgba(214, 48, 62, ${alpha * 0.78})`;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 5 + u * 24, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.strokeStyle = `rgba(226, 232, 240, ${alpha * 0.55})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 4 + u * 18, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawDroplets(ctx: CanvasRenderingContext2D, world: NeurophageWorld): void {
  for (let i = 0; i < world.droplets.length; i += 1) {
    const d = world.droplets[i];
    if (!d.active) {
      continue;
    }
    const u = clamp(d.age / Math.max(0.01, d.maxAge), 0, 1);
    const alpha = (1 - u) * 0.76;
    const r = Math.max(0.6, d.radius * (1 - u * 0.65));
    if (d.tone === 'venom') {
      ctx.fillStyle = `rgba(206, 46, 58, ${alpha})`;
    } else if (d.tone === 'player') {
      ctx.fillStyle = `rgba(203, 213, 225, ${alpha})`;
    } else {
      ctx.fillStyle = `rgba(116, 129, 150, ${alpha})`;
    }
    ctx.beginPath();
    ctx.arc(d.x, d.y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawDiegeticVenomRing(
  ctx: CanvasRenderingContext2D,
  org: OrganismState,
  cx: number,
  cy: number,
  time: number
): void {
  if (!org.alive) {
    return;
  }
  const baseR = computeEffectiveBodyRadius(org) + 12.5;
  ctx.save();
  if (org.venom.ready) {
    const breathe = Math.sin(time * 2.8 + (org.side === 'player' ? 0 : 1.7)) * 0.8;
    const r = baseR + breathe;
    ctx.strokeStyle = 'rgba(218, 52, 64, 0.74)';
    ctx.lineWidth = 1.65;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(218, 52, 64, 0.56)';
    ctx.lineWidth = 1.3;
    for (let i = 0; i < 4; i += 1) {
      const a = org.angle + (i * Math.PI) * 0.5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (r + 1.5), cy + Math.sin(a) * (r + 1.5));
      ctx.lineTo(cx + Math.cos(a) * (r + 4.4), cy + Math.sin(a) * (r + 4.4));
      ctx.stroke();
    }
  } else {
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1.05;
    ctx.setLineDash([3, 5]);
    ctx.beginPath();
    ctx.arc(cx, cy, baseR, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

function drawOrganicAppendage(
  ctx: CanvasRenderingContext2D,
  org: OrganismState,
  limb: Appendage,
  socket: Vec2,
  palette: OrganismPalette
): void {
  if (limb.state === 'severed') {
    if (limb.detachFade > 0.02) {
      ctx.save();
      ctx.fillStyle = org.side === 'player'
        ? `rgba(182, 194, 210, ${limb.detachFade * 0.45})`
        : `rgba(92, 104, 124, ${limb.detachFade * 0.45})`;
      ctx.beginPath();
      ctx.arc(limb.detachPos.x, limb.detachPos.y, 3.2 * limb.detachFade, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    if (limb.regrowProgress > 0.05) {
      const budLen = 4 + limb.regrowProgress * 7.5;
      const a = org.angle + limb.mountAngle;
      ctx.save();
      ctx.strokeStyle = palette.limbMain;
      ctx.globalAlpha = 0.45 + limb.regrowProgress * 0.4;
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(socket.x, socket.y);
      ctx.lineTo(socket.x + Math.cos(a) * budLen, socket.y + Math.sin(a) * budLen);
      ctx.stroke();
      ctx.restore();
    }
    return;
  }

  const tip = limb.tipWorld;
  const mid = limb.midWorld;
  const dx = tip.x - socket.x;
  const dy = tip.y - socket.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 2) {
    return;
  }

  const nx = -dy / dist;
  const ny = dx / dist;
  const ux = dx / dist;
  const uy = dy / dist;
  const integrityScale = 0.56 + 0.44 * limb.integrity;
  const tensionThin = 1 - limb.tension * 0.22;
  const rootAnchorX = socket.x - ux * 4.2;
  const rootAnchorY = socket.y - uy * 4.2;
  const baseHalfW = limb.thickness * 1.48 * integrityScale;
  const midHalfW = limb.thickness * 0.48 * integrityScale * tensionThin;
  const tipHalfW = limb.thickness * 0.26 * integrityScale;

  const p0L = { x: rootAnchorX + nx * baseHalfW, y: rootAnchorY + ny * baseHalfW };
  const p0R = { x: rootAnchorX - nx * baseHalfW, y: rootAnchorY - ny * baseHalfW };
  const pML = { x: mid.x + nx * midHalfW, y: mid.y + ny * midHalfW };
  const pMR = { x: mid.x - nx * midHalfW, y: mid.y - ny * midHalfW };
  const pTL = { x: tip.x + nx * tipHalfW, y: tip.y + ny * tipHalfW };
  const pTR = { x: tip.x - nx * tipHalfW, y: tip.y - ny * tipHalfW };

  ctx.save();

  if (limb.state === 'anchored') {
    const padAngle = Math.atan2(dy, dx);
    ctx.strokeStyle = palette.padAnchorRing;
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.ellipse(
      tip.x,
      tip.y,
      4.6 + limb.tension * 1.3,
      3.5 + limb.tension * 0.9,
      padAngle,
      0,
      Math.PI * 2
    );
    ctx.stroke();
  }

  ctx.fillStyle = palette.limbMain;
  ctx.beginPath();
  ctx.moveTo(p0L.x, p0L.y);
  ctx.quadraticCurveTo(pML.x, pML.y, pTL.x, pTL.y);
  ctx.lineTo(pTR.x, pTR.y);
  ctx.quadraticCurveTo(pMR.x, pMR.y, p0R.x, p0R.y);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = palette.limbHighlight;
  ctx.lineWidth = Math.max(0.9, midHalfW * 0.52);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(socket.x, socket.y);
  ctx.quadraticCurveTo(mid.x, mid.y, tip.x, tip.y);
  ctx.stroke();

  const padAngle = Math.atan2(dy, dx);
  const padRx = (limb.state === 'anchored' ? 3.5 : 2.3) * integrityScale;
  const padRy = (limb.state === 'anchored' ? 2.6 : 1.7) * integrityScale;
  ctx.fillStyle = palette.padFill;
  ctx.beginPath();
  ctx.ellipse(tip.x, tip.y, padRx, padRy, padAngle, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawOrganismAttack(
  ctx: CanvasRenderingContext2D,
  org: OrganismState,
  cx: number,
  cy: number,
  palette: OrganismPalette,
  time: number
): void {
  const atk = org.attack;
  if (!org.alive || atk.phase === 'idle' || atk.phase === 'orienting') {
    return;
  }

  ctx.save();
  if (atk.phase === 'preparing') {
    const progress = clamp(atk.phaseTimer / Math.max(0.01, atk.prepDuration), 0, 1);
    const cosA = Math.cos(org.angle);
    const sinA = Math.sin(org.angle);
    const startR = computeEffectiveBodyRadius(org) * 0.7;
    const tipLen = startR + 10 + progress * 16;
    ctx.strokeStyle = org.venom.ready
      ? `rgba(218, 52, 64, ${0.32 + progress * 0.5})`
      : `rgba(203, 213, 225, ${0.24 + progress * 0.42})`;
    ctx.lineWidth = 2.2 + progress * 1.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + cosA * startR, cy + sinA * startR);
    ctx.lineTo(cx + cosA * tipLen, cy + sinA * tipLen);
    ctx.stroke();
    ctx.restore();
    return;
  }

  const ext = atk.extension;
  if (ext <= 0.04) {
    ctx.restore();
    return;
  }

  const cosA = Math.cos(atk.lockedAngle);
  const sinA = Math.sin(atk.lockedAngle);
  const perpX = -sinA;
  const perpY = cosA;

  const baseR = computeEffectiveBodyRadius(org) * 0.62;
  const sx = cx + cosA * baseR;
  const sy = cy + sinA * baseR;
  const length = atk.reach * ext;
  const tx = cx + cosA * length;
  const ty = cy + sinA * length;

  const alpha = atk.phase === 'recovering' ? clamp(ext / 0.65, 0.15, 0.85) : 0.96;
  ctx.globalAlpha = alpha;

  if (atk.expression === 'tendril') {
    const whipCurve = Math.sin(time * 28 + (org.side === 'player' ? 0 : 2)) * 9 * (1 - ext * 0.35);
    const mx = (sx + tx) * 0.5 + perpX * whipCurve;
    const my = (sy + ty) * 0.5 + perpY * whipCurve;

    ctx.fillStyle = palette.strikeFill;
    ctx.beginPath();
    ctx.moveTo(sx + perpX * 5.2, sy + perpY * 5.2);
    ctx.quadraticCurveTo(mx + perpX * 2.8, my + perpY * 2.8, tx, ty);
    ctx.quadraticCurveTo(mx - perpX * 2.8, my - perpY * 2.8, sx - perpX * 5.2, sy - perpY * 5.2);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = atk.venomInfused ? 'rgba(218, 52, 64, 0.88)' : palette.strikeEdge;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(mx, my, tx, ty);
    ctx.stroke();
  } else if (atk.expression === 'pierce') {
    const baseHalf = 6.2;
    const midX = sx + cosA * (length - baseR) * 0.58;
    const midY = sy + sinA * (length - baseR) * 0.58;

    ctx.fillStyle = palette.strikeFill;
    ctx.beginPath();
    ctx.moveTo(sx + perpX * baseHalf, sy + perpY * baseHalf);
    ctx.lineTo(midX + perpX * 3.4, midY + perpY * 3.4);
    ctx.lineTo(tx, ty);
    ctx.lineTo(midX - perpX * 3.4, midY - perpY * 3.4);
    ctx.lineTo(sx - perpX * baseHalf, sy - perpY * baseHalf);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = atk.venomInfused ? 'rgba(218, 52, 64, 0.92)' : palette.strikeEdge;
    ctx.lineWidth = 1.3;
    ctx.stroke();
  } else {
    const crestDist = Math.min(length, baseR + 30 * ext);
    const cxTip = cx + cosA * crestDist;
    const cyTip = cy + sinA * crestDist;
    ctx.fillStyle = palette.strikeFill;
    ctx.beginPath();
    ctx.moveTo(sx + perpX * 11, sy + perpY * 11);
    ctx.quadraticCurveTo(
      cx + cosA * (crestDist * 0.78) + perpX * 8,
      cy + sinA * (crestDist * 0.78) + perpY * 8,
      cxTip,
      cyTip
    );
    ctx.quadraticCurveTo(
      cx + cosA * (crestDist * 0.78) - perpX * 8,
      cy + sinA * (crestDist * 0.78) - perpY * 8,
      sx - perpX * 11,
      sy - perpY * 11
    );
    ctx.closePath();
    ctx.fill();

    if (atk.venomInfused) {
      ctx.strokeStyle = 'rgba(218, 52, 64, 0.88)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  }

  if (atk.venomInfused) {
    ctx.fillStyle = 'rgba(220, 48, 60, 0.92)';
    ctx.beginPath();
    ctx.arc(tx, ty, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawOrganism(
  ctx: CanvasRenderingContext2D,
  world: NeurophageWorld,
  org: OrganismState,
  contourBuffer: Vec2[],
  alpha: number
): void {
  if (!org.alive && org.dissolveProgress >= 0.98) {
    return;
  }

  const palette = org.side === 'player' ? PLAYER_PALETTE : ENEMY_PALETTE;
  const cx = lerp(org.prevX, org.x, alpha);
  const cy = lerp(org.prevY, org.y, alpha);
  const heading = lerpAngle(org.prevAngle, org.angle, alpha);

  ctx.save();
  if (!org.alive) {
    ctx.globalAlpha = clamp(1 - org.dissolveProgress, 0, 1);
  }

  drawDiegeticVenomRing(ctx, org, cx, cy, world.time);

  ctx.save();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
  ctx.beginPath();
  ctx.ellipse(
    cx + 2.5,
    cy + 4.5,
    computeEffectiveBodyRadius(org) * 1.06,
    computeEffectiveBodyRadius(org) * 0.92,
    heading,
    0,
    Math.PI * 2
  );
  ctx.fill();
  ctx.restore();

  for (let i = 0; i < org.limbs.length; i += 1) {
    const limb = org.limbs[i];
    const socket = computeLimbSocketWorld(cx, cy, heading, org.bodyRadius, limb);
    drawOrganicAppendage(ctx, org, limb, socket, palette);
  }

  drawOrganismAttack(ctx, org, cx, cy, palette, world.time);

  const contour = buildOrganismContour(org, cx, cy, heading, world.time, contourBuffer);

  traceSmoothClosedLoop(ctx, contour);
  const bodyGrad = ctx.createRadialGradient(
    cx - 5,
    cy - 5,
    3,
    cx,
    cy,
    computeEffectiveBodyRadius(org) * 1.25
  );
  bodyGrad.addColorStop(0, palette.bodyInner);
  bodyGrad.addColorStop(0.75, palette.bodyBase);
  bodyGrad.addColorStop(1, palette.bodyRim);
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  ctx.strokeStyle = org.deformation.hitFlash > 0.1
    ? `rgba(248, 250, 252, ${0.4 + org.deformation.hitFlash * 0.55})`
    : palette.bodyRim;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  if (org.venom.poisonActive) {
    ctx.save();
    traceSmoothClosedLoop(ctx, contour);
    ctx.clip();
    const poisonPulse = 0.5 + 0.5 * Math.sin(world.time * 7.8);
    ctx.strokeStyle = `rgba(196, 38, 52, ${(0.34 + poisonPulse * 0.28) * org.venom.poisonIntensity})`;
    ctx.lineWidth = 1.6;
    for (let k = 0; k < 3; k += 1) {
      const a = heading + k * 2.1 + Math.sin(world.time * 2 + k) * 0.2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.quadraticCurveTo(
        cx + Math.cos(a + 0.35) * 9,
        cy + Math.sin(a + 0.35) * 9,
        cx + Math.cos(a) * 18,
        cy + Math.sin(a) * 18
      );
      ctx.stroke();
    }
    ctx.restore();
  }

  const vitalityFrac = clamp(org.vitality / org.maxVitality, 0, 1);
  const effR = computeEffectiveBodyRadius(org);

  ctx.save();
  ctx.fillStyle = org.side === 'player'
    ? 'rgba(248, 250, 252, 0.24)'
    : 'rgba(130, 146, 172, 0.14)';
  ctx.beginPath();
  ctx.ellipse(
    cx - Math.cos(heading) * effR * 0.14,
    cy - Math.sin(heading) * effR * 0.14,
    effR * 0.68,
    effR * 0.54,
    heading + 0.35,
    0,
    Math.PI * 2
  );
  ctx.fill();
  ctx.restore();

  const nucleusOffset = effR * 0.22;
  const nx = cx + Math.cos(heading) * nucleusOffset;
  const ny = cy + Math.sin(heading) * nucleusOffset;
  const nucR = (4.8 + 2.8 * vitalityFrac) * (1 + Math.sin(org.deformation.pulsePhase) * 0.06);

  ctx.fillStyle = palette.nucleus;
  ctx.beginPath();
  ctx.ellipse(nx, ny, nucR * 1.15, nucR * 0.85, heading, 0, Math.PI * 2);
  ctx.fill();

  const specAngle = heading - 0.65;
  ctx.strokeStyle = palette.specular;
  ctx.lineWidth = 2.0;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(
    cx - 2,
    cy - 2,
    effR * 0.58,
    specAngle - 0.55,
    specAngle + 0.45
  );
  ctx.stroke();

  if (org.deformation.hitFlash > 0.05) {
    traceSmoothClosedLoop(ctx, contour);
    ctx.fillStyle = `rgba(255, 255, 255, ${org.deformation.hitFlash * 0.32})`;
    ctx.fill();
  }

  ctx.restore();
}

function drawOutcomeOverlay(ctx: CanvasRenderingContext2D, world: NeurophageWorld): void {
  if (world.phase !== 'victory' && world.phase !== 'defeat') {
    return;
  }

  const fade = clamp(
    1 - world.restartLockTimer / Math.max(0.01, 0.55),
    0,
    1
  );
  if (fade <= 0.02) {
    return;
  }

  const cx = world.arenaWidth * 0.5;
  const cy = world.arenaHeight * 0.5;

  ctx.save();
  ctx.fillStyle = `rgba(11, 14, 19, ${fade * 0.54})`;
  ctx.fillRect(0, 0, world.arenaWidth, world.arenaHeight);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const isVictory = world.phase === 'victory';
  ctx.fillStyle = isVictory
    ? `rgba(236, 241, 248, ${fade * 0.96})`
    : `rgba(218, 72, 82, ${fade * 0.94})`;
  ctx.font = '700 26px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(isVictory ? 'VICTORY' : 'DEFEAT', cx, cy - 16);

  ctx.fillStyle = `rgba(148, 163, 184, ${fade * 0.85})`;
  ctx.font = '500 11px "IBM Plex Mono", monospace';
  ctx.fillText('TAP TO DUEL AGAIN', cx, cy + 16);

  ctx.restore();
}

export function renderNeurophageWorld(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  world: NeurophageWorld,
  cache: NeurophageRendererCache
): void {
  if (width <= 0 || height <= 0) {
    return;
  }

  ctx.save();
  ctx.fillStyle = '#0B0E13';
  ctx.fillRect(0, 0, width, height);

  const transform = computeArenaTransform(width, height, world.arenaWidth, world.arenaHeight);
  const shakeX = world.cameraShake > 0.05
    ? Math.sin(world.time * 92) * world.cameraShake * 0.65
    : 0;
  const shakeY = world.cameraShake > 0.05
    ? Math.cos(world.time * 78) * world.cameraShake * 0.65
    : 0;

  ctx.translate(
    transform.offsetX + shakeX * transform.scale,
    transform.offsetY + shakeY * transform.scale
  );
  ctx.scale(transform.scale, transform.scale);

  drawArenaSurface(ctx, world);
  drawSurfaceRipples(ctx, world);
  drawDroplets(ctx, world);

  const alpha = world.interpolationAlpha;
  drawOrganism(ctx, world, world.enemy, cache.enemyContour, alpha);
  drawOrganism(ctx, world, world.player, cache.playerContour, alpha);

  if (world.phase === 'opening') {
    const u = clamp(world.openingTimer / 0.65, 0, 1);
    ctx.save();
    ctx.strokeStyle = `rgba(203, 213, 225, ${u * 0.22})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(world.arenaWidth * 0.5, world.arenaHeight * 0.5, 28 + (1 - u) * 58, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  drawOutcomeOverlay(ctx, world);
  ctx.restore();
}
