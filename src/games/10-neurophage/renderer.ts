import { clamp, computeArenaTransform, lerp, lerpAngle } from './arena';
import {
  buildOrganismContour,
  computeEffectiveBodyRadius,
  computeLimbSocketWorldInto,
} from './morphology';
import type {
  Appendage,
  NeurophageWorld,
  OrganismState,
  Vec2,
} from './types';

type OrganismPalette = {
  bodyInner: string;
  bodyBase: string;
  bodyRim: string;
  bodyStroke: string;
  specular: string;
  nucleus: string;
  nucleusGlow: string;
  limbBase: string;
  limbTip: string;
  limbSpine: string;
  anchorDot: string;
  anchorRing: string;
  strikeBase: string;
  strikeTip: string;
  strikeGlow: string;
};

// Player: Sleek obsidian-black spider-symbiote with silver dorsal highlight & iconic crimson-red tips
const PLAYER_PALETTE: OrganismPalette = {
  bodyInner: '#2B3444',
  bodyBase: '#131822',
  bodyRim: '#090C12',
  bodyStroke: 'rgba(203, 213, 225, 0.52)',
  specular: 'rgba(241, 245, 249, 0.62)',
  nucleus: '#E6394B',
  nucleusGlow: 'rgba(230, 57, 75, 0.42)',
  limbBase: '#10151E',
  limbTip: '#DC2638',
  limbSpine: 'rgba(203, 213, 225, 0.42)',
  anchorDot: 'rgba(230, 57, 75, 0.85)',
  anchorRing: 'rgba(220, 38, 56, 0.28)',
  strikeBase: '#161C28',
  strikeTip: '#E63244',
  strikeGlow: 'rgba(230, 50, 68, 0.88)',
};

// Enemy: Distinct dark chitin-violet symbiote with warm amber-gold dorsal accents & tips
const ENEMY_PALETTE: OrganismPalette = {
  bodyInner: '#363244',
  bodyBase: '#1B1926',
  bodyRim: '#0D0C14',
  bodyStroke: 'rgba(214, 168, 102, 0.48)',
  specular: 'rgba(245, 214, 166, 0.36)',
  nucleus: '#E59A3C',
  nucleusGlow: 'rgba(229, 154, 60, 0.36)',
  limbBase: '#181622',
  limbTip: '#D98A2B',
  limbSpine: 'rgba(214, 168, 102, 0.32)',
  anchorDot: 'rgba(229, 154, 60, 0.78)',
  anchorRing: 'rgba(217, 138, 43, 0.24)',
  strikeBase: '#221E2E',
  strikeTip: '#E59A3C',
  strikeGlow: 'rgba(229, 154, 60, 0.85)',
};

export type NeurophageRendererCache = {
  playerContour: Vec2[];
  enemyContour: Vec2[];
  arenaCanvas: HTMLCanvasElement | null;
  arenaKey: string;
  gradientCtx: CanvasRenderingContext2D | null;
  playerBodyGrad: CanvasGradient | null;
  enemyBodyGrad: CanvasGradient | null;
  socketScratch: Vec2;
};

export function createRendererCache(): NeurophageRendererCache {
  return {
    playerContour: [],
    enemyContour: [],
    arenaCanvas: null,
    arenaKey: '',
    gradientCtx: null,
    playerBodyGrad: null,
    enemyBodyGrad: null,
    socketScratch: { x: 0, y: 0 },
  };
}

function ensureBodyGradients(
  ctx: CanvasRenderingContext2D,
  cache: NeurophageRendererCache
): void {
  if (cache.gradientCtx === ctx && cache.playerBodyGrad && cache.enemyBodyGrad) {
    return;
  }
  const pGrad = ctx.createRadialGradient(-4, -4, 2, 0, 0, 21);
  pGrad.addColorStop(0, PLAYER_PALETTE.bodyInner);
  pGrad.addColorStop(0.68, PLAYER_PALETTE.bodyBase);
  pGrad.addColorStop(1, PLAYER_PALETTE.bodyRim);

  const eGrad = ctx.createRadialGradient(-4, -4, 2, 0, 0, 21);
  eGrad.addColorStop(0, ENEMY_PALETTE.bodyInner);
  eGrad.addColorStop(0.68, ENEMY_PALETTE.bodyBase);
  eGrad.addColorStop(1, ENEMY_PALETTE.bodyRim);

  cache.gradientCtx = ctx;
  cache.playerBodyGrad = pGrad;
  cache.enemyBodyGrad = eGrad;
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
    ctx.quadraticCurveTo(curr.x, curr.y, (curr.x + next.x) * 0.5, (curr.y + next.y) * 0.5);
  }
  ctx.closePath();
}

function paintArenaSurfaceDirect(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  m: number
): void {
  ctx.fillStyle = '#0B0E14';
  ctx.fillRect(0, 0, w, h);

  // Lifted cool-slate specimen surface so dark obsidian spider-symbiotes and ground shadows pop clearly
  const grad = ctx.createRadialGradient(
    w * 0.5,
    h * 0.5,
    18,
    w * 0.5,
    h * 0.5,
    Math.max(w, h) * 0.64
  );
  grad.addColorStop(0, '#222A38');
  grad.addColorStop(0.64, '#181E2A');
  grad.addColorStop(1, '#111620');

  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(m, m, w - m * 2, h - m * 2, 22);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(m, m, w - m * 2, h - m * 2, 22);
  ctx.clip();

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.065)';
  ctx.lineWidth = 1;

  const cx = w * 0.5;
  const cy = h * 0.5;
  ctx.beginPath();
  ctx.arc(cx, cy, 78, 0, Math.PI * 2);
  ctx.moveTo(cx + 152, cy);
  ctx.arc(cx, cy, 152, 0, Math.PI * 2);
  ctx.moveTo(m + 24, cy);
  ctx.lineTo(w - m - 24, cy);
  ctx.moveTo(cx, m + 36);
  ctx.lineTo(cx, h - m - 36);
  ctx.stroke();

  ctx.restore();

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(m, m, w - m * 2, h - m * 2, 22);
  ctx.stroke();
}

function drawArenaSurface(
  ctx: CanvasRenderingContext2D,
  world: NeurophageWorld,
  cache: NeurophageRendererCache
): void {
  const w = world.arenaWidth;
  const h = world.arenaHeight;
  const m = world.wallMargin;
  const key = `${w}x${h}:${m}`;

  if (typeof document !== 'undefined') {
    if (!cache.arenaCanvas || cache.arenaKey !== key) {
      const offscreen = cache.arenaCanvas ?? document.createElement('canvas');
      const scale = 2;
      offscreen.width = Math.round(w * scale);
      offscreen.height = Math.round(h * scale);
      const offCtx = offscreen.getContext('2d');
      if (offCtx) {
        offCtx.setTransform(scale, 0, 0, scale, 0, 0);
        paintArenaSurfaceDirect(offCtx, w, h, m);
        cache.arenaCanvas = offscreen;
        cache.arenaKey = key;
      }
    }
    if (cache.arenaCanvas) {
      ctx.drawImage(cache.arenaCanvas, 0, 0, w, h);
      return;
    }
  }

  paintArenaSurfaceDirect(ctx, w, h, m);
}

function drawSurfaceRipples(ctx: CanvasRenderingContext2D, world: NeurophageWorld): void {
  if (world.player.alive && world.player.intent.kind === 'move') {
    const t = world.player.intent.target;
    const pulse = 0.5 + 0.5 * Math.sin(world.time * 5.6);
    ctx.strokeStyle = `rgba(226, 232, 240, ${0.2 + pulse * 0.16})`;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(t.x, t.y, 4.2 + pulse * 1.6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(226, 232, 240, 0.42)';
    ctx.beginPath();
    ctx.arc(t.x, t.y, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }

  const ripples = world.ripples;
  for (let i = 0; i < ripples.length; i += 1) {
    const r = ripples[i];
    const u = clamp(r.age / Math.max(0.01, r.maxAge), 0, 1);
    const alpha = (1 - u) * (1 - u);
    if (r.kind === 'move') {
      ctx.strokeStyle = `rgba(226, 232, 240, ${alpha * 0.44})`;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 6 + u * 22, 0, Math.PI * 2);
      ctx.stroke();
    } else if (r.kind === 'target') {
      const radius = 34 - u * 12;
      ctx.save();
      ctx.strokeStyle = `rgba(225, 45, 62, ${alpha * 0.78})`;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (r.kind === 'venom') {
      ctx.strokeStyle = `rgba(225, 45, 62, ${alpha * 0.82})`;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 5 + u * 24, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.strokeStyle = `rgba(226, 232, 240, ${alpha * 0.58})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 4 + u * 18, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}

function drawDroplets(ctx: CanvasRenderingContext2D, world: NeurophageWorld): void {
  const droplets = world.droplets;
  for (let i = 0; i < droplets.length; i += 1) {
    const d = droplets[i];
    if (!d.active) {
      continue;
    }
    const u = clamp(d.age / Math.max(0.01, d.maxAge), 0, 1);
    const alpha = (1 - u) * 0.8;
    const r = Math.max(0.6, d.radius * (1 - u * 0.65));
    if (d.tone === 'venom') {
      ctx.fillStyle = `rgba(225, 45, 62, ${alpha})`;
    } else if (d.tone === 'player') {
      ctx.fillStyle = `rgba(203, 213, 225, ${alpha})`;
    } else {
      ctx.fillStyle = `rgba(229, 154, 60, ${alpha})`;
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
  // Subtle predator catch-aura ring around the spider-symbiote (inspired by Alien Invasion's ground ring)
  const baseR = computeEffectiveBodyRadius(org) + 18;
  if (org.venom.ready) {
    const breathe = Math.sin(time * 3.1 + (org.side === 'player' ? 0 : 1.7)) * 0.9;
    const r = baseR + breathe;
    ctx.strokeStyle = org.side === 'player'
      ? 'rgba(225, 45, 62, 0.56)'
      : 'rgba(229, 154, 60, 0.46)';
    ctx.lineWidth = 1.45;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = org.side === 'player'
      ? 'rgba(225, 45, 62, 0.45)'
      : 'rgba(229, 154, 60, 0.36)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    for (let i = 0; i < 4; i += 1) {
      const a = org.angle + i * Math.PI * 0.5;
      const cosA = Math.cos(a);
      const sinA = Math.sin(a);
      ctx.moveTo(cx + cosA * (r + 1.5), cy + sinA * (r + 1.5));
      ctx.lineTo(cx + cosA * (r + 4.4), cy + sinA * (r + 4.4));
    }
    ctx.stroke();
  } else {
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1.0;
    ctx.setLineDash([3, 5]);
    ctx.beginPath();
    ctx.arc(cx, cy, baseR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

function drawBatchedLegShadows(
  ctx: CanvasRenderingContext2D,
  org: OrganismState,
  cx: number,
  cy: number,
  heading: number,
  socketScratch: Vec2
): void {
  const limbs = org.limbs;
  ctx.strokeStyle = 'rgba(4, 7, 12, 0.44)';
  ctx.lineCap = 'round';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  for (let i = 0; i < limbs.length; i += 1) {
    const limb = limbs[i];
    if (limb.state === 'severed') {
      continue;
    }
    const socket = computeLimbSocketWorldInto(cx, cy, heading, org.bodyRadius, limb, socketScratch);
    const lift = limb.liftHeight;
    // Elevated core & arched knee cast an offset ground shadow; lifted foot separates from its shadow
    const sx = socket.x + 3.5;
    const sy = socket.y + 6.5;
    const mx = limb.midWorld.x + 4.2 + lift * 2.5;
    const my = limb.midWorld.y + 7.5 + lift * 4.5;
    const tx = limb.tipWorld.x + lift * 3.0;
    const ty = limb.tipWorld.y + 1.2 + lift * 5.2;
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(mx, my, tx, ty);
  }
  ctx.stroke();
}

function drawSpiderTentacle(
  ctx: CanvasRenderingContext2D,
  org: OrganismState,
  limb: Appendage,
  socket: Vec2,
  palette: OrganismPalette
): void {
  if (limb.state === 'severed') {
    if (limb.detachFade > 0.02) {
      ctx.fillStyle = org.side === 'player'
        ? `rgba(220, 38, 56, ${limb.detachFade * 0.5})`
        : `rgba(229, 154, 60, ${limb.detachFade * 0.5})`;
      ctx.beginPath();
      ctx.arc(limb.detachPos.x, limb.detachPos.y, 3.0 * limb.detachFade, 0, Math.PI * 2);
      ctx.fill();
    }
    if (limb.regrowProgress > 0.05) {
      const budLen = 4 + limb.regrowProgress * 9;
      const a = org.angle + limb.mountAngle;
      ctx.strokeStyle = palette.limbTip;
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(socket.x, socket.y);
      ctx.lineTo(socket.x + Math.cos(a) * budLen, socket.y + Math.sin(a) * budLen);
      ctx.stroke();
    }
    return;
  }

  const tipX = limb.tipWorld.x;
  const tipY = limb.tipWorld.y;
  const lift = limb.liftHeight;
  // Subtle visual elevation of the knee & tip during swing arc
  const midX = limb.midWorld.x;
  const midY = limb.midWorld.y - lift * 3.4;
  const drawTipX = tipX;
  const drawTipY = tipY - lift * 2.2;

  const dx = drawTipX - socket.x;
  const dy = drawTipY - socket.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 2.5) {
    return;
  }

  const invDist = 1 / dist;
  const ux = dx * invDist;
  const uy = dy * invDist;
  const nx = -uy;
  const ny = ux;

  // Root flares into cephalothorax, tapers cleanly to a razor-sharp needle tip
  const integrityScale = 0.62 + 0.38 * limb.integrity;
  const tensionThin = 1 - limb.tension * 0.16;
  const rootX = socket.x - ux * 5.2;
  const rootY = socket.y - uy * 5.2;
  const baseHalfW = limb.thickness * 1.18 * integrityScale;
  const midHalfW = limb.thickness * 0.44 * integrityScale * tensionThin;

  // 1. Ground contact ring at sharp claw tip when anchored
  if (limb.state === 'anchored') {
    ctx.strokeStyle = palette.anchorRing;
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.arc(tipX, tipY, 3.0 + limb.tension * 1.1, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 2. Full dark obsidian tapered spider-tentacle silhouette (zero heap allocations)
  ctx.fillStyle = palette.limbBase;
  ctx.beginPath();
  ctx.moveTo(rootX + nx * baseHalfW, rootY + ny * baseHalfW);
  ctx.quadraticCurveTo(midX + nx * midHalfW, midY + ny * midHalfW, drawTipX, drawTipY);
  ctx.quadraticCurveTo(midX - nx * midHalfW, midY - ny * midHalfW, rootX - nx * baseHalfW, rootY - ny * baseHalfW);
  ctx.closePath();
  ctx.fill();

  // 3. Iconic crimson/amber razor-tapered distal tip (quadratic sub-curve from t=0.52 to t=1.0)
  const tSplit = 0.52;
  const oneMinus = 1 - tSplit;
  const splitX = oneMinus * oneMinus * rootX + 2 * oneMinus * tSplit * midX + tSplit * tSplit * drawTipX;
  const splitY = oneMinus * oneMinus * rootY + 2 * oneMinus * tSplit * midY + tSplit * tSplit * drawTipY;
  const subCtrlX = oneMinus * midX + tSplit * drawTipX;
  const subCtrlY = oneMinus * midY + tSplit * drawTipY;
  const splitHalfW = midHalfW * 0.88;
  const subHalfW = midHalfW * 0.34;

  ctx.fillStyle = palette.limbTip;
  ctx.beginPath();
  ctx.moveTo(splitX + nx * splitHalfW, splitY + ny * splitHalfW);
  ctx.quadraticCurveTo(subCtrlX + nx * subHalfW, subCtrlY + ny * subHalfW, drawTipX, drawTipY);
  ctx.quadraticCurveTo(subCtrlX - nx * subHalfW, subCtrlY - ny * subHalfW, splitX - nx * splitHalfW, splitY - ny * splitHalfW);
  ctx.closePath();
  ctx.fill();

  // 4. Crisp dorsal specular spine along the arched leg so dark legs read sharply
  ctx.strokeStyle = palette.limbSpine;
  ctx.lineWidth = Math.max(0.85, midHalfW * 0.42);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(socket.x, socket.y);
  ctx.quadraticCurveTo(midX, midY, splitX, splitY);
  ctx.stroke();

  // 5. Tiny sharp claw contact highlight when planted
  if (limb.state === 'anchored') {
    ctx.fillStyle = palette.anchorDot;
    ctx.beginPath();
    ctx.arc(drawTipX, drawTipY, 1.35 * integrityScale, 0, Math.PI * 2);
    ctx.fill();
  }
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
    const startR = computeEffectiveBodyRadius(org) * 0.65;
    const tipLen = startR + 12 + progress * 18;
    ctx.strokeStyle = org.venom.ready
      ? `rgba(230, 50, 68, ${0.38 + progress * 0.55})`
      : palette.strikeGlow;
    ctx.lineWidth = 2.0 + progress * 1.5;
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

  const baseR = computeEffectiveBodyRadius(org) * 0.55;
  const sx = cx + cosA * baseR;
  const sy = cy + sinA * baseR;
  const length = atk.reach * ext;
  const tx = cx + cosA * length;
  const ty = cy + sinA * length;

  const alpha = atk.phase === 'recovering' ? clamp(ext / 0.65, 0.15, 0.85) : 0.98;
  ctx.globalAlpha = alpha;

  if (atk.expression === 'tendril') {
    // Razor-sharp Alien Invasion-style predatory crimson tether lash
    const whipCurve = Math.sin(time * 32 + (org.side === 'player' ? 0 : 2)) * 8.5 * (1 - ext * 0.35);
    const mx = (sx + tx) * 0.5 + perpX * whipCurve;
    const my = (sy + ty) * 0.5 + perpY * whipCurve;

    ctx.fillStyle = palette.strikeBase;
    ctx.beginPath();
    ctx.moveTo(sx + perpX * 4.4, sy + perpY * 4.4);
    ctx.quadraticCurveTo(mx + perpX * 2.2, my + perpY * 2.2, tx, ty);
    ctx.quadraticCurveTo(mx - perpX * 2.2, my - perpY * 2.2, sx - perpX * 4.4, sy - perpY * 4.4);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = atk.venomInfused ? '#FF3347' : palette.strikeTip;
    ctx.lineWidth = atk.venomInfused ? 2.1 : 1.65;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(mx, my, tx, ty);
    ctx.stroke();
  } else if (atk.expression === 'pierce') {
    const baseHalf = 5.4;
    const midX = sx + cosA * (length - baseR) * 0.56;
    const midY = sy + sinA * (length - baseR) * 0.56;

    ctx.fillStyle = palette.strikeBase;
    ctx.beginPath();
    ctx.moveTo(sx + perpX * baseHalf, sy + perpY * baseHalf);
    ctx.lineTo(midX + perpX * 2.8, midY + perpY * 2.8);
    ctx.lineTo(tx, ty);
    ctx.lineTo(midX - perpX * 2.8, midY - perpY * 2.8);
    ctx.lineTo(sx - perpX * baseHalf, sy - perpY * baseHalf);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = atk.venomInfused ? '#FF3347' : palette.strikeTip;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(midX, midY);
    ctx.lineTo(tx, ty);
    ctx.stroke();
  } else {
    const crestDist = Math.min(length, baseR + 30 * ext);
    const cxTip = cx + cosA * crestDist;
    const cyTip = cy + sinA * crestDist;
    ctx.fillStyle = palette.strikeBase;
    ctx.beginPath();
    ctx.moveTo(sx + perpX * 9.5, sy + perpY * 9.5);
    ctx.quadraticCurveTo(
      cx + cosA * (crestDist * 0.78) + perpX * 6.5,
      cy + sinA * (crestDist * 0.78) + perpY * 6.5,
      cxTip,
      cyTip
    );
    ctx.quadraticCurveTo(
      cx + cosA * (crestDist * 0.78) - perpX * 6.5,
      cy + sinA * (crestDist * 0.78) - perpY * 6.5,
      sx - perpX * 9.5,
      sy - perpY * 9.5
    );
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = atk.venomInfused ? '#FF3347' : palette.strikeTip;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  if (atk.venomInfused) {
    ctx.fillStyle = '#FF3347';
    ctx.beginPath();
    ctx.arc(tx, ty, 3.3, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawOrganism(
  ctx: CanvasRenderingContext2D,
  world: NeurophageWorld,
  org: OrganismState,
  contourBuffer: Vec2[],
  cache: NeurophageRendererCache,
  alpha: number
): void {
  if (!org.alive && org.dissolveProgress >= 0.98) {
    return;
  }

  const isPlayer = org.side === 'player';
  const palette = isPlayer ? PLAYER_PALETTE : ENEMY_PALETTE;
  const cx = lerp(org.prevX, org.x, alpha);
  const cy = lerp(org.prevY, org.y, alpha);
  const heading = lerpAngle(org.prevAngle, org.angle, alpha);
  const effR = computeEffectiveBodyRadius(org);

  ctx.save();
  if (!org.alive) {
    ctx.globalAlpha = clamp(1 - org.dissolveProgress, 0, 1);
  }

  drawDiegeticVenomRing(ctx, org, cx, cy, world.time);

  // Pass 1: Ground contact shadows for elevated spider core + all 8 arched legs
  ctx.fillStyle = 'rgba(4, 7, 12, 0.48)';
  ctx.beginPath();
  ctx.ellipse(cx + 3.5, cy + 6.5, effR * 1.05, effR * 0.88, heading, 0, Math.PI * 2);
  ctx.fill();
  drawBatchedLegShadows(ctx, org, cx, cy, heading, cache.socketScratch);

  // Pass 2: 8 sweeping razor-tapered spider-tentacles
  const limbs = org.limbs;
  for (let i = 0; i < limbs.length; i += 1) {
    const limb = limbs[i];
    const socket = computeLimbSocketWorldInto(
      cx,
      cy,
      heading,
      org.bodyRadius,
      limb,
      cache.socketScratch
    );
    drawSpiderTentacle(ctx, org, limb, socket, palette);
  }

  // Pass 3: Predatory strike tendril
  drawOrganismAttack(ctx, org, cx, cy, palette, world.time);

  // Pass 4: Compact glossy dark cephalothorax/symbiote core (cached gradient!)
  const contour = buildOrganismContour(org, cx, cy, heading, world.time, contourBuffer);
  traceSmoothClosedLoop(ctx, contour);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = (isPlayer ? cache.playerBodyGrad : cache.enemyBodyGrad) ?? palette.bodyBase;
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = org.deformation.hitFlash > 0.1
    ? `rgba(248, 250, 252, ${0.45 + org.deformation.hitFlash * 0.55})`
    : palette.bodyStroke;
  ctx.lineWidth = 1.25;
  ctx.stroke();

  if (org.venom.poisonActive) {
    ctx.save();
    traceSmoothClosedLoop(ctx, contour);
    ctx.clip();
    const poisonPulse = 0.5 + 0.5 * Math.sin(world.time * 7.8);
    ctx.strokeStyle = `rgba(225, 45, 62, ${(0.38 + poisonPulse * 0.3) * org.venom.poisonIntensity})`;
    ctx.lineWidth = 1.6;
    for (let k = 0; k < 3; k += 1) {
      const a = heading + k * 2.1 + Math.sin(world.time * 2 + k) * 0.2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.quadraticCurveTo(
        cx + Math.cos(a + 0.35) * 8,
        cy + Math.sin(a + 0.35) * 8,
        cx + Math.cos(a) * 16,
        cy + Math.sin(a) * 16
      );
      ctx.stroke();
    }
    ctx.restore();
  }

  // Predatory glowing symbiote core eye / sensory nexus
  const vitalityFrac = clamp(org.vitality / org.maxVitality, 0, 1);
  const cosH = Math.cos(heading);
  const sinH = Math.sin(heading);
  const nucleusOffset = effR * 0.24;
  const nx = cx + cosH * nucleusOffset;
  const ny = cy + sinH * nucleusOffset;
  const nucR = (3.4 + 2.2 * vitalityFrac) * (1 + Math.sin(org.deformation.pulsePhase) * 0.06);

  ctx.fillStyle = palette.nucleusGlow;
  ctx.beginPath();
  ctx.arc(nx, ny, nucR * 1.7, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = palette.nucleus;
  ctx.beginPath();
  ctx.ellipse(nx, ny, nucR * 1.15, nucR * 0.78, heading, 0, Math.PI * 2);
  ctx.fill();

  // Glossy dorsal carapace highlight
  const specAngle = heading - 0.65;
  ctx.strokeStyle = palette.specular;
  ctx.lineWidth = 1.75;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx - 1.5, cy - 1.5, effR * 0.56, specAngle - 0.52, specAngle + 0.42);
  ctx.stroke();

  if (org.deformation.hitFlash > 0.05) {
    traceSmoothClosedLoop(ctx, contour);
    ctx.fillStyle = `rgba(255, 255, 255, ${org.deformation.hitFlash * 0.34})`;
    ctx.fill();
  }

  ctx.restore();
}

function drawOutcomeOverlay(ctx: CanvasRenderingContext2D, world: NeurophageWorld): void {
  if (world.phase !== 'victory' && world.phase !== 'defeat') {
    return;
  }

  const fade = clamp(1 - world.restartLockTimer / Math.max(0.01, 0.55), 0, 1);
  if (fade <= 0.02) {
    return;
  }

  const cx = world.arenaWidth * 0.5;
  const cy = world.arenaHeight * 0.5;

  ctx.save();
  ctx.fillStyle = `rgba(11, 14, 19, ${fade * 0.56})`;
  ctx.fillRect(0, 0, world.arenaWidth, world.arenaHeight);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const isVictory = world.phase === 'victory';
  ctx.fillStyle = isVictory
    ? `rgba(236, 241, 248, ${fade * 0.96})`
    : `rgba(225, 58, 72, ${fade * 0.94})`;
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

  ensureBodyGradients(ctx, cache);

  ctx.save();
  ctx.fillStyle = '#0B0E14';
  ctx.fillRect(0, 0, width, height);

  const transform = computeArenaTransform(width, height, world.arenaWidth, world.arenaHeight);
  const shakeX =
    world.cameraShake > 0.05 ? Math.sin(world.time * 92) * world.cameraShake * 0.65 : 0;
  const shakeY =
    world.cameraShake > 0.05 ? Math.cos(world.time * 78) * world.cameraShake * 0.65 : 0;

  ctx.translate(
    transform.offsetX + shakeX * transform.scale,
    transform.offsetY + shakeY * transform.scale
  );
  ctx.scale(transform.scale, transform.scale);

  drawArenaSurface(ctx, world, cache);
  drawSurfaceRipples(ctx, world);
  drawDroplets(ctx, world);

  const alpha = world.interpolationAlpha;
  drawOrganism(ctx, world, world.enemy, cache.enemyContour, cache, alpha);
  drawOrganism(ctx, world, world.player, cache.playerContour, cache, alpha);

  if (world.phase === 'opening') {
    const u = clamp(world.openingTimer / 0.65, 0, 1);
    ctx.strokeStyle = `rgba(226, 232, 240, ${u * 0.24})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(world.arenaWidth * 0.5, world.arenaHeight * 0.5, 28 + (1 - u) * 58, 0, Math.PI * 2);
    ctx.stroke();
  }

  drawOutcomeOverlay(ctx, world);
  ctx.restore();
}
