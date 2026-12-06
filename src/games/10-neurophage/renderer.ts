import { clamp, computeArenaTransform, lerp, lerpAngle } from './arena';
import {
  buildInnerFoldContour,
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
  bodyHighlight: string;
  bodyBase: string;
  bodyRim: string;
  bodyEdge: string;
  foldDark: string;
  foldRaised: string;
  limbObsidian: string;
  limbCrease: string;
  rootWeld: string;
  organCore: string;
  organMid: string;
  veinRgb: string;
  cleftInner: string;
  wetSheen: string;
  mucusStrand: string;
};

// Player: Obsidian-black parasitic tissue with deep internal crimson vasculature & organs
const PLAYER_PALETTE: OrganismPalette = {
  bodyHighlight: '#222631',
  bodyBase: '#0E1118',
  bodyRim: '#06070A',
  bodyEdge: 'rgba(3, 4, 7, 0.84)',
  foldDark: '#050609',
  foldRaised: '#1B1F29',
  limbObsidian: '#0E1118',
  limbCrease: '#040508',
  rootWeld: 'rgba(12, 15, 22, 0.96)',
  organCore: 'rgba(186, 22, 44, 0.84)',
  organMid: 'rgba(130, 16, 32, 0.44)',
  veinRgb: '198, 28, 48',
  cleftInner: 'rgba(165, 18, 38, 0.74)',
  wetSheen: 'rgba(196, 206, 222, 0.26)',
  mucusStrand: 'rgba(92, 16, 30, 0.48)',
};

// Enemy: Obsidian-slate parasitic tissue with toxic internal acid-green vasculature & organs
const ENEMY_PALETTE: OrganismPalette = {
  bodyHighlight: '#1D2920',
  bodyBase: '#0C140E',
  bodyRim: '#050806',
  bodyEdge: 'rgba(3, 6, 4, 0.84)',
  foldDark: '#040705',
  foldRaised: '#17231A',
  limbObsidian: '#0C140E',
  limbCrease: '#040605',
  rootWeld: 'rgba(11, 18, 13, 0.96)',
  organCore: 'rgba(118, 178, 24, 0.82)',
  organMid: 'rgba(72, 118, 16, 0.42)',
  veinRgb: '132, 196, 28',
  cleftInner: 'rgba(108, 168, 22, 0.72)',
  wetSheen: 'rgba(190, 210, 180, 0.24)',
  mucusStrand: 'rgba(66, 98, 18, 0.46)',
};

// Cyclic angular order of the 8 asymmetric appendages around the body mass
const CYCLIC_LIMB_ORDER: readonly number[] = [0, 1, 2, 3, 7, 6, 5, 4];
const TENTACLE_STATIONS = 10;
const MAX_LIMBS = 8;

export type NeurophageRendererCache = {
  playerContour: Vec2[];
  enemyContour: Vec2[];
  innerFoldA: Vec2[];
  innerFoldB: Vec2[];
  arenaCanvas: HTMLCanvasElement | null;
  arenaKey: string;
  gradientCtx: CanvasRenderingContext2D | null;
  playerBodyGrad: CanvasGradient | null;
  enemyBodyGrad: CanvasGradient | null;
  playerOrganGrad: CanvasGradient | null;
  enemyOrganGrad: CanvasGradient | null;
  socketScratch: Vec2;
  webSockets: Vec2[];
  spineX: Float32Array;
  spineY: Float32Array;
  normX: Float32Array;
  normY: Float32Array;
  halfWL: Float32Array;
  halfWR: Float32Array;
  limbActive: Uint8Array;
};

export function createRendererCache(): NeurophageRendererCache {
  const webSockets: Vec2[] = [];
  for (let i = 0; i < MAX_LIMBS; i += 1) {
    webSockets.push({ x: 0, y: 0 });
  }
  const totalStations = MAX_LIMBS * TENTACLE_STATIONS;
  return {
    playerContour: [],
    enemyContour: [],
    innerFoldA: [],
    innerFoldB: [],
    arenaCanvas: null,
    arenaKey: '',
    gradientCtx: null,
    playerBodyGrad: null,
    enemyBodyGrad: null,
    playerOrganGrad: null,
    enemyOrganGrad: null,
    socketScratch: { x: 0, y: 0 },
    webSockets,
    spineX: new Float32Array(totalStations),
    spineY: new Float32Array(totalStations),
    normX: new Float32Array(totalStations),
    normY: new Float32Array(totalStations),
    halfWL: new Float32Array(totalStations),
    halfWR: new Float32Array(totalStations),
    limbActive: new Uint8Array(MAX_LIMBS),
  };
}

function ensureBodyGradients(
  ctx: CanvasRenderingContext2D,
  cache: NeurophageRendererCache
): void {
  if (
    cache.gradientCtx === ctx &&
    cache.playerBodyGrad &&
    cache.enemyBodyGrad &&
    cache.playerOrganGrad &&
    cache.enemyOrganGrad
  ) {
    return;
  }

  const pGrad = ctx.createRadialGradient(-2.8, -2.8, 1.4, 0, 0, 16.0);
  pGrad.addColorStop(0, PLAYER_PALETTE.bodyHighlight);
  pGrad.addColorStop(0.58, PLAYER_PALETTE.bodyBase);
  pGrad.addColorStop(1, PLAYER_PALETTE.bodyRim);

  const eGrad = ctx.createRadialGradient(-2.8, -2.8, 1.4, 0, 0, 16.0);
  eGrad.addColorStop(0, ENEMY_PALETTE.bodyHighlight);
  eGrad.addColorStop(0.58, ENEMY_PALETTE.bodyBase);
  eGrad.addColorStop(1, ENEMY_PALETTE.bodyRim);

  const pOrgGrad = ctx.createRadialGradient(0, 0, 0.6, 0, 0, 9.5);
  pOrgGrad.addColorStop(0, PLAYER_PALETTE.organCore);
  pOrgGrad.addColorStop(0.55, PLAYER_PALETTE.organMid);
  pOrgGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');

  const eOrgGrad = ctx.createRadialGradient(0, 0, 0.6, 0, 0, 9.5);
  eOrgGrad.addColorStop(0, ENEMY_PALETTE.organCore);
  eOrgGrad.addColorStop(0.55, ENEMY_PALETTE.organMid);
  eOrgGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');

  cache.gradientCtx = ctx;
  cache.playerBodyGrad = pGrad;
  cache.enemyBodyGrad = eGrad;
  cache.playerOrganGrad = pOrgGrad;
  cache.enemyOrganGrad = eOrgGrad;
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
    const rx = s.radius * s.stretch * (1 - u * 0.35) * 0.9;
    const ry = s.radius * (1 - u * 0.42) * 0.78;
    if (ry < 0.45) {
      continue;
    }

    ctx.fillStyle =
      s.side === 'player'
        ? `rgba(24, 12, 18, ${fade * 0.42})`
        : `rgba(18, 28, 14, ${fade * 0.4})`;
    ctx.beginPath();
    ctx.ellipse(s.x, s.y, rx, ry, s.angle, 0, Math.PI * 2);
    ctx.fill();

    if (fade > 0.35) {
      ctx.fillStyle =
        s.side === 'player'
          ? `rgba(110, 20, 34, ${fade * 0.14})`
          : `rgba(82, 128, 20, ${fade * 0.13})`;
      ctx.beginPath();
      ctx.ellipse(s.x - rx * 0.12, s.y - ry * 0.12, rx * 0.46, ry * 0.42, s.angle + 0.3, 0, Math.PI * 2);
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
      ctx.strokeStyle = `rgba(210, 32, 52, ${alpha * 0.78})`;
      ctx.lineWidth = 1.55;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (r.kind === 'venom') {
      ctx.strokeStyle = `rgba(196, 28, 48, ${alpha * 0.78})`;
      ctx.lineWidth = 1.65;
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
    const r = Math.max(0.55, d.radius * (1 - u * 0.62));
    const spd = Math.hypot(d.vx, d.vy);
    const stretch = 1 + clamp(spd / 75, 0, 1.35);
    const ang = spd > 1e-3 ? Math.atan2(d.vy, d.vx) : 0;

    if (d.tone === 'venom') {
      ctx.fillStyle = `rgba(176, 24, 42, ${alpha})`;
    } else if (d.tone === 'player') {
      ctx.fillStyle = `rgba(132, 18, 34, ${alpha})`;
    } else {
      ctx.fillStyle = `rgba(104, 158, 22, ${alpha})`;
    }
    ctx.beginPath();
    ctx.ellipse(d.x, d.y, r * stretch, r * 0.72, ang, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawBatchedLegShadows(
  ctx: CanvasRenderingContext2D,
  org: OrganismState,
  sockets: readonly Vec2[]
): void {
  const limbs = org.limbs;
  ctx.strokeStyle = 'rgba(2, 4, 7, 0.42)';
  ctx.lineCap = 'round';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  for (let i = 0; i < limbs.length; i += 1) {
    const limb = limbs[i];
    if (limb.state === 'severed') {
      continue;
    }
    const socket = sockets[i];
    const lift = limb.liftHeight;
    ctx.moveTo(socket.x + 2.8, socket.y + 5.2);
    ctx.bezierCurveTo(
      limb.midWorld.x + 3.8 + lift * 2.6,
      limb.midWorld.y + 6.4 + lift * 4.5,
      limb.whipWorld.x + 2.8 + lift * 2.2,
      limb.whipWorld.y + 4.8 + lift * 3.8,
      limb.tipWorld.x + lift * 2.2,
      limb.tipWorld.y + 1.4 + lift * 4.2
    );
  }
  ctx.stroke();
}

function drawBatchedAnchoredSmudges(
  ctx: CanvasRenderingContext2D,
  org: OrganismState,
  sockets: readonly Vec2[]
): void {
  const limbs = org.limbs;
  let hasAny = false;
  ctx.fillStyle = 'rgba(4, 6, 9, 0.34)';
  ctx.beginPath();
  for (let i = 0; i < limbs.length; i += 1) {
    const limb = limbs[i];
    if (limb.state !== 'anchored' || limb.coilWeight >= 0.15) {
      continue;
    }
    const socket = sockets[i];
    const p3x = limb.tipWorld.x;
    const p3y = limb.tipWorld.y;
    const chordX = p3x - socket.x;
    const chordY = p3y - socket.y;
    if (chordX * chordX + chordY * chordY < 6.25) {
      continue;
    }
    hasAny = true;
    const ang = Math.atan2(chordY, chordX);
    ctx.moveTo(p3x + Math.cos(ang) * 2.2, p3y + Math.sin(ang) * 2.2);
    ctx.ellipse(p3x, p3y, 2.2, 1.4, ang, 0, Math.PI * 2);
  }
  if (hasAny) {
    ctx.fill();
  }
}

function drawOrganicRootWelds(
  ctx: CanvasRenderingContext2D,
  org: OrganismState,
  cx: number,
  cy: number,
  sockets: readonly Vec2[],
  palette: OrganismPalette
): void {
  const limbs = org.limbs;
  const n = CYCLIC_LIMB_ORDER.length;
  ctx.fillStyle = palette.rootWeld;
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
    const aX = sA.x + (limbA.midWorld.x - sA.x) * 0.26;
    const aY = sA.y + (limbA.midWorld.y - sA.y) * 0.26;
    const bX = sB.x + (limbB.midWorld.x - sB.x) * 0.26;
    const bY = sB.y + (limbB.midWorld.y - sB.y) * 0.26;
    const ctrlX = cx + ((aX + bX) * 0.5 - cx) * 0.36;
    const ctrlY = cy + ((aY + bY) * 0.5 - cy) * 0.36;

    ctx.moveTo(cx, cy);
    ctx.lineTo(aX, aY);
    ctx.quadraticCurveTo(ctrlX, ctrlY, bX, bY);
    ctx.closePath();
  }
  ctx.fill();
}

function drawVariableWidthRibbonFromCache(
  ctx: CanvasRenderingContext2D,
  cache: NeurophageRendererCache,
  offset: number,
  stations: number,
  fillStyle: string
): void {
  const sx = cache.spineX;
  const sy = cache.spineY;
  const nx = cache.normX;
  const ny = cache.normY;
  const wL = cache.halfWL;
  const wR = cache.halfWR;

  ctx.fillStyle = fillStyle;
  ctx.beginPath();
  ctx.moveTo(sx[offset] + nx[offset] * wL[offset], sy[offset] + ny[offset] * wL[offset]);
  for (let k = 1; k < stations - 1; k += 1) {
    const idx = offset + k;
    ctx.lineTo(sx[idx] + nx[idx] * wL[idx], sy[idx] + ny[idx] * wL[idx]);
  }
  const endIdx = offset + stations - 1;
  ctx.lineTo(sx[endIdx], sy[endIdx]);
  for (let k = stations - 2; k >= 0; k -= 1) {
    const idx = offset + k;
    ctx.lineTo(sx[idx] - nx[idx] * wR[idx], sy[idx] - ny[idx] * wR[idx]);
  }
  ctx.closePath();
  ctx.fill();
}

function drawOrganicTentaclesBatched(
  ctx: CanvasRenderingContext2D,
  org: OrganismState,
  sockets: readonly Vec2[],
  palette: OrganismPalette,
  cache: NeurophageRendererCache
): void {
  const limbs = org.limbs;
  const sx = cache.spineX;
  const sy = cache.spineY;
  const nx = cache.normX;
  const ny = cache.normY;
  const wL = cache.halfWL;
  const wR = cache.halfWR;
  const activeFlags = cache.limbActive;

  let anyActive = false;

  for (let i = 0; i < limbs.length; i += 1) {
    const limb = limbs[i];
    const socket = sockets[i];
    activeFlags[i] = 0;

    if (limb.state === 'severed') {
      if (limb.detachFade > 0.02) {
        const f = limb.detachFade;
        ctx.fillStyle =
          org.side === 'player'
            ? `rgba(138, 18, 34, ${f * 0.58})`
            : `rgba(92, 148, 22, ${f * 0.55})`;
        const ang = org.angle + limb.mountAngle;
        ctx.beginPath();
        ctx.ellipse(limb.detachPos.x, limb.detachPos.y, 3.6 * f, 1.9 * f, ang + 0.4, 0, Math.PI * 2);
        ctx.fill();
      }
      if (limb.regrowProgress > 0.05) {
        const budLen = 3.5 + limb.regrowProgress * 10.5;
        const a = org.angle + limb.mountAngle;
        const cosA = Math.cos(a);
        const sinA = Math.sin(a);
        const px = -sinA;
        const py = cosA;
        const midX = socket.x + cosA * budLen * 0.52 + px * limb.bendBias * 1.6;
        const midY = socket.y + sinA * budLen * 0.52 + py * limb.bendBias * 1.6;
        const tipX = socket.x + cosA * budLen;
        const tipY = socket.y + sinA * budLen;

        ctx.fillStyle = palette.limbObsidian;
        ctx.beginPath();
        ctx.moveTo(socket.x + px * 2.0, socket.y + py * 2.0);
        ctx.quadraticCurveTo(midX + px * 0.9, midY + py * 0.9, tipX, tipY);
        ctx.quadraticCurveTo(midX - px * 0.9, midY - py * 0.9, socket.x - px * 2.0, socket.y - py * 2.0);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = `rgba(${palette.veinRgb}, 0.55)`;
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(socket.x, socket.y);
        ctx.quadraticCurveTo(midX, midY, tipX * 0.85 + socket.x * 0.15, tipY * 0.85 + socket.y * 0.15);
        ctx.stroke();
      }
      continue;
    }

    const lift = limb.liftHeight;
    const p1x = limb.midWorld.x;
    const p1y = limb.midWorld.y - lift * 3.4;
    const p2x = limb.whipWorld.x;
    const p2y = limb.whipWorld.y - lift * 2.8;
    const p3x = limb.tipWorld.x;
    const p3y = limb.tipWorld.y - lift * 1.8;

    const chordX = p3x - socket.x;
    const chordY = p3y - socket.y;
    const chordDist = Math.hypot(chordX, chordY);
    if (chordDist < 2.5) {
      continue;
    }

    // Subtle snapping dark mucoid filament as a limb peels from substrate
    if (limb.state === 'extending' && limb.stepProgress < 0.42) {
      const strandFade = 1 - limb.stepProgress / 0.42;
      const sx0 = limb.stepStartWorld.x;
      const sy0 = limb.stepStartWorld.y;
      const sagX = (sx0 + p3x) * 0.5;
      const sagY = (sy0 + p3y) * 0.5 + 3.6 * strandFade;
      ctx.strokeStyle = palette.mucusStrand;
      ctx.lineWidth = Math.max(0.45, 1.2 * strandFade);
      ctx.beginPath();
      ctx.moveTo(sx0, sy0);
      ctx.quadraticCurveTo(sagX, sagY, p3x, p3y);
      ctx.stroke();
    }

    const t0x = p1x - socket.x;
    const t0y = p1y - socket.y;
    const t0Len = Math.hypot(t0x, t0y) || 1;
    const u0x = t0x / t0Len;
    const u0y = t0y / t0Len;
    const p0x = socket.x - u0x * 4.8;
    const p0y = socket.y - u0y * 4.8;

    const invChord = 1 / chordDist;
    const chordDirX = chordX * invChord;
    const chordDirY = chordY * invChord;
    const chordPerpX = -chordDirY;
    const chordPerpY = chordDirX;

    const offset = i * TENTACLE_STATIONS;
    const integrityScale = 0.64 + 0.36 * limb.integrity;
    const tensionThin = 1 - limb.tension * 0.14;
    const curlAmount = limb.tipCurl;
    const absCurl = Math.abs(curlAmount);

    for (let k = 0; k < TENTACLE_STATIONS; k += 1) {
      const idx = offset + k;
      const t = k / (TENTACLE_STATIONS - 1);
      const mt = 1 - t;
      const mt2 = mt * mt;
      const t2 = t * t;
      let x = mt2 * mt * p0x + 3 * mt2 * t * p1x + 3 * mt * t2 * p2x + t2 * t * p3x;
      let y = mt2 * mt * p0y + 3 * mt2 * t * p1y + 3 * mt * t2 * p2y + t2 * t * p3y;

      if (t > 0.56 && absCurl > 0.02) {
        const cBlend = (t - 0.56) / 0.44;
        const latDisp = Math.sin(cBlend * Math.PI * 0.72) * curlAmount * 8.5 * (0.4 + 0.6 * cBlend);
        const backDisp = absCurl * cBlend * 3.8;
        x += chordPerpX * latDisp - chordDirX * backDisp;
        y += chordPerpY * latDisp - chordDirY * backDisp;
      }

      sx[idx] = x;
      sy[idx] = y;

      const rootFlare = t < 0.34 ? 1 + (1 - t / 0.34) * 0.88 : 1;
      const baseTaper = Math.pow(1 - t, 1.38);
      const pDelta = t - limb.peristalsisPhase;
      const peristalsisBulge = 1 + 0.26 * Math.exp(-pDelta * pDelta * 26) * (1 - t * 0.65);
      const baseHalfW =
        limb.thickness * 0.86 * integrityScale * tensionThin * rootFlare * baseTaper * peristalsisBulge;
      const asymL = 1 + 0.16 * Math.sin(t * 11.3 + limb.visualSeed);
      const asymR = 1 + 0.16 * Math.sin(t * 10.7 + limb.visualSeed * 3.9 + 1.4);

      if (k === TENTACLE_STATIONS - 1) {
        wL[idx] = 0;
        wR[idx] = 0;
      } else {
        wL[idx] = Math.max(0.22, baseHalfW * asymL);
        wR[idx] = Math.max(0.22, baseHalfW * asymR);
      }
    }

    for (let k = 0; k < TENTACLE_STATIONS; k += 1) {
      const idx = offset + k;
      const prevIdx = offset + (k === 0 ? 0 : k - 1);
      const nextIdx = offset + (k === TENTACLE_STATIONS - 1 ? k : k + 1);
      const dx = sx[nextIdx] - sx[prevIdx];
      const dy = sy[nextIdx] - sy[prevIdx];
      const len = Math.hypot(dx, dy);
      if (len > 1e-4) {
        nx[idx] = -dy / len;
        ny[idx] = dx / len;
      } else if (k > 0) {
        nx[idx] = nx[idx - 1];
        ny[idx] = ny[idx - 1];
      } else {
        nx[idx] = chordPerpX;
        ny[idx] = chordPerpY;
      }
    }

    activeFlags[i] = 1;
    anyActive = true;

    // Variable-width obsidian flesh body tapering to a sharp irregular tip
    drawVariableWidthRibbonFromCache(ctx, cache, offset, TENTACLE_STATIONS, palette.limbObsidian);
  }

  if (!anyActive) {
    return;
  }

  // Batched recessed muscular fold creases across all active tentacles (1 draw call)
  ctx.strokeStyle = palette.limbCrease;
  ctx.lineWidth = 0.95;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i < limbs.length; i += 1) {
    if (!activeFlags[i]) continue;
    const offset = i * TENTACLE_STATIONS;
    ctx.moveTo(sx[offset] - nx[offset] * wR[offset] * 0.38, sy[offset] - ny[offset] * wR[offset] * 0.38);
    for (let k = 1; k <= 6; k += 1) {
      const idx = offset + k;
      ctx.lineTo(sx[idx] - nx[idx] * wR[idx] * 0.38, sy[idx] - ny[idx] * wR[idx] * 0.38);
    }
  }
  ctx.stroke();

  // Batched subtle internal subcutaneous veins confined inside the thick proximal/mid flesh (k = 0..5)
  const veinRgb = org.venom.poisonActive
    ? org.side === 'player'
      ? '132, 196, 28'
      : '204, 34, 54'
    : palette.veinRgb;
  const veinAlpha = clamp(
    0.26 + 0.12 * Math.sin(org.deformation.breathPhase * 1.3) + org.feeding.intensity * 0.32,
    0.2,
    0.66
  );
  ctx.strokeStyle = `rgba(${veinRgb}, ${veinAlpha})`;
  ctx.lineWidth = 0.62 + org.feeding.intensity * 0.22;
  ctx.beginPath();
  for (let i = 0; i < limbs.length; i += 1) {
    if (!activeFlags[i]) continue;
    const limb = limbs[i];
    const offset = i * TENTACLE_STATIONS;
    for (let k = 0; k <= 5; k += 1) {
      const idx = offset + k;
      const t = k / (TENTACLE_STATIONS - 1);
      const meander = Math.sin(t * 8.5 + limb.visualSeed + limb.peristalsisPhase * 4.2) * (wL[idx] + wR[idx]) * 0.14;
      const vx = sx[idx] + nx[idx] * meander;
      const vy = sy[idx] + ny[idx] * meander;
      if (k === 0) ctx.moveTo(vx, vy);
      else ctx.lineTo(vx, vy);
    }
  }
  ctx.stroke();

  // Batched muted damp wet-tissue dorsal sheens across all active tentacles (1 draw call)
  ctx.strokeStyle = palette.wetSheen;
  ctx.lineWidth = 0.72;
  ctx.beginPath();
  for (let i = 0; i < limbs.length; i += 1) {
    if (!activeFlags[i]) continue;
    const offset = i * TENTACLE_STATIONS;
    const i1 = offset + 1;
    ctx.moveTo(sx[i1] + nx[i1] * wL[i1] * 0.28, sy[i1] + ny[i1] * wL[i1] * 0.28);
    for (let k = 2; k <= 6; k += 1) {
      const idx = offset + k;
      ctx.lineTo(sx[idx] + nx[idx] * wL[idx] * 0.28, sy[idx] + ny[idx] * wL[idx] * 0.28);
    }
  }
  ctx.stroke();
}

function drawOrganismAttack(
  ctx: CanvasRenderingContext2D,
  org: OrganismState,
  cx: number,
  cy: number,
  palette: OrganismPalette,
  time: number,
  cache: NeurophageRendererCache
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
    const startR = computeEffectiveBodyRadius(org) * 0.58;
    const tipLen = startR + 9 + progress * 19;
    const coilA = Math.sin(time * 26 + 0.5) * 4.2 * progress;
    const coilB = Math.cos(time * 21 - 0.8) * 3.8 * progress;

    ctx.strokeStyle = palette.limbObsidian;
    ctx.lineWidth = 2.6 + progress * 1.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + cosA * startR, cy + sinA * startR);
    ctx.quadraticCurveTo(
      cx + cosA * (startR + tipLen * 0.45) + perpX * coilA,
      cy + sinA * (startR + tipLen * 0.45) + perpY * coilA,
      cx + cosA * tipLen + perpX * 1.5,
      cy + sinA * tipLen + perpY * 1.5
    );
    ctx.stroke();

    ctx.strokeStyle = `rgba(${palette.veinRgb}, ${0.42 + progress * 0.45})`;
    ctx.lineWidth = 1.1 + progress * 0.6;
    ctx.beginPath();
    ctx.moveTo(cx + cosA * startR, cy + sinA * startR);
    ctx.quadraticCurveTo(
      cx + cosA * (startR + tipLen * 0.48) - perpX * coilB,
      cy + sinA * (startR + tipLen * 0.48) - perpY * coilB,
      cx + cosA * (tipLen * 0.92),
      cy + sinA * (tipLen * 0.92)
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

  const baseR = computeEffectiveBodyRadius(org) * 0.48;
  const rootX = cx + cosA * baseR;
  const rootY = cy + sinA * baseR;
  const length = atk.reach * ext;
  const tx = cx + cosA * length;
  const ty = cy + sinA * length;

  const alpha = atk.phase === 'recovering' ? clamp(ext / 0.65, 0.15, 0.85) : 0.98;
  ctx.globalAlpha = alpha;

  const phaseSeed = org.side === 'player' ? 0 : 2.2;
  const wave1 = Math.sin(time * 32 + phaseSeed) * 11.5 * (1 - ext * 0.22);
  const wave2 = Math.sin(time * 32 - 1.9 + phaseSeed) * 9.5 * (1 - ext * 0.22);
  const c1x = rootX + (tx - rootX) * 0.34 + perpX * wave1;
  const c1y = rootY + (ty - rootY) * 0.34 + perpY * wave1;
  const c2x = rootX + (tx - rootX) * 0.68 - perpX * wave2;
  const c2y = rootY + (ty - rootY) * 0.68 - perpY * wave2;

  const veinAlpha = atk.venomInfused ? 0.85 : 0.56;
  const veinStroke = `rgba(${palette.veinRgb}, ${veinAlpha})`;

  if (atk.expression === 'tendril') {
    const sx = cache.spineX;
    const sy = cache.spineY;
    const nx = cache.normX;
    const ny = cache.normY;
    const wL = cache.halfWL;
    const wR = cache.halfWR;

    for (let k = 0; k < TENTACLE_STATIONS; k += 1) {
      const t = k / (TENTACLE_STATIONS - 1);
      const mt = 1 - t;
      const mt2 = mt * mt;
      const t2 = t * t;
      let px = mt2 * mt * rootX + 3 * mt2 * t * c1x + 3 * mt * t2 * c2x + t2 * t * tx;
      let py = mt2 * mt * rootY + 3 * mt2 * t * c1y + 3 * mt * t2 * c2y + t2 * t * ty;

      if (atk.hitResolved && atk.hitPoint && t > 0.6) {
        const cb = (t - 0.6) / 0.4;
        const hook = Math.sin(cb * Math.PI) * 7.5 * (org.side === 'player' ? 1 : -1);
        px = lerp(px, atk.hitPoint.x + perpX * hook, cb * 0.72);
        py = lerp(py, atk.hitPoint.y + perpY * hook, cb * 0.72);
      }

      sx[k] = px;
      sy[k] = py;
      const baseW = 4.2 * Math.pow(1 - t, 1.35) * (1 + 0.18 * Math.sin(t * 9 - time * 14));
      wL[k] = k === TENTACLE_STATIONS - 1 ? 0 : Math.max(0.2, baseW * (1 + 0.14 * Math.sin(t * 12)));
      wR[k] = k === TENTACLE_STATIONS - 1 ? 0 : Math.max(0.2, baseW * (1 + 0.14 * Math.cos(t * 11)));
    }
    for (let k = 0; k < TENTACLE_STATIONS; k += 1) {
      const p = k === 0 ? 0 : k - 1;
      const n = k === TENTACLE_STATIONS - 1 ? k : k + 1;
      const dx = sx[n] - sx[p];
      const dy = sy[n] - sy[p];
      const l = Math.hypot(dx, dy) || 1;
      nx[k] = -dy / l;
      ny[k] = dx / l;
    }

    drawVariableWidthRibbonFromCache(ctx, cache, 0, TENTACLE_STATIONS, palette.limbObsidian);

    ctx.strokeStyle = veinStroke;
    ctx.lineWidth = atk.venomInfused ? 1.5 : 1.05;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sx[0], sy[0]);
    for (let k = 1; k < TENTACLE_STATIONS - 1; k += 1) {
      ctx.lineTo(sx[k], sy[k]);
    }
    ctx.stroke();

    ctx.strokeStyle = palette.mucusStrand;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(rootX, rootY);
    ctx.bezierCurveTo(
      c1x - perpX * wave1 * 0.65,
      c1y - perpY * wave1 * 0.65,
      c2x + perpX * wave2 * 0.75,
      c2y + perpY * wave2 * 0.75,
      sx[TENTACLE_STATIONS - 1],
      sy[TENTACLE_STATIONS - 1]
    );
    ctx.stroke();
  } else if (atk.expression === 'pierce') {
    const sx = cache.spineX;
    const sy = cache.spineY;
    const nx = cache.normX;
    const ny = cache.normY;
    const wL = cache.halfWL;
    const wR = cache.halfWR;

    for (let k = 0; k < TENTACLE_STATIONS; k += 1) {
      const t = k / (TENTACLE_STATIONS - 1);
      const sway = Math.sin(t * Math.PI * 1.6 + time * 24) * 3.8 * (1 - t);
      sx[k] = lerp(rootX, tx, t) + perpX * sway;
      sy[k] = lerp(rootY, ty, t) + perpY * sway;
      const collar = t < 0.24 ? 1 + (1 - t / 0.24) * 0.48 : 1;
      const barb = Math.abs(t - 0.72) < 0.1 ? 1.38 : 1.0;
      const baseW = 4.6 * collar * barb * Math.pow(1 - t, 1.15);
      wL[k] = k === TENTACLE_STATIONS - 1 ? 0 : Math.max(0.25, baseW * (1 + 0.12 * Math.sin(t * 14)));
      wR[k] = k === TENTACLE_STATIONS - 1 ? 0 : Math.max(0.25, baseW * (1 - 0.1 * Math.cos(t * 13)));
    }
    for (let k = 0; k < TENTACLE_STATIONS; k += 1) {
      const p = k === 0 ? 0 : k - 1;
      const n = k === TENTACLE_STATIONS - 1 ? k : k + 1;
      const dx = sx[n] - sx[p];
      const dy = sy[n] - sy[p];
      const l = Math.hypot(dx, dy) || 1;
      nx[k] = -dy / l;
      ny[k] = dx / l;
    }

    drawVariableWidthRibbonFromCache(ctx, cache, 0, TENTACLE_STATIONS, palette.limbObsidian);

    ctx.strokeStyle = veinStroke;
    ctx.lineWidth = atk.venomInfused ? 1.65 : 1.15;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sx[0], sy[0]);
    for (let k = 1; k < TENTACLE_STATIONS - 1; k += 1) {
      ctx.lineTo(sx[k], sy[k]);
    }
    ctx.stroke();

    ctx.strokeStyle = palette.mucusStrand;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(rootX, rootY);
    ctx.bezierCurveTo(c1x, c1y, c2x, c2y, tx, ty);
    ctx.stroke();
  } else {
    // Biological enveloping lunge mass: asymmetrical twin fleshy lobes parting & grasping forward
    const crestDist = Math.min(length, baseR + 30 * ext);
    const tipX = cx + cosA * crestDist;
    const tipY = cy + sinA * crestDist;

    ctx.fillStyle = palette.limbObsidian;
    ctx.beginPath();
    ctx.moveTo(rootX + perpX * 8.6, rootY + perpY * 8.6);
    ctx.bezierCurveTo(
      cx + cosA * (crestDist * 0.45) + perpX * 11.2,
      cy + sinA * (crestDist * 0.45) + perpY * 11.2,
      cx + cosA * (crestDist * 0.92) + perpX * 5.2,
      cy + sinA * (crestDist * 0.92) + perpY * 5.2,
      tipX + perpX * 1.4,
      tipY + perpY * 1.4
    );
    ctx.quadraticCurveTo(
      cx + cosA * (crestDist * 0.62),
      cy + sinA * (crestDist * 0.62),
      tipX - perpX * 2.2,
      tipY - perpY * 2.2
    );
    ctx.bezierCurveTo(
      cx + cosA * (crestDist * 0.88) - perpX * 6.4,
      cy + sinA * (crestDist * 0.88) - perpY * 6.4,
      cx + cosA * (crestDist * 0.42) - perpX * 10.4,
      cy + sinA * (crestDist * 0.42) - perpY * 10.4,
      rootX - perpX * 7.8,
      rootY - perpY * 7.8
    );
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = veinStroke;
    ctx.lineWidth = atk.venomInfused ? 1.7 : 1.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(rootX + perpX * 3.8, rootY + perpY * 3.8);
    ctx.quadraticCurveTo(
      cx + cosA * (crestDist * 0.56) + perpX * 4.5,
      cy + sinA * (crestDist * 0.56) + perpY * 4.5,
      tipX,
      tipY
    );
    ctx.moveTo(rootX - perpX * 3.4, rootY - perpY * 3.4);
    ctx.quadraticCurveTo(
      cx + cosA * (crestDist * 0.54) - perpX * 4.2,
      cy + sinA * (crestDist * 0.54) - perpY * 4.2,
      tipX - perpX * 1.6,
      tipY - perpY * 1.6
    );
    ctx.stroke();

    ctx.strokeStyle = palette.mucusStrand;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(cx + cosA * (crestDist * 0.52) + perpX * 5.2, cy + sinA * (crestDist * 0.52) + perpY * 5.2);
    ctx.quadraticCurveTo(
      cx + cosA * (crestDist * 0.45),
      cy + sinA * (crestDist * 0.45),
      cx + cosA * (crestDist * 0.52) - perpX * 5.0,
      cy + sinA * (crestDist * 0.52) - perpY * 5.0
    );
    ctx.stroke();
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

  const limbs = org.limbs;
  const sockets = cache.webSockets;
  for (let i = 0; i < limbs.length; i += 1) {
    computeLimbSocketWorldInto(cx, cy, heading, org.bodyRadius, limbs[i], sockets[i]);
  }

  const contour = buildOrganismContour(org, cx, cy, heading, world.time, contourBuffer);

  ctx.save();
  if (!org.alive) {
    ctx.globalAlpha = clamp(1 - org.dissolveProgress, 0, 1);
  }

  // Pass 1: Asymmetrical ground shadow following deformed living silhouette
  ctx.save();
  ctx.translate(3.0, 5.6);
  traceSmoothClosedLoop(ctx, contour);
  ctx.fillStyle = 'rgba(2, 4, 7, 0.46)';
  ctx.fill();
  ctx.restore();
  drawBatchedLegShadows(ctx, org, sockets);
  drawBatchedAnchoredSmudges(ctx, org, sockets);

  // Pass 2: 8 independent tapered muscular tentacles (with batched crease, vein & wet sheen passes)
  drawOrganicTentaclesBatched(ctx, org, sockets, palette, cache);

  // Pass 3: Seamless fleshy root welds connecting tentacles into body mass
  drawOrganicRootWelds(ctx, org, cx, cy, sockets, palette);

  // Pass 4: Predatory biological attack expression
  drawOrganismAttack(ctx, org, cx, cy, palette, world.time, cache);

  // Pass 5: Central asymmetrical obsidian organic mass
  traceSmoothClosedLoop(ctx, contour);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = (isPlayer ? cache.playerBodyGrad : cache.enemyBodyGrad) ?? palette.bodyBase;
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = palette.bodyEdge;
  ctx.lineWidth = 1.0;
  ctx.stroke();

  // Pass 6: Clipped internal organic folds, visceral organ nexus, branching veins, & eyeless cleft
  ctx.save();
  traceSmoothClosedLoop(ctx, contour);
  ctx.clip();

  const def = org.deformation;
  const feed = org.feeding;
  const foldA = buildInnerFoldContour(org, cx + 1.0, cy + 1.1, heading, world.time, 0.74, 0.65, cache.innerFoldA);
  traceSmoothClosedLoop(ctx, foldA);
  ctx.fillStyle = palette.foldDark;
  ctx.fill();

  const foldB = buildInnerFoldContour(org, cx - 1.1, cy - 1.0, heading, world.time, 0.56, -1.15, cache.innerFoldB);
  traceSmoothClosedLoop(ctx, foldB);
  ctx.fillStyle = palette.foldRaised;
  ctx.fill();

  // Internal visceral bioluminescent/fluid organ (encodes venom readiness + feeding activity)
  const venomCharge = org.venom.ready
    ? 1.0
    : clamp(1 - org.venom.cooldownRemaining / Math.max(0.1, org.venom.cooldownDuration), 0.22, 0.82);
  const organPulse = 0.85 + 0.18 * Math.sin(def.breathPhase * 1.15);
  const organX = cx + Math.cos(heading + 2.35) * effR * 0.16;
  const organY = cy + Math.sin(heading + 2.35) * effR * 0.16;
  const organScale = (0.48 + venomCharge * 0.34 + feed.engorgement * 0.36) * organPulse;

  ctx.save();
  ctx.translate(organX, organY);
  ctx.scale(organScale * 1.14, organScale * 0.84);
  ctx.globalAlpha *= clamp(0.45 + venomCharge * 0.42 + feed.intensity * 0.25, 0.35, 1);
  ctx.fillStyle = (isPlayer ? cache.playerOrganGrad : cache.enemyOrganGrad) ?? palette.organCore;
  ctx.beginPath();
  ctx.moveTo(8.5, 0.5);
  ctx.quadraticCurveTo(7.2, 7.6, -0.8, 8.2);
  ctx.quadraticCurveTo(-8.4, 6.2, -8.8, -1.2);
  ctx.quadraticCurveTo(-5.4, -7.8, 2.2, -7.2);
  ctx.quadraticCurveTo(8.0, -5.6, 8.5, 0.5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Branching irregular subcutaneous veins radiating from visceral nexus
  const isPoisoned = org.venom.poisonActive;
  const veinRgb = isPoisoned
    ? isPlayer
      ? '132, 196, 28'
      : '204, 34, 54'
    : palette.veinRgb;
  const veinBreath = 0.5 + 0.5 * Math.sin(def.breathPhase * (isPoisoned ? 2.4 : 1.05));
  const veinAlpha = clamp(
    (isPoisoned ? 0.42 + 0.34 * org.venom.poisonIntensity : 0.26 + venomCharge * 0.18) +
      veinBreath * 0.18 +
      feed.intensity * 0.26,
    0.22,
    0.86
  );

  ctx.strokeStyle = `rgba(${veinRgb}, ${veinAlpha})`;
  ctx.lineWidth = isPoisoned ? 1.3 : 0.92 + feed.intensity * 0.32;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let k = 0; k < 5; k += 1) {
    const baseAngle = heading + k * 1.24 + (isPlayer ? 0.22 : -0.31);
    const sway = Math.sin(world.time * 1.9 + k * 1.7 + def.breathPhase) * 0.18;
    const endDist = effR * (0.94 + (k % 2) * 0.24 + feed.engorgement * 0.25);
    const ctrlA = baseAngle + (k % 2 === 0 ? 0.34 : -0.34) + sway;
    const ctrlD = effR * 0.54;
    ctx.moveTo(organX, organY);
    ctx.quadraticCurveTo(
      organX + Math.cos(ctrlA) * ctrlD,
      organY + Math.sin(ctrlA) * ctrlD,
      cx + Math.cos(baseAngle + sway) * endDist,
      cy + Math.sin(baseAngle + sway) * endDist
    );
  }
  ctx.stroke();

  // Dark muscular fiber striation folds across surface
  ctx.strokeStyle = palette.foldDark;
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  for (let f = 0; f < 3; f += 1) {
    const fa = heading + f * 2.05 - 0.6;
    const pFx = -Math.sin(fa);
    const pFy = Math.cos(fa);
    const rF = effR * (0.34 + f * 0.14);
    const bx = cx + Math.cos(fa) * rF;
    const by = cy + Math.sin(fa) * rF;
    ctx.moveTo(bx - pFx * effR * 0.42, by - pFy * effR * 0.42);
    ctx.quadraticCurveTo(
      cx + Math.cos(fa) * (rF * 0.55),
      cy + Math.sin(fa) * (rF * 0.55),
      bx + pFx * effR * 0.42,
      by + pFy * effR * 0.42
    );
  }
  ctx.stroke();

  // Eyeless anterior visceral cleft (orientation indicator without eyes or facial features)
  const cosH = Math.cos(heading);
  const sinH = Math.sin(heading);
  const perpH_X = -sinH;
  const perpH_Y = cosH;
  const cleftX = cx + cosH * effR * 0.38 - perpH_X * effR * 0.08;
  const cleftY = cy + sinH * effR * 0.38 - perpH_Y * effR * 0.08;
  const cleftHalfLen = effR * (0.28 + feed.intensity * 0.12);
  const cleftOpen =
    0.85 +
    feed.intensity * 1.45 +
    (org.attack.phase === 'preparing' || org.attack.phase === 'active' ? 1.15 : 0);

  ctx.fillStyle = palette.cleftInner;
  ctx.beginPath();
  ctx.moveTo(cleftX - perpH_X * cleftHalfLen, cleftY - perpH_Y * cleftHalfLen);
  ctx.quadraticCurveTo(
    cleftX + cosH * cleftOpen,
    cleftY + sinH * cleftOpen,
    cleftX + perpH_X * cleftHalfLen,
    cleftY + perpH_Y * cleftHalfLen
  );
  ctx.quadraticCurveTo(
    cleftX - cosH * cleftOpen * 0.65,
    cleftY - sinH * cleftOpen * 0.65,
    cleftX - perpH_X * cleftHalfLen,
    cleftY - perpH_Y * cleftHalfLen
  );
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = palette.foldDark;
  ctx.lineWidth = 1.05;
  ctx.stroke();

  // Short broken damp wet-tissue sheen lines (muted organic slime moisture, non-metallic)
  const sheenA = heading - 0.85;
  const shCos = Math.cos(sheenA);
  const shSin = Math.sin(sheenA);
  ctx.strokeStyle = palette.wetSheen;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(cx + shCos * effR * 0.48 - shSin * 2.2, cy + shSin * effR * 0.48 + shCos * 2.2);
  ctx.quadraticCurveTo(
    cx + shCos * effR * 0.68,
    cy + shSin * effR * 0.68,
    cx + shCos * effR * 0.42 + shSin * 3.1,
    cy + shSin * effR * 0.42 - shCos * 3.1
  );
  ctx.moveTo(cx - shCos * effR * 0.28 + shSin * 2.8, cy - shSin * effR * 0.28 - shCos * 2.8);
  ctx.quadraticCurveTo(
    cx - shCos * effR * 0.48,
    cy - shSin * effR * 0.48,
    cx - shCos * effR * 0.22 - shSin * 2.2,
    cy - shSin * effR * 0.22 + shCos * 2.2
  );
  ctx.stroke();

  if (def.hitFlash > 0.05) {
    ctx.fillStyle = `rgba(${palette.veinRgb}, ${def.hitFlash * 0.34})`;
    ctx.fillRect(cx - effR * 2.4, cy - effR * 2.4, effR * 4.8, effR * 4.8);
  }

  ctx.restore();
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
  ctx.fillStyle = `rgba(10, 13, 19, ${fade * 0.42})`;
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
