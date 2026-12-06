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
  webFill: string;
  veinStroke: string;
  specular: string;
  eyeCore: string;
  eyeGlow: string;
  limbBase: string;
  limbTip: string;
  limbWetSheen: string;
  slimeStrand: string;
  anchorDot: string;
  anchorRing: string;
  strikeBase: string;
  strikeTip: string;
  strikeStrand: string;
  strikeGlow: string;
};

// Player: Glossy wet abyssal obsidian-slime parasite with glowing crimson veins & razor crimson whip tips
const PLAYER_PALETTE: OrganismPalette = {
  bodyInner: '#283142',
  bodyBase: '#111620',
  bodyRim: '#070A0F',
  bodyStroke: 'rgba(203, 213, 225, 0.44)',
  webFill: 'rgba(13, 17, 25, 0.88)',
  veinStroke: 'rgba(225, 36, 58, 0.42)',
  specular: 'rgba(241, 245, 249, 0.72)',
  eyeCore: '#FF334E',
  eyeGlow: 'rgba(255, 51, 78, 0.48)',
  limbBase: '#0E131B',
  limbTip: '#DC223A',
  limbWetSheen: 'rgba(226, 232, 240, 0.48)',
  slimeStrand: 'rgba(210, 48, 72, 0.44)',
  anchorDot: 'rgba(244, 52, 76, 0.88)',
  anchorRing: 'rgba(220, 34, 58, 0.28)',
  strikeBase: '#121824',
  strikeTip: '#F02944',
  strikeStrand: 'rgba(255, 76, 98, 0.56)',
  strikeGlow: 'rgba(240, 41, 68, 0.9)',
};

// Enemy: Glossy dark chitin-slate mucoid parasite with sickly toxic acid-bile veins & glowing acid-lime whip tips
const ENEMY_PALETTE: OrganismPalette = {
  bodyInner: '#243528',
  bodyBase: '#121B15',
  bodyRim: '#070C09',
  bodyStroke: 'rgba(163, 230, 53, 0.44)',
  webFill: 'rgba(14, 22, 17, 0.88)',
  veinStroke: 'rgba(163, 230, 53, 0.42)',
  specular: 'rgba(236, 252, 203, 0.58)',
  eyeCore: '#A3E635',
  eyeGlow: 'rgba(163, 230, 53, 0.46)',
  limbBase: '#101813',
  limbTip: '#84CC16',
  limbWetSheen: 'rgba(217, 249, 157, 0.4)',
  slimeStrand: 'rgba(132, 204, 22, 0.45)',
  anchorDot: 'rgba(163, 230, 53, 0.86)',
  anchorRing: 'rgba(132, 204, 22, 0.28)',
  strikeBase: '#152019',
  strikeTip: '#A3E635',
  strikeStrand: 'rgba(190, 242, 100, 0.58)',
  strikeGlow: 'rgba(163, 230, 53, 0.9)',
};

// Cyclic angular order of the 8 bilateral limbs around the core for concave wet webbing
const CYCLIC_LIMB_ORDER: readonly number[] = [0, 1, 2, 3, 7, 6, 5, 4];

export type NeurophageRendererCache = {
  playerContour: Vec2[];
  enemyContour: Vec2[];
  arenaCanvas: HTMLCanvasElement | null;
  arenaKey: string;
  gradientCtx: CanvasRenderingContext2D | null;
  playerBodyGrad: CanvasGradient | null;
  enemyBodyGrad: CanvasGradient | null;
  socketScratch: Vec2;
  webSockets: Vec2[];
};

export function createRendererCache(): NeurophageRendererCache {
  const webSockets: Vec2[] = [];
  for (let i = 0; i < 8; i += 1) {
    webSockets.push({ x: 0, y: 0 });
  }
  return {
    playerContour: [],
    enemyContour: [],
    arenaCanvas: null,
    arenaKey: '',
    gradientCtx: null,
    playerBodyGrad: null,
    enemyBodyGrad: null,
    socketScratch: { x: 0, y: 0 },
    webSockets,
  };
}

function ensureBodyGradients(
  ctx: CanvasRenderingContext2D,
  cache: NeurophageRendererCache
): void {
  if (cache.gradientCtx === ctx && cache.playerBodyGrad && cache.enemyBodyGrad) {
    return;
  }
  const pGrad = ctx.createRadialGradient(-2.4, -2.4, 1.2, 0, 0, 12.5);
  pGrad.addColorStop(0, PLAYER_PALETTE.bodyInner);
  pGrad.addColorStop(0.62, PLAYER_PALETTE.bodyBase);
  pGrad.addColorStop(1, PLAYER_PALETTE.bodyRim);

  const eGrad = ctx.createRadialGradient(-2.4, -2.4, 1.2, 0, 0, 12.5);
  eGrad.addColorStop(0, ENEMY_PALETTE.bodyInner);
  eGrad.addColorStop(0.62, ENEMY_PALETTE.bodyBase);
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
  ctx.fillStyle = '#0A0D13';
  ctx.fillRect(0, 0, w, h);

  // Specimen petri-slab surface lifted slightly so dark wet parasites & slime tracks pop crisply
  const grad = ctx.createRadialGradient(
    w * 0.5,
    h * 0.5,
    18,
    w * 0.5,
    h * 0.5,
    Math.max(w, h) * 0.64
  );
  grad.addColorStop(0, '#232B3A');
  grad.addColorStop(0.64, '#181E2B');
  grad.addColorStop(1, '#101520');

  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(m, m, w - m * 2, h - m * 2, 22);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(m, m, w - m * 2, h - m * 2, 22);
  ctx.clip();

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.068)';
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

function drawSlimeResidues(ctx: CanvasRenderingContext2D, world: NeurophageWorld): void {
  const trail = world.slimeTrail;
  for (let i = 0; i < trail.length; i += 1) {
    const s = trail[i];
    if (!s.active) {
      continue;
    }
    const u = clamp(s.age / Math.max(0.01, s.maxAge), 0, 1);
    const fade = (1 - u) * (1 - u);
    const rx = s.radius * s.stretch * (1 - u * 0.35);
    const ry = s.radius * (1 - u * 0.42);
    if (ry < 0.45) {
      continue;
    }

    ctx.fillStyle =
      s.side === 'player'
        ? `rgba(128, 16, 36, ${fade * 0.42})`
        : `rgba(98, 154, 24, ${fade * 0.38})`;
    ctx.beginPath();
    ctx.ellipse(s.x, s.y, rx, ry, s.angle, 0, Math.PI * 2);
    ctx.fill();

    // Wet specular pinpoint glint on fresh mucus smears
    if (fade > 0.25) {
      ctx.fillStyle = `rgba(241, 245, 249, ${fade * 0.32})`;
      ctx.beginPath();
      ctx.arc(s.x - rx * 0.22, s.y - ry * 0.22, Math.max(0.45, ry * 0.3), 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawSurfaceRipples(ctx: CanvasRenderingContext2D, world: NeurophageWorld): void {
  if (world.player.alive && world.player.intent.kind === 'move') {
    const t = world.player.intent.target;
    const pulse = 0.5 + 0.5 * Math.sin(world.time * 5.8);
    ctx.strokeStyle = `rgba(226, 232, 240, ${0.22 + pulse * 0.16})`;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(t.x, t.y, 4.0 + pulse * 1.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(226, 232, 240, 0.42)';
    ctx.beginPath();
    ctx.arc(t.x, t.y, 1.7, 0, Math.PI * 2);
    ctx.fill();
  }

  const ripples = world.ripples;
  for (let i = 0; i < ripples.length; i += 1) {
    const r = ripples[i];
    const u = clamp(r.age / Math.max(0.01, r.maxAge), 0, 1);
    const alpha = (1 - u) * (1 - u);
    if (r.kind === 'move') {
      ctx.strokeStyle = `rgba(226, 232, 240, ${alpha * 0.44})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 5 + u * 22, 0, Math.PI * 2);
      ctx.stroke();
    } else if (r.kind === 'target') {
      const radius = 32 - u * 11;
      ctx.save();
      ctx.strokeStyle = `rgba(240, 41, 68, ${alpha * 0.8})`;
      ctx.lineWidth = 1.55;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (r.kind === 'venom') {
      ctx.strokeStyle = `rgba(240, 41, 68, ${alpha * 0.84})`;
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
    const alpha = (1 - u) * 0.84;
    const r = Math.max(0.6, d.radius * (1 - u * 0.65));
    if (d.tone === 'venom') {
      ctx.fillStyle = `rgba(240, 41, 68, ${alpha})`;
    } else if (d.tone === 'player') {
      ctx.fillStyle = `rgba(186, 34, 58, ${alpha})`;
    } else {
      ctx.fillStyle = `rgba(148, 224, 42, ${alpha})`;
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
  const baseR = computeEffectiveBodyRadius(org) + 18;
  if (org.venom.ready) {
    const breathe = Math.sin(time * 3.4 + (org.side === 'player' ? 0 : 1.7)) * 0.9;
    const r = baseR + breathe;
    ctx.strokeStyle =
      org.side === 'player'
        ? 'rgba(235, 38, 62, 0.5)'
        : 'rgba(163, 230, 53, 0.44)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle =
      org.side === 'player'
        ? 'rgba(235, 38, 62, 0.42)'
        : 'rgba(163, 230, 53, 0.36)';
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    for (let i = 0; i < 4; i += 1) {
      const a = org.angle + i * Math.PI * 0.5;
      const cosA = Math.cos(a);
      const sinA = Math.sin(a);
      ctx.moveTo(cx + cosA * (r + 1.4), cy + sinA * (r + 1.4));
      ctx.lineTo(cx + cosA * (r + 4.0), cy + sinA * (r + 4.0));
    }
    ctx.stroke();
  } else {
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 0.9;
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
  sockets: readonly Vec2[]
): void {
  const limbs = org.limbs;
  ctx.strokeStyle = 'rgba(3, 5, 10, 0.44)';
  ctx.lineCap = 'round';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  for (let i = 0; i < limbs.length; i += 1) {
    const limb = limbs[i];
    if (limb.state === 'severed') {
      continue;
    }
    const socket = sockets[i];
    const lift = limb.liftHeight;
    ctx.moveTo(socket.x + 3.2, socket.y + 6.0);
    ctx.bezierCurveTo(
      limb.midWorld.x + 4.2 + lift * 2.6,
      limb.midWorld.y + 7.2 + lift * 4.8,
      limb.whipWorld.x + 3.0 + lift * 2.2,
      limb.whipWorld.y + 5.2 + lift * 4.2,
      limb.tipWorld.x + lift * 2.6,
      limb.tipWorld.y + 1.4 + lift * 5.0
    );
  }
  ctx.stroke();
}

function drawCoreWebbing(
  ctx: CanvasRenderingContext2D,
  org: OrganismState,
  cx: number,
  cy: number,
  sockets: readonly Vec2[],
  palette: OrganismPalette
): void {
  const limbs = org.limbs;
  const n = CYCLIC_LIMB_ORDER.length;
  ctx.fillStyle = palette.webFill;
  ctx.beginPath();
  for (let i = 0; i < n; i += 1) {
    const idxA = CYCLIC_LIMB_ORDER[i];
    const idxB = CYCLIC_LIMB_ORDER[(i + 1) % n];
    const limbA = limbs[idxA];
    const limbB = limbs[idxB];
    if (!limbA || !limbB || limbA.state === 'severed' || limbB.state === 'severed') {
      continue;
    }
    const sA = sockets[idxA];
    const sB = sockets[idxB];
    // Anchor webbing slightly out along each proximal tentacle shaft
    const aX = sA.x + (limbA.midWorld.x - sA.x) * 0.28;
    const aY = sA.y + (limbA.midWorld.y - sA.y) * 0.28;
    const bX = sB.x + (limbB.midWorld.x - sB.x) * 0.28;
    const bY = sB.y + (limbB.midWorld.y - sB.y) * 0.28;
    // Concave pinch pulled inward toward the wet core
    const ctrlX = cx + ((aX + bX) * 0.5 - cx) * 0.42;
    const ctrlY = cy + ((aY + bY) * 0.5 - cy) * 0.42;

    ctx.moveTo(cx, cy);
    ctx.lineTo(aX, aY);
    ctx.quadraticCurveTo(ctrlX, ctrlY, bX, bY);
    ctx.closePath();
  }
  ctx.fill();
}

function drawSlimyTentacle(
  ctx: CanvasRenderingContext2D,
  org: OrganismState,
  limb: Appendage,
  socket: Vec2,
  palette: OrganismPalette
): void {
  if (limb.state === 'severed') {
    if (limb.detachFade > 0.02) {
      ctx.fillStyle =
        org.side === 'player'
          ? `rgba(220, 34, 58, ${limb.detachFade * 0.55})`
          : `rgba(163, 230, 53, ${limb.detachFade * 0.52})`;
      ctx.beginPath();
      ctx.arc(limb.detachPos.x, limb.detachPos.y, 2.8 * limb.detachFade, 0, Math.PI * 2);
      ctx.fill();
    }
    if (limb.regrowProgress > 0.05) {
      const budLen = 3.5 + limb.regrowProgress * 9.5;
      const a = org.angle + limb.mountAngle;
      ctx.strokeStyle = palette.limbTip;
      ctx.lineWidth = 2.0;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(socket.x, socket.y);
      ctx.lineTo(socket.x + Math.cos(a) * budLen, socket.y + Math.sin(a) * budLen);
      ctx.stroke();
    }
    return;
  }

  const lift = limb.liftHeight;
  const p1x = limb.midWorld.x;
  const p1y = limb.midWorld.y - lift * 3.8;
  const p2x = limb.whipWorld.x;
  const p2y = limb.whipWorld.y - lift * 3.0;
  const p3x = limb.tipWorld.x;
  const p3y = limb.tipWorld.y - lift * 2.0;

  const chordX = p3x - socket.x;
  const chordY = p3y - socket.y;
  const chordDist = Math.hypot(chordX, chordY);
  if (chordDist < 2.5) {
    return;
  }

  // Embed tentacle root cleanly inside the tiny parasite head
  const t0x = p1x - socket.x;
  const t0y = p1y - socket.y;
  const t0Len = Math.hypot(t0x, t0y) || 1;
  const u0x = t0x / t0Len;
  const u0y = t0y / t0Len;
  const p0x = socket.x - u0x * 4.2;
  const p0y = socket.y - u0y * 4.2;

  // Scalar tangent normals along the 4 cubic control points (zero heap allocs)
  const n0x = -u0y;
  const n0y = u0x;

  const t1x = p2x - p0x;
  const t1y = p2y - p0y;
  const t1Len = Math.hypot(t1x, t1y) || 1;
  const n1x = -t1y / t1Len;
  const n1y = t1x / t1Len;

  const t2x = p3x - p1x;
  const t2y = p3y - p1y;
  const t2Len = Math.hypot(t2x, t2y) || 1;
  const n2x = -t2y / t2Len;
  const n2y = t2x / t2Len;

  const integrityScale = 0.62 + 0.38 * limb.integrity;
  const tensionThin = 1 - limb.tension * 0.14;
  const w0 = limb.thickness * 1.24 * integrityScale;
  const w1 = limb.thickness * 0.54 * integrityScale * tensionThin;
  const w2 = limb.thickness * 0.24 * integrityScale * tensionThin;

  // 1. Snapping glistening wet mucus filament right as a leg peels off the floor
  if (limb.state === 'extending' && limb.stepProgress < 0.52) {
    const strandFade = 1 - limb.stepProgress / 0.52;
    const sx = limb.stepStartWorld.x;
    const sy = limb.stepStartWorld.y;
    const sagX = (sx + p3x) * 0.5;
    const sagY = (sy + p3y) * 0.5 + 4.2 * strandFade;
    ctx.strokeStyle = palette.slimeStrand;
    ctx.lineWidth = Math.max(0.55, 1.45 * strandFade);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(sagX, sagY, p3x, p3y);
    ctx.stroke();
  }

  // 2. Ground contact slime suction ring when anchored
  if (limb.state === 'anchored') {
    ctx.strokeStyle = palette.anchorRing;
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    ctx.arc(limb.tipWorld.x, limb.tipWorld.y, 2.8 + limb.tension * 1.1, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 3. Full dark wet mucoid cubic-Bezier S-curve tentacle ribbon
  ctx.fillStyle = palette.limbBase;
  ctx.beginPath();
  ctx.moveTo(p0x + n0x * w0, p0y + n0y * w0);
  ctx.bezierCurveTo(
    p1x + n1x * w1,
    p1y + n1y * w1,
    p2x + n2x * w2,
    p2y + n2y * w2,
    p3x,
    p3y
  );
  ctx.bezierCurveTo(
    p2x - n2x * w2,
    p2y - n2y * w2,
    p1x - n1x * w1,
    p1y - n1y * w1,
    p0x - n0x * w0,
    p0y - n0y * w0
  );
  ctx.closePath();
  ctx.fill();

  // 4. Exact De Casteljau subdivision at t=0.5 for the crimson/toxic-amber distal whip half
  const q0x = (p0x + p1x) * 0.5;
  const q0y = (p0y + p1y) * 0.5;
  const q1x = (p1x + p2x) * 0.5;
  const q1y = (p1y + p2y) * 0.5;
  const q2x = (p2x + p3x) * 0.5;
  const q2y = (p2y + p3y) * 0.5;
  const r0x = (q0x + q1x) * 0.5;
  const r0y = (q0y + q1y) * 0.5;
  const r1x = (q1x + q2x) * 0.5;
  const r1y = (q1y + q2y) * 0.5;
  const midCurveX = (r0x + r1x) * 0.5;
  const midCurveY = (r0y + r1y) * 0.5;

  const tsx = r1x - r0x;
  const tsy = r1y - r0y;
  const tsLen = Math.hypot(tsx, tsy) || 1;
  const nsx = -tsy / tsLen;
  const nsy = tsx / tsLen;

  const tqx = p3x - p2x;
  const tqy = p3y - p2y;
  const tqLen = Math.hypot(tqx, tqy) || 1;
  const nqx = -tqy / tqLen;
  const nqy = tqx / tqLen;

  const wS = limb.thickness * 0.42 * integrityScale * tensionThin;
  const wR1 = limb.thickness * 0.28 * integrityScale * tensionThin;
  const wQ2 = limb.thickness * 0.14 * integrityScale * tensionThin;

  ctx.fillStyle = palette.limbTip;
  ctx.beginPath();
  ctx.moveTo(midCurveX + nsx * wS, midCurveY + nsy * wS);
  ctx.bezierCurveTo(
    r1x + n2x * wR1,
    r1y + n2y * wR1,
    q2x + nqx * wQ2,
    q2y + nqy * wQ2,
    p3x,
    p3y
  );
  ctx.bezierCurveTo(
    q2x - nqx * wQ2,
    q2y - nqy * wQ2,
    r1x - n2x * wR1,
    r1y - n2y * wR1,
    midCurveX - nsx * wS,
    midCurveY - nsy * wS
  );
  ctx.closePath();
  ctx.fill();

  // 5. Glistening wet slime specular ridge along the proximal-to-mid arch
  ctx.strokeStyle = palette.limbWetSheen;
  ctx.lineWidth = Math.max(0.75, w1 * 0.34);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(socket.x + n0x * w0 * 0.22, socket.y + n0y * w0 * 0.22);
  ctx.bezierCurveTo(
    q0x + n1x * w1 * 0.28,
    q0y + n1y * w1 * 0.28,
    r0x + nsx * wS * 0.28,
    r0y + nsy * wS * 0.28,
    midCurveX,
    midCurveY
  );
  ctx.stroke();

  // Clinging glistening mucus droplet bead near the flex inflection point
  ctx.fillStyle = palette.limbTip;
  ctx.beginPath();
  ctx.arc(midCurveX + nsx * (wS * 0.95), midCurveY + nsy * (wS * 0.95), Math.max(0.85, wS * 0.62), 0, Math.PI * 2);
  ctx.fill();

  // 6. Sticky glistening claw droplet at planted tip
  if (limb.state === 'anchored') {
    ctx.fillStyle = palette.anchorDot;
    ctx.beginPath();
    ctx.arc(p3x, p3y, 1.35 * integrityScale, 0, Math.PI * 2);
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
    const perpX = -sinA;
    const perpY = cosA;
    const startR = computeEffectiveBodyRadius(org) * 0.6;
    const tipLen = startR + 10 + progress * 20;
    const coil = Math.sin(time * 38) * 3.5 * progress;
    ctx.strokeStyle = org.venom.ready
      ? `rgba(255, 48, 72, ${0.42 + progress * 0.54})`
      : palette.strikeGlow;
    ctx.lineWidth = 1.9 + progress * 1.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + cosA * startR, cy + sinA * startR);
    ctx.quadraticCurveTo(
      cx + cosA * (startR + tipLen * 0.45) + perpX * coil,
      cy + sinA * (startR + tipLen * 0.45) + perpY * coil,
      cx + cosA * tipLen,
      cy + sinA * tipLen
    );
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

  const baseR = computeEffectiveBodyRadius(org) * 0.5;
  const sx = cx + cosA * baseR;
  const sy = cy + sinA * baseR;
  const length = atk.reach * ext;
  const tx = cx + cosA * length;
  const ty = cy + sinA * length;

  const alpha = atk.phase === 'recovering' ? clamp(ext / 0.65, 0.15, 0.85) : 0.98;
  ctx.globalAlpha = alpha;

  const phaseSeed = org.side === 'player' ? 0 : 2.2;
  const wave1 = Math.sin(time * 38 + phaseSeed) * 10.5 * (1 - ext * 0.25);
  const wave2 = Math.sin(time * 38 - 1.8 + phaseSeed) * 8.5 * (1 - ext * 0.25);
  const c1x = sx + (tx - sx) * 0.34 + perpX * wave1;
  const c1y = sy + (ty - sy) * 0.34 + perpY * wave1;
  const c2x = sx + (tx - sx) * 0.68 - perpX * wave2;
  const c2y = sy + (ty - sy) * 0.68 - perpY * wave2;

  if (atk.expression === 'tendril') {
    // Writhing cubic-Bezier mucoid whip lash + secondary twisting slime filament
    ctx.fillStyle = palette.strikeBase;
    ctx.beginPath();
    ctx.moveTo(sx + perpX * 4.0, sy + perpY * 4.0);
    ctx.bezierCurveTo(c1x + perpX * 2.2, c1y + perpY * 2.2, c2x + perpX * 1.1, c2y + perpY * 1.1, tx, ty);
    ctx.bezierCurveTo(c2x - perpX * 1.1, c2y - perpY * 1.1, c1x - perpX * 2.2, c1y - perpY * 2.2, sx - perpX * 4.0, sy - perpY * 4.0);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = atk.venomInfused ? '#FF2E4C' : palette.strikeTip;
    ctx.lineWidth = atk.venomInfused ? 2.1 : 1.65;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.bezierCurveTo(c1x, c1y, c2x, c2y, tx, ty);
    ctx.stroke();

    // Secondary coiling slime strand
    ctx.strokeStyle = palette.strikeStrand;
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.bezierCurveTo(
      c1x - perpX * wave1 * 0.75,
      c1y - perpY * wave1 * 0.75,
      c2x + perpX * wave2 * 0.85,
      c2y + perpY * wave2 * 0.85,
      tx,
      ty
    );
    ctx.stroke();
  } else if (atk.expression === 'pierce') {
    const baseHalf = 4.8;
    const midX = sx + cosA * (length - baseR) * 0.54;
    const midY = sy + sinA * (length - baseR) * 0.54;

    ctx.fillStyle = palette.strikeBase;
    ctx.beginPath();
    ctx.moveTo(sx + perpX * baseHalf, sy + perpY * baseHalf);
    ctx.lineTo(midX + perpX * 2.4, midY + perpY * 2.4);
    ctx.lineTo(tx, ty);
    ctx.lineTo(midX - perpX * 2.4, midY - perpY * 2.4);
    ctx.lineTo(sx - perpX * baseHalf, sy - perpY * baseHalf);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = atk.venomInfused ? '#FF2E4C' : palette.strikeTip;
    ctx.lineWidth = 1.65;
    ctx.stroke();

    // Writhing wet filament coiled around piercing stinger
    ctx.strokeStyle = palette.strikeStrand;
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.bezierCurveTo(c1x, c1y, c2x, c2y, tx, ty);
    ctx.stroke();
  } else {
    const crestDist = Math.min(length, baseR + 30 * ext);
    const cxTip = cx + cosA * crestDist;
    const cyTip = cy + sinA * crestDist;
    ctx.fillStyle = palette.strikeBase;
    ctx.beginPath();
    ctx.moveTo(sx + perpX * 8.2, sy + perpY * 8.2);
    ctx.quadraticCurveTo(
      cx + cosA * (crestDist * 0.76) + perpX * 5.8,
      cy + sinA * (crestDist * 0.76) + perpY * 5.8,
      cxTip,
      cyTip
    );
    ctx.quadraticCurveTo(
      cx + cosA * (crestDist * 0.76) - perpX * 5.8,
      cy + sinA * (crestDist * 0.76) - perpY * 5.8,
      sx - perpX * 8.2,
      sy - perpY * 8.2
    );
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = atk.venomInfused ? '#FF2E4C' : palette.strikeTip;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  if (atk.venomInfused) {
    ctx.fillStyle = '#FF2E4C';
    ctx.beginPath();
    ctx.arc(tx, ty, 3.1, 0, Math.PI * 2);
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

  // Precompute all 8 limb sockets once into cache.webSockets (zero allocations)
  const limbs = org.limbs;
  const sockets = cache.webSockets;
  for (let i = 0; i < limbs.length; i += 1) {
    computeLimbSocketWorldInto(cx, cy, heading, org.bodyRadius, limbs[i], sockets[i]);
  }

  ctx.save();
  if (!org.alive) {
    ctx.globalAlpha = clamp(1 - org.dissolveProgress, 0, 1);
  }

  drawDiegeticVenomRing(ctx, org, cx, cy, world.time);

  // Pass 1: Floating 2.5D shadows for compact core + all 8 S-curved tentacles
  ctx.fillStyle = 'rgba(3, 5, 10, 0.46)';
  ctx.beginPath();
  ctx.ellipse(cx + 3.2, cy + 6.0, effR * 1.06, effR * 0.88, heading, 0, Math.PI * 2);
  ctx.fill();
  drawBatchedLegShadows(ctx, org, sockets);

  // Pass 2: 8 supple S-curved mucoid whip-tentacles
  for (let i = 0; i < limbs.length; i += 1) {
    drawSlimyTentacle(ctx, org, limbs[i], sockets[i], palette);
  }

  // Pass 3: Stretched wet concave webbing fusing tentacle roots into the tiny head
  drawCoreWebbing(ctx, org, cx, cy, sockets, palette);

  // Pass 4: Writhing predatory attack lash
  drawOrganismAttack(ctx, org, cx, cy, palette, world.time);

  // Pass 5: Tiny glossy pulsating mucoid parasite head/core
  const contour = buildOrganismContour(org, cx, cy, heading, world.time, contourBuffer);
  traceSmoothClosedLoop(ctx, contour);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = (isPlayer ? cache.playerBodyGrad : cache.enemyBodyGrad) ?? palette.bodyBase;
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle =
    org.deformation.hitFlash > 0.1
      ? `rgba(248, 250, 252, ${0.48 + org.deformation.hitFlash * 0.52})`
      : palette.bodyStroke;
  ctx.lineWidth = 1.1;
  ctx.stroke();

  // Internal pulsing organic parasite veins (intensify dramatically when poisoned)
  ctx.save();
  traceSmoothClosedLoop(ctx, contour);
  ctx.clip();
  const veinPulse = 0.5 + 0.5 * Math.sin(world.time * (org.venom.poisonActive ? 9.5 : 4.2));
  ctx.strokeStyle = org.venom.poisonActive
    ? `rgba(240, 41, 68, ${(0.45 + veinPulse * 0.35) * org.venom.poisonIntensity})`
    : palette.veinStroke;
  ctx.lineWidth = org.venom.poisonActive ? 1.55 : 1.0;
  for (let k = 0; k < 3; k += 1) {
    const a = heading + k * 2.09 + Math.sin(world.time * 2.6 + k) * 0.25;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.quadraticCurveTo(
      cx + Math.cos(a + 0.35) * effR * 0.52,
      cy + Math.sin(a + 0.35) * effR * 0.52,
      cx + Math.cos(a) * effR * 0.98,
      cy + Math.sin(a) * effR * 0.98
    );
    ctx.stroke();
  }
  ctx.restore();

  // Eerie 3-eye predatory parasite cluster (1 central slit-orb + 2 tiny flanking ocelli)
  const vitalityFrac = clamp(org.vitality / org.maxVitality, 0, 1);
  const cosH = Math.cos(heading);
  const sinH = Math.sin(heading);
  const eyeX = cx + cosH * effR * 0.28;
  const eyeY = cy + sinH * effR * 0.28;
  const eyeR = (2.1 + 1.3 * vitalityFrac) * (1 + Math.sin(org.deformation.pulsePhase) * 0.08);

  ctx.fillStyle = palette.eyeGlow;
  ctx.beginPath();
  ctx.arc(eyeX, eyeY, eyeR * 1.85, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = palette.eyeCore;
  ctx.beginPath();
  ctx.ellipse(eyeX, eyeY, eyeR * 1.2, eyeR * 0.72, heading, 0, Math.PI * 2);
  ctx.fill();

  // Two micro flanking ocelli
  const sideOffsetAngle = 0.68;
  const sideDist = effR * 0.52;
  const ocellusR = Math.max(0.8, eyeR * 0.42);
  const lx = cx + Math.cos(heading - sideOffsetAngle) * sideDist;
  const ly = cy + Math.sin(heading - sideOffsetAngle) * sideDist;
  const rx = cx + Math.cos(heading + sideOffsetAngle) * sideDist;
  const ry = cy + Math.sin(heading + sideOffsetAngle) * sideDist;
  ctx.beginPath();
  ctx.arc(lx, ly, ocellusR, 0, Math.PI * 2);
  ctx.arc(rx, ry, ocellusR, 0, Math.PI * 2);
  ctx.fill();

  // Pulsing translucent wet mucus blisters along the rear-lateral parasite crown
  const blisterPulse = 0.82 + 0.26 * Math.sin(world.time * 5.2 + org.deformation.pulsePhase);
  ctx.fillStyle = palette.eyeGlow;
  const b1a = heading + 2.35;
  const b2a = heading - 2.35;
  const b3a = heading + Math.PI;
  ctx.beginPath();
  ctx.arc(cx + Math.cos(b1a) * effR * 0.64, cy + Math.sin(b1a) * effR * 0.64, 1.9 * blisterPulse, 0, Math.PI * 2);
  ctx.arc(cx + Math.cos(b2a) * effR * 0.64, cy + Math.sin(b2a) * effR * 0.64, 1.75 * (1.85 - blisterPulse), 0, Math.PI * 2);
  ctx.arc(cx + Math.cos(b3a) * effR * 0.72, cy + Math.sin(b3a) * effR * 0.72, 2.05 * blisterPulse, 0, Math.PI * 2);
  ctx.fill();

  // Double wet mucoid specular sheen on tiny glossy head
  const specAngle = heading - 0.75;
  ctx.strokeStyle = palette.specular;
  ctx.lineWidth = 1.45;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx - 1.0, cy - 1.0, effR * 0.56, specAngle - 0.52, specAngle + 0.36);
  ctx.stroke();

  ctx.fillStyle = palette.specular;
  ctx.beginPath();
  ctx.arc(
    cx + Math.cos(heading + 2.1) * effR * 0.42,
    cy + Math.sin(heading + 2.1) * effR * 0.42,
    1.05,
    0,
    Math.PI * 2
  );
  ctx.fill();

  if (org.deformation.hitFlash > 0.05) {
    traceSmoothClosedLoop(ctx, contour);
    ctx.fillStyle = `rgba(255, 255, 255, ${org.deformation.hitFlash * 0.36})`;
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
  ctx.fillStyle = `rgba(10, 13, 19, ${fade * 0.56})`;
  ctx.fillRect(0, 0, world.arenaWidth, world.arenaHeight);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const isVictory = world.phase === 'victory';
  ctx.fillStyle = isVictory
    ? `rgba(236, 241, 248, ${fade * 0.96})`
    : `rgba(240, 48, 72, ${fade * 0.95})`;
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
  ctx.fillStyle = '#0A0D13';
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
  drawSlimeResidues(ctx, world);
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
