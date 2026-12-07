import {
  ACHIEVEMENTS,
  MPS_TO_KNOTS,
  RAD_TO_DEG,
  SCENARIO_PRESETS,
  clamp,
} from './config';
import { RA_CALLOUT_LABELS } from './atc';
import { sampleTerrainHeight } from './atmosphere';
import { WARNING_DEFINITIONS, getActiveWarningsSorted } from './warnings';
import {
  drawInfinitySky,
  drawInfinityTerrainAndAirports,
  drawInfinityTraffic,
  drawInfinityWeatherOverlay,
} from './infinityRenderer';
import type { FlightWorld, WarningId } from './types';

const FONT_MONO = '"IBM Plex Mono", ui-monospace, SFMono-Regular, monospace';
const FONT_SANS = '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif';

// Clean-White AMC HUD Palette + Cool Nocturnal Flight Scene Palette (ZERO yellow/amber tones)
const PALETTE = {
  white: '#FFFFFF',
  alabaster: '#F8FAFC',
  paper: '#F1F5F9',
  hairline: '#E2E8F0',
  border: '#CBD5E1',
  muted: '#64748B',
  graphite: '#334155',
  ink: '#0F172A',
  accent: '#2563EB',   // Single deliberate AMC cobalt accent
  alert: '#DC2626',    // Semantic critical warning & PAPI red
  advisory: '#BE123C', // Semantic caution / advisory (ruby rose, zero yellow)
  advisoryBg: '#FFF1F2',
  transit: '#0284C7',  // Semantic mechanical transit, spoilers & reverse thrust (sky cyan)
  cleared: '#059669',  // Semantic ATC landing clearance & threshold green
  clearedBg: '#ECFDF5',
} as const;

const NIGHT = {
  zenithDeep: '#060E1F',
  zenith: '#0B1832',
  midSky: '#13274B',
  lowerSky: '#1D3965',
  horizonGlow: '#2C5182',
  moonCore: '#F8FAFC',
  moonMid: '#E2E8F0',
  moonShade: '#B8C7DC',
  moonCrater: 'rgba(100, 116, 139, 0.28)',
  cloudShadow: 'rgba(13, 27, 52, 0.72)',
  cloudMid: 'rgba(42, 69, 112, 0.56)',
  cloudRim: 'rgba(224, 242, 254, 0.34)',
  cirrus: 'rgba(191, 219, 254, 0.14)',
  farPeak: '#122442',
  farPeakSnow: 'rgba(203, 224, 248, 0.16)',
  midForest: '#0C1C34',
  nearHill: '#081728',
  lakeBase: '#0E2542',
  groundTop: '#0E2430',
  groundDeep: '#06121B',
  groundContour: '#4A7592',
  pineDark: '#0A242B',
  pineMid: '#10343B',
  pineRim: 'rgba(147, 197, 253, 0.24)',
  tarmac: '#141E30',
  tarmacEdge: '#24344D',
  tarmacSub: '#0B1320',
  runwayLight: '#E0F2FE',
} as const;

// Deterministic star catalog (normalized x, y, radius, twinkle phase, cool hue index)
const NIGHT_STARS: ReadonlyArray<{ x: number; y: number; r: number; phase: number; cool: number; sparkle: boolean }> =
  Array.from({ length: 52 }, (_, i) => {
    const h1 = Math.sin(i * 127.1 + 311.7) * 43758.5453;
    const h2 = Math.sin(i * 269.5 + 183.3) * 43758.5453;
    const h3 = Math.sin(i * 419.2 + 79.1) * 43758.5453;
    const fx = h1 - Math.floor(h1);
    const fy = h2 - Math.floor(h2);
    const fr = h3 - Math.floor(h3);
    return {
      x: fx,
      y: Math.pow(fy, 1.35) * 0.64,
      r: 0.55 + fr * 0.95,
      phase: (i * 1.37) % (Math.PI * 2),
      cool: i % 3,
      sparkle: i < 4,
    };
  });

export type ViewportCamera = {
  camX: number;
  camY: number;
  zoom: number;
  anchorX: number;
  anchorY: number;
};

/**
 * Computes a viewport-safe camera projection guaranteeing the aircraft
 * NEVER leaves the visible flight window regardless of airspeed, climb, or screen aspect ratio.
 */
export function computeViewportCamera(
  world: FlightWorld,
  width: number,
  height: number
): ViewportCamera {
  const ac = world.aircraft;
  // Scale zoom gently to viewport width so narrow mobile screens keep generous forward visibility
  const widthScale = clamp(width / 360, 0.72, 1.35);
  const zoom = clamp(world.camera.zoom * widthScale, 1.45, 4.4);

  // Anchor aircraft at 28% from left (72% forward horizon visibility!) and 56% vertically
  const anchorX = width * 0.28;
  const anchorY = height * 0.56;

  // Enforce strict screen-space safe box for aircraft center
  const maxOffsetMetersX = (width * 0.06) / zoom;
  const maxOffsetMetersY = (height * 0.10) / zoom;

  const camX = clamp(world.camera.x, ac.x - maxOffsetMetersX, ac.x + maxOffsetMetersX);
  const camY = clamp(world.camera.y, ac.y - maxOffsetMetersY, ac.y + maxOffsetMetersY);

  return { camX, camY, zoom, anchorX, anchorY };
}

export function worldToScreenX(wx: number, vp: ViewportCamera): number {
  return vp.anchorX + (wx - vp.camX) * vp.zoom;
}

export function worldToScreenY(wy: number, vp: ViewportCamera): number {
  return vp.anchorY - (wy - vp.camY) * vp.zoom;
}

/**
 * Pure helper returning the exact screen coordinates of the aircraft center.
 * Exported for automated viewport-visibility invariant testing.
 */
export function getAircraftScreenPosition(
  world: FlightWorld,
  width: number,
  height: number
): { sx: number; sy: number; zoom: number } {
  const vp = computeViewportCamera(world, width, height);
  return {
    sx: worldToScreenX(world.aircraft.x, vp),
    sy: worldToScreenY(world.aircraft.y, vp),
    zoom: vp.zoom,
  };
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, '0')}`;
}

// Organic asymmetric cumulus cloud templates (normalized puff offsets x, y, radius — zero UFO symmetry!)
const CLOUD_SHAPES: ReadonlyArray<ReadonlyArray<{ dx: number; dy: number; r: number }>> = [
  [
    { dx: -0.52, dy: 0.06, r: 0.22 },
    { dx: -0.28, dy: -0.06, r: 0.30 },
    { dx: 0.02, dy: -0.18, r: 0.36 },
    { dx: 0.30, dy: -0.05, r: 0.28 },
    { dx: 0.54, dy: 0.07, r: 0.20 },
  ],
  [
    { dx: -0.56, dy: 0.08, r: 0.20 },
    { dx: -0.30, dy: -0.12, r: 0.34 },
    { dx: 0.04, dy: -0.08, r: 0.30 },
    { dx: 0.34, dy: -0.02, r: 0.26 },
    { dx: 0.58, dy: 0.09, r: 0.18 },
  ],
  [
    { dx: -0.48, dy: 0.07, r: 0.22 },
    { dx: -0.18, dy: -0.04, r: 0.28 },
    { dx: 0.14, dy: -0.16, r: 0.35 },
    { dx: 0.42, dy: -0.02, r: 0.26 },
    { dx: 0.62, dy: 0.08, r: 0.17 },
  ],
];

function drawOrganicCloudBank(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
  h: number,
  shapeIdx: number,
  alpha: number
): void {
  const puffs = CLOUD_SHAPES[shapeIdx % CLOUD_SHAPES.length];
  ctx.save();
  ctx.globalAlpha = alpha;

  // Clip strictly above the flat calm cloud base so puffs fuse into a true natural flat-bottomed cumulus bank
  ctx.beginPath();
  ctx.rect(cx - w * 1.15, cy - h * 2.1, w * 2.3, h * 2.18);
  ctx.clip();

  // Single smooth vertical atmospheric gradient (moonlit silver-blue top fading seamlessly into night sky at base!)
  const grad = ctx.createLinearGradient(cx, cy - h * 1.15, cx, cy + h * 0.16);
  grad.addColorStop(0, 'rgba(219, 234, 254, 0.34)');
  grad.addColorStop(0.35, 'rgba(147, 197, 253, 0.20)');
  grad.addColorStop(0.75, 'rgba(59, 102, 160, 0.14)');
  grad.addColorStop(1, 'rgba(23, 45, 82, 0.02)');
  ctx.fillStyle = grad;

  ctx.beginPath();
  for (let i = 0; i < puffs.length; i += 1) {
    const p = puffs[i];
    const px = cx + p.dx * w;
    const py = cy + p.dy * h * 1.85;
    const rx = p.r * w * 0.72;
    const ry = p.r * h * 1.65;
    ctx.moveTo(px + rx, py);
    ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
  }
  ctx.fill();

  // Whisper-thin moonlit silver highlight along the topmost billows
  const rimGrad = ctx.createLinearGradient(cx, cy - h * 1.1, cx, cy - h * 0.2);
  rimGrad.addColorStop(0, 'rgba(241, 248, 255, 0.26)');
  rimGrad.addColorStop(1, 'rgba(241, 248, 255, 0)');
  ctx.fillStyle = rimGrad;
  ctx.beginPath();
  for (let i = 1; i < puffs.length - 1; i += 1) {
    const p = puffs[i];
    const px = cx + p.dx * w + w * 0.03;
    const py = cy + p.dy * h * 1.85 - h * 0.06;
    const rx = p.r * w * 0.56;
    const ry = p.r * h * 1.15;
    ctx.moveTo(px + rx, py);
    ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
  }
  ctx.fill();

  ctx.restore();
}

function drawNocturnalClouds(
  ctx: CanvasRenderingContext2D,
  world: FlightWorld,
  width: number,
  height: number
): void {
  const skyTop = 40;
  const skyH = Math.max(120, height - 72);
  const drift = world.simTime * (2.2 + Math.abs(world.terrain.baseWindX) * 0.38);

  // Layer 1: Ultra-delicate feathered high-altitude cirrus veil (horizontal alpha fade, no hard sticks)
  ctx.save();
  const cirrusSpan = width + 260;
  for (let i = 0; i < 4; i += 1) {
    const rawX = i * 165 - world.camera.x * 0.05 - drift * 0.4;
    const sx = ((rawX % cirrusSpan) + cirrusSpan) % cirrusSpan - 130;
    const sy =
      skyTop +
      30 +
      ((i * 41) % Math.max(36, Math.round(skyH * 0.28))) +
      clamp(world.camera.y * 0.04, -14, 24);
    const len = 84 + (i % 2) * 38;
    const cGrad = ctx.createLinearGradient(sx, sy, sx + len, sy);
    cGrad.addColorStop(0, 'rgba(191, 219, 254, 0)');
    cGrad.addColorStop(0.45, 'rgba(219, 234, 254, 0.11)');
    cGrad.addColorStop(1, 'rgba(191, 219, 254, 0)');
    ctx.fillStyle = cGrad;
    ctx.beginPath();
    ctx.ellipse(sx + len * 0.5, sy, len * 0.5, 2.2 + (i % 2) * 1.1, -0.02, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Layer 2: Distant moonlit cumulus cloud banks
  const farSpan = width + 320;
  for (let i = 0; i < 4; i += 1) {
    const rawX = i * 178 + 38 - world.camera.x * 0.13 - drift * 0.75;
    const cx = ((rawX % farSpan) + farSpan) % farSpan - 160;
    const baseY =
      skyTop +
      skyH * (0.29 + (i % 3) * 0.11) +
      clamp(world.camera.y * 0.13, -34, 68);
    if (baseY < skyTop - 20 || baseY > height - 52) continue;
    const w = 78 + (i % 3) * 22;
    const h = 22 + (i % 2) * 6;
    drawOrganicCloudBank(ctx, cx, baseY, w, h, i, 0.88);
  }

  // Layer 3: Closer broad nocturnal cumulus drift (aircraft climbs past & above these)
  const nearSpan = width + 380;
  for (let i = 0; i < 3; i += 1) {
    const rawX = i * 245 + 115 - world.camera.x * 0.25 - drift * 1.2;
    const cx = ((rawX % nearSpan) + nearSpan) % nearSpan - 190;
    const baseY =
      skyTop +
      skyH * (0.47 + (i % 2) * 0.11) +
      clamp(world.camera.y * 0.25, -52, 108);
    if (baseY < skyTop - 24 || baseY > height - 48) continue;
    const w = 104 + (i % 2) * 28;
    const h = 28 + (i % 2) * 7;
    drawOrganicCloudBank(ctx, cx, baseY, w, h, i + 1, 0.76);
  }
}

function drawNocturnalSky(
  ctx: CanvasRenderingContext2D,
  world: FlightWorld,
  width: number,
  height: number
): void {
  const altRatio = clamp(world.aircraft.altitude / 900, 0, 1);

  // 1. Deep Moonlit Midnight-to-Twilight Sky Gradient (altitude-responsive, zero yellow)
  const grad = ctx.createLinearGradient(0, 36, 0, height - 30);
  grad.addColorStop(0, altRatio > 0.35 ? NIGHT.zenithDeep : NIGHT.zenith);
  grad.addColorStop(0.36, NIGHT.midSky);
  grad.addColorStop(0.70, NIGHT.lowerSky);
  grad.addColorStop(1, NIGHT.horizonGlow);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // 2. Soft cool moonlight horizon luminance band
  const horizonY = height * 0.69 + clamp(world.camera.y * 0.08, -22, 38);
  const hazeGrad = ctx.createLinearGradient(0, horizonY - 84, 0, horizonY + 36);
  hazeGrad.addColorStop(0, 'rgba(147, 197, 253, 0)');
  hazeGrad.addColorStop(0.62, 'rgba(186, 230, 253, 0.14)');
  hazeGrad.addColorStop(1, 'rgba(147, 197, 253, 0.03)');
  ctx.fillStyle = hazeGrad;
  ctx.fillRect(0, horizonY - 84, width, 120);

  // 3. Crisp Pinpoint Starfield (cool silver/ice-blue tints, gentle twinkle, slow parallax)
  const skyTop = 42;
  const skySpanY = Math.max(120, height - 80);
  ctx.save();
  for (let i = 0; i < NIGHT_STARS.length; i += 1) {
    const st = NIGHT_STARS[i];
    const sx =
      (((st.x * width - world.camera.x * 0.012) % width) + width) % width;
    const sy = skyTop + st.y * skySpanY;
    const altFade = clamp(1 - st.y * 1.15 + altRatio * 0.25, 0.15, 1);
    const twinkle = 0.52 + 0.48 * Math.sin(world.simTime * (1.3 + (i % 5) * 0.35) + st.phase);
    ctx.globalAlpha = altFade * twinkle * 0.88;
    ctx.fillStyle = st.cool === 0 ? '#FFFFFF' : st.cool === 1 ? '#DBEAFE' : '#BFDBFE';
    ctx.beginPath();
    ctx.arc(sx, sy, st.r, 0, Math.PI * 2);
    ctx.fill();

    if (st.sparkle && twinkle > 0.72) {
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.52)';
      ctx.lineWidth = 0.65;
      const arm = st.r * 3.0;
      ctx.beginPath();
      ctx.moveTo(sx - arm, sy);
      ctx.lineTo(sx + arm, sy);
      ctx.moveTo(sx, sy - arm);
      ctx.lineTo(sx, sy + arm);
      ctx.stroke();
    }
  }
  ctx.restore();

  // 4. Astronomical Full Moon with Soft Lunar Maria & Silky Silver-Blue Halo
  const moonX = width * 0.77 - clamp(world.camera.x * 0.0022, 0, width * 0.10);
  const moonY = 76 + clamp(altRatio * -12, -12, 4);
  const moonR = clamp(Math.min(width, height) * 0.048, 15, 21);

  ctx.save();
  const halo = ctx.createRadialGradient(moonX, moonY, moonR * 0.8, moonX, moonY, moonR * 5.2);
  halo.addColorStop(0, 'rgba(224, 242, 254, 0.24)');
  halo.addColorStop(0.32, 'rgba(147, 197, 253, 0.10)');
  halo.addColorStop(0.68, 'rgba(147, 197, 253, 0.03)');
  halo.addColorStop(1, 'rgba(147, 197, 253, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(moonX, moonY, moonR * 5.2, 0, Math.PI * 2);
  ctx.fill();

  // Spherical silver-ivory lunar disc
  const moonGrad = ctx.createRadialGradient(
    moonX + moonR * 0.22,
    moonY - moonR * 0.24,
    moonR * 0.12,
    moonX,
    moonY,
    moonR
  );
  moonGrad.addColorStop(0, '#FFFFFF');
  moonGrad.addColorStop(0.58, '#E8F0FA');
  moonGrad.addColorStop(0.86, '#CBD8EA');
  moonGrad.addColorStop(1, '#AEBFD6');
  ctx.fillStyle = moonGrad;
  ctx.beginPath();
  ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2);
  ctx.fill();

  // Subtle blended lunar maria seas clipped inside disc (soft natural geology, zero cartoon spots)
  ctx.save();
  ctx.beginPath();
  ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2);
  ctx.clip();

  const mariaGrad = ctx.createRadialGradient(
    moonX - moonR * 0.32,
    moonY - moonR * 0.16,
    moonR * 0.08,
    moonX - moonR * 0.26,
    moonY - moonR * 0.10,
    moonR * 0.72
  );
  mariaGrad.addColorStop(0, 'rgba(100, 122, 152, 0.24)');
  mariaGrad.addColorStop(0.65, 'rgba(100, 122, 152, 0.10)');
  mariaGrad.addColorStop(1, 'rgba(100, 122, 152, 0)');
  ctx.fillStyle = mariaGrad;
  ctx.fillRect(moonX - moonR, moonY - moonR, moonR * 2, moonR * 2);

  const maria2 = ctx.createRadialGradient(
    moonX + moonR * 0.26,
    moonY + moonR * 0.22,
    moonR * 0.05,
    moonX + moonR * 0.22,
    moonY + moonR * 0.20,
    moonR * 0.56
  );
  maria2.addColorStop(0, 'rgba(100, 122, 152, 0.18)');
  maria2.addColorStop(1, 'rgba(100, 122, 152, 0)');
  ctx.fillStyle = maria2;
  ctx.fillRect(moonX - moonR, moonY - moonR, moonR * 2, moonR * 2);

  // Delicate terminator limb shading on lower-left crescent edge for subtle 3D sphere realism
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
  ctx.lineWidth = moonR * 0.18;
  ctx.beginPath();
  ctx.arc(moonX + moonR * 0.06, moonY - moonR * 0.04, moonR * 0.98, Math.PI * 0.45, Math.PI * 1.12);
  ctx.stroke();
  ctx.restore();

  // Crisp bright lunar limb highlight
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.arc(moonX, moonY, moonR - 0.35, -Math.PI * 0.6, Math.PI * 0.4);
  ctx.stroke();
  ctx.restore();

  // 5. Layered Nocturnal Clouds (Feathered Cirrus + Organic Moonlit Cumulus Banks)
  drawNocturnalClouds(ctx, world, width, height);

  // 6. Layered Natural Nocturnal Landscape Below (Misty Alpine Peaks, Pine Highlands, Moonlit Lake & Coastal Lights)
  drawParallaxMountainRange(
    ctx,
    world.camera.x,
    world.camera.y,
    width,
    height,
    0.08,
    0.69,
    '#14294A',
    '#1E3A64',
    'rgba(219, 234, 254, 0.26)',
    62,
    0.0046,
    1.1,
    'alpine'
  );
  drawParallaxMountainRange(
    ctx,
    world.camera.x,
    world.camera.y,
    width,
    height,
    0.16,
    0.755,
    '#0E223D',
    '#153154',
    'rgba(147, 197, 253, 0.14)',
    38,
    0.0068,
    3.4,
    'forest'
  );

  // Serene moonlit valley lake reflecting the Moon with organic broken water ripples
  const lakeY = height * 0.795 + clamp(world.camera.y * 0.20, -28, 66);
  if (lakeY < height - 26) {
    ctx.save();
    const lakeGrad = ctx.createLinearGradient(0, lakeY, 0, height - 24);
    lakeGrad.addColorStop(0, '#122D50');
    lakeGrad.addColorStop(0.45, '#0D223D');
    lakeGrad.addColorStop(1, '#081628');
    ctx.fillStyle = lakeGrad;
    ctx.fillRect(0, lakeY, width, height - lakeY);

    // Subtle silvery moon reflection shimmer across the water directly under the Moon
    const waterGlow = ctx.createRadialGradient(moonX, lakeY + 8, 4, moonX, lakeY + 12, 68);
    waterGlow.addColorStop(0, 'rgba(186, 230, 253, 0.18)');
    waterGlow.addColorStop(1, 'rgba(186, 230, 253, 0)');
    ctx.fillStyle = waterGlow;
    ctx.fillRect(moonX - 72, lakeY, 144, 34);

    for (let r = 0; r < 7; r += 1) {
      const ry = lakeY + 2.5 + r * 3.8;
      if (ry > height - 30) break;
      const spread = (1 - r * 0.09) * 34;
      const driftA = Math.sin(world.simTime * 1.7 + r * 1.9) * 4.5;
      const driftB = Math.cos(world.simTime * 1.4 + r * 2.3) * 3.5;
      ctx.fillStyle = `rgba(224, 242, 254, ${(0.28 - r * 0.032).toFixed(2)})`;
      ctx.fillRect(moonX - spread * 0.7 + driftA, ry, spread * 0.65, 1.1);
      ctx.fillRect(moonX + spread * 0.12 + driftB, ry + 0.5, spread * 0.45, 1.0);
    }
    ctx.restore();
  }

  // Near rolling dark-pine foothills + subtle cool-white coastal valley lights
  drawParallaxMountainRange(
    ctx,
    world.camera.x,
    world.camera.y,
    width,
    height,
    0.26,
    0.835,
    '#08182A',
    '#0A1D31',
    'rgba(125, 211, 252, 0.12)',
    25,
    0.0095,
    5.8,
    'forest'
  );
  drawDistantValleyLights(ctx, world.camera.x, world.camera.y, width, height, 0.26, 0.84);

  // Soft valley mist separating distant ranges from foreground pine terrain
  const mistGrad = ctx.createLinearGradient(0, height * 0.65, 0, height - 30);
  mistGrad.addColorStop(0, 'rgba(147, 197, 253, 0)');
  mistGrad.addColorStop(1, 'rgba(186, 230, 253, 0.07)');
  ctx.fillStyle = mistGrad;
  ctx.fillRect(0, height * 0.65, width, height * 0.35);

  // 7. Right-Edge Altitude Vernier Tape (crisp moonlit silver readability over night sky)
  drawAltitudeVernierTicks(ctx, world, width, height);
}

function drawParallaxMountainRange(
  ctx: CanvasRenderingContext2D,
  camX: number,
  camY: number,
  width: number,
  height: number,
  parallax: number,
  baseFracY: number,
  topFill: string,
  bottomMistFill: string,
  ridgeHighlight: string,
  amp: number,
  freq: number,
  phase: number,
  style: 'alpine' | 'forest'
): void {
  const baseY = height * baseFracY + clamp(camY * parallax * 0.34, -36, 86);
  if (baseY - amp > height) return;
  const step = style === 'alpine' ? Math.max(7, width / 52) : Math.max(6, width / 58);

  const sampleH = (wx: number): number => {
    if (style === 'alpine') {
      // Dramatic faceted alpine mountain peaks
      const ridgeA = Math.abs(Math.sin(wx * freq * 0.85 + phase)) * 0.68;
      const ridgeB = Math.abs(Math.cos(wx * freq * 1.9 + phase * 1.4)) * 0.34;
      const crag = Math.sin(wx * freq * 4.5 + phase) * 0.08;
      return (ridgeA + ridgeB + crag - 0.35) * amp;
    }
    // Rolling hills topped with subtle serrated evergreen canopy contour
    const hill =
      Math.sin(wx * freq + phase) * 0.56 +
      Math.sin(wx * freq * 2.15 + phase * 1.7) * 0.28;
    const canopy = Math.abs(Math.sin(wx * 0.18 + phase)) * 0.08;
    return (hill + canopy) * amp;
  };

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, height);
  for (let sx = 0; sx <= width + step; sx += step) {
    const wx = sx + camX * parallax;
    const sy = baseY - Math.max(-amp * 0.32, sampleH(wx));
    ctx.lineTo(sx, sy);
  }
  ctx.lineTo(width, height);
  ctx.closePath();

  const mGrad = ctx.createLinearGradient(0, baseY - amp, 0, Math.min(height, baseY + 54));
  mGrad.addColorStop(0, topFill);
  mGrad.addColorStop(1, bottomMistFill);
  ctx.fillStyle = mGrad;
  ctx.fill();

  // Delicate moonlit ridge rim line
  ctx.beginPath();
  for (let sx = 0; sx <= width + step; sx += step) {
    const wx = sx + camX * parallax;
    const sy = baseY - Math.max(-amp * 0.32, sampleH(wx));
    if (sx === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.strokeStyle = ridgeHighlight;
  ctx.lineWidth = style === 'alpine' ? 1.15 : 0.85;
  ctx.stroke();
  ctx.restore();
}

function drawDistantValleyLights(
  ctx: CanvasRenderingContext2D,
  camX: number,
  camY: number,
  width: number,
  height: number,
  parallax: number,
  baseFracY: number
): void {
  const baseY = height * baseFracY + clamp(camY * parallax * 0.34, -36, 86);
  if (baseY > height - 24 || baseY < 60) return;

  ctx.save();
  const clusterStep = 135;
  const startWorld = Math.floor((camX * parallax - 40) / clusterStep) * clusterStep;
  const endWorld = camX * parallax + width + 40;

  for (let wx = startWorld; wx <= endWorld; wx += clusterStep) {
    const hash = Math.sin(wx * 0.173 + 4.1) * 43758.5453;
    const frac = hash - Math.floor(hash);
    if (frac < 0.42) continue;

    const sx = wx - camX * parallax;
    const count = 3 + Math.floor(frac * 4);
    for (let k = 0; k < count; k += 1) {
      const lx = sx + (k - count * 0.5) * 6.5 + Math.sin(wx + k * 2.1) * 2.4;
      const ly = baseY + 3 + (k % 2) * 3.5;
      if (lx < 4 || lx > width - 4 || ly > height - 32) continue;
      ctx.fillStyle = k % 3 === 0 ? 'rgba(186, 230, 253, 0.55)' : 'rgba(226, 232, 240, 0.42)';
      ctx.fillRect(lx, ly, 1.5, 1.5);
    }
  }
  ctx.restore();
}

function drawAltitudeVernierTicks(
  ctx: CanvasRenderingContext2D,
  world: FlightWorld,
  width: number,
  height: number
): void {
  const topY = 44;
  const botY = height - 42;
  const centerAlt = world.aircraft.altitude;
  const pxPerMeter = 0.55;
  const stepMeters = 50;
  const firstAlt = Math.floor((centerAlt - 260) / stepMeters) * stepMeters;
  const lastAlt = Math.ceil((centerAlt + 260) / stepMeters) * stepMeters;
  const midY = (topY + botY) * 0.5;

  ctx.save();
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.42)';
  ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
  ctx.font = `600 7.5px ${FONT_MONO}`;
  ctx.textAlign = 'right';
  ctx.lineWidth = 1;

  for (let alt = Math.max(0, firstAlt); alt <= lastAlt; alt += stepMeters) {
    const sy = midY - (alt - centerAlt) * pxPerMeter;
    if (sy < topY + 6 || sy > botY - 6) continue;
    const major = alt % 100 === 0;
    ctx.beginPath();
    ctx.moveTo(width - 4, sy);
    ctx.lineTo(width - (major ? 11 : 7), sy);
    ctx.stroke();
    if (major) {
      ctx.fillText(`${alt}`, width - 14, sy + 2.5);
    }
  }

  // Integrated Glideslope Deviation Diamond along the right-edge vernier during approach
  if (world.approach.glideslopeActive) {
    const gsX = width - 9;
    const gsSpan = Math.min(44, (botY - topY) * 0.22);
    ctx.fillStyle = 'rgba(11, 24, 50, 0.84)';
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.36)';
    ctx.beginPath();
    ctx.roundRect(gsX - 7, midY - gsSpan - 12, 14, gsSpan * 2 + 24, 5);
    ctx.fill();
    ctx.stroke();

    // Center reference notch + 4 rectangular deviation bars (zero dots)
    ctx.strokeStyle = 'rgba(241, 245, 249, 0.85)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(gsX - 4.5, midY);
    ctx.lineTo(gsX + 4.5, midY);
    ctx.stroke();

    ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
    for (const frac of [-1, -0.5, 0.5, 1]) {
      ctx.fillRect(gsX - 2, midY + frac * gsSpan - 0.75, 4, 1.5);
    }

    // Positive deviation (above glideslope) -> diamond sits BELOW center (fly down), standard ILS convention
    const normDev = clamp(world.approach.glideslopeDeviationDeg / 2.2, -1, 1);
    const diaY = midY + normDev * gsSpan;
    const offGlide = Math.abs(world.approach.glideslopeDeviationDeg) > 1.6;
    ctx.fillStyle = offGlide ? '#FB7185' : '#38BDF8';
    ctx.beginPath();
    ctx.moveTo(gsX, diaY - 3.6);
    ctx.lineTo(gsX + 3.6, diaY);
    ctx.lineTo(gsX, diaY + 3.6);
    ctx.lineTo(gsX - 3.6, diaY);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
    ctx.font = `700 6.5px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText('GS', gsX, midY - gsSpan - 4);
  }
  ctx.restore();
}

function drawAirflowLines(
  ctx: CanvasRenderingContext2D,
  world: FlightWorld,
  vp: ViewportCamera,
  width: number,
  height: number
): void {
  const ac = world.aircraft;
  if (ac.airspeed < 14) return;

  const alpha = clamp((ac.airspeed - 14) / 110, 0, 0.22);
  const vax = ac.forces.relativeAir.x;
  const vay = ac.forces.relativeAir.y;
  const speed = Math.max(1, Math.hypot(vax, vay));
  const dx = -(vax / speed);
  const dy = vay / speed;

  ctx.save();
  ctx.strokeStyle = 'rgba(191, 219, 254, 0.75)';
  ctx.globalAlpha = alpha;
  ctx.lineWidth = 1;

  const count = 12;
  const len = clamp(10 + ac.airspeed * 0.30, 12, 42);
  const offsetX = vp.camX * vp.zoom * 0.9;
  const offsetY = vp.camY * vp.zoom * 0.9;

  ctx.beginPath();
  for (let i = 0; i < count; i += 1) {
    const seedX = ((i * 197.3 - offsetX) % (width + 80) + (width + 80)) % (width + 80) - 40;
    const seedY = ((i * 131.7 + offsetY) % (height - 72) + (height - 72)) % (height - 72) + 38;
    ctx.moveTo(seedX, seedY);
    ctx.lineTo(seedX + dx * len, seedY + dy * len);
  }
  ctx.stroke();
  ctx.restore();
}

function drawAirfieldTower(
  ctx: CanvasRenderingContext2D,
  worldX: number,
  groundElev: number,
  isArrival: boolean,
  transmitting: boolean,
  simTime: number,
  vp: ViewportCamera,
  width: number
): void {
  const sx = worldToScreenX(worldX, vp);
  if (sx < -60 || sx > width + 60) return;

  const sy = worldToScreenY(groundElev, vp);
  const scale = clamp(vp.zoom / 3.0, 0.58, 1.2);
  const towerH = (isArrival ? 34 : 24) * scale;
  const shaftTopW = (isArrival ? 7 : 5.5) * scale;
  const shaftBotW = (isArrival ? 11 : 8.5) * scale;
  const cabW = (isArrival ? 17 : 13) * scale;
  const cabH = (isArrival ? 7.5 : 6) * scale;

  ctx.save();

  // Architectural tapered concrete/steel shaft under moonlight
  ctx.fillStyle = '#1E2D45';
  ctx.strokeStyle = '#3B5273';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(sx - shaftBotW * 0.5, sy);
  ctx.lineTo(sx - shaftTopW * 0.5, sy - towerH + cabH);
  ctx.lineTo(sx + shaftTopW * 0.5, sy - towerH + cabH);
  ctx.lineTo(sx + shaftBotW * 0.5, sy);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Cantilevered observation cab (angled outward aviation silhouette)
  const cabBotY = sy - towerH + cabH;
  const cabTopY = sy - towerH;
  ctx.fillStyle = '#2B3F5E';
  ctx.strokeStyle = '#64748B';
  ctx.beginPath();
  ctx.moveTo(sx - cabW * 0.42, cabBotY);
  ctx.lineTo(sx - cabW * 0.54, cabTopY + 1.5);
  ctx.lineTo(sx + cabW * 0.54, cabTopY + 1.5);
  ctx.lineTo(sx + cabW * 0.42, cabBotY);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Illuminated cool ice-blue ATC cab glass band (zero yellow)
  ctx.fillStyle = '#BAE6FD';
  ctx.fillRect(sx - cabW * 0.42, cabTopY + 2.4, cabW * 0.84, Math.max(2, cabH * 0.42));

  // Roof cap & VHF antenna mast
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(sx - cabW * 0.58, cabTopY, cabW * 1.16, 1.8);

  const mastH = (isArrival ? 10 : 6.5) * scale;
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(sx, cabTopY);
  ctx.lineTo(sx, cabTopY - mastH);
  ctx.stroke();

  // Aviation obstruction beacon (red steady; pulsing ice-cyan/emerald when ATC Tower transmits)
  const beaconY = cabTopY - mastH;
  const txBlink = transmitting && Math.floor(simTime * 6) % 2 === 0;
  ctx.fillStyle = transmitting ? (txBlink ? '#38BDF8' : '#10B981') : '#EF4444';
  ctx.beginPath();
  ctx.arc(sx, beaconY, transmitting ? 2.1 : 1.4, 0, Math.PI * 2);
  ctx.fill();

  if (transmitting) {
    const phase = (simTime * 1.8) % 1;
    ctx.strokeStyle = '#38BDF8';
    ctx.globalAlpha = (1 - phase) * 0.65;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(sx, beaconY, 3.5 + phase * 11, -Math.PI * 0.85, -Math.PI * 0.15);
    ctx.stroke();
  }

  ctx.restore();
}

function drawTerrainPineTrees(
  ctx: CanvasRenderingContext2D,
  world: FlightWorld,
  vp: ViewportCamera,
  minWorldX: number,
  maxWorldX: number,
  width: number,
  height: number
): void {
  const { terrain } = world;
  const treeStep = 14;
  const startTreeX = Math.floor(minWorldX / treeStep) * treeStep;
  const scale = clamp(vp.zoom / 2.6, 0.55, 1.25);

  ctx.save();
  for (let wx = startTreeX; wx <= maxWorldX + treeStep; wx += treeStep) {
    // Keep departure/arrival runways, blast pads, and arrival approach corridor clear of trees
    const nearDep = wx >= terrain.departureStart - 46 && wx <= terrain.departureEnd + 46;
    const nearArr = wx >= terrain.arrivalStart - 245 && wx <= terrain.arrivalEnd + 46;
    if (nearDep || nearArr) continue;

    // Deterministic forest clustering so trees form natural groves & clearings
    const groveNoise = Math.sin(wx * 0.017 + 0.8) + Math.cos(wx * 0.041);
    if (groveNoise < -0.35) continue;

    const hash = Math.sin(wx * 12.9898 + 78.233) * 43758.5453;
    const frac = hash - Math.floor(hash);
    const jitterX = (frac - 0.5) * 6;
    const tx = wx + jitterX;
    const sx = worldToScreenX(tx, vp);
    if (sx < -16 || sx > width + 16) continue;

    const gy = sampleTerrainHeight(terrain, tx);
    const sy = worldToScreenY(gy, vp);
    if (sy < 32 || sy > height + 24) continue;

    const treeH = (7.5 + frac * 7.5) * scale;
    const treeW = treeH * 0.46;

    // Two-tier nocturnal pine silhouette
    ctx.fillStyle = frac > 0.5 ? NIGHT.pineMid : NIGHT.pineDark;
    ctx.beginPath();
    ctx.moveTo(sx, sy - treeH);
    ctx.lineTo(sx - treeW * 0.72, sy - treeH * 0.40);
    ctx.lineTo(sx - treeW * 0.42, sy - treeH * 0.44);
    ctx.lineTo(sx - treeW, sy + 1);
    ctx.lineTo(sx + treeW, sy + 1);
    ctx.lineTo(sx + treeW * 0.42, sy - treeH * 0.44);
    ctx.lineTo(sx + treeW * 0.72, sy - treeH * 0.40);
    ctx.closePath();
    ctx.fill();

    // Subtle cool moonlight highlight along right side of pine crown
    ctx.strokeStyle = NIGHT.pineRim;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(sx, sy - treeH);
    ctx.lineTo(sx + treeW * 0.68, sy - treeH * 0.42);
    ctx.stroke();
  }
  ctx.restore();
}

function drawTerrainAndRunways(
  ctx: CanvasRenderingContext2D,
  world: FlightWorld,
  vp: ViewportCamera,
  width: number,
  height: number
): void {
  const { terrain } = world;
  const minWorldX = vp.camX - (vp.anchorX + 60) / vp.zoom;
  const maxWorldX = vp.camX + (width - vp.anchorX + 60) / vp.zoom;
  const stepMeters = clamp(6 / vp.zoom, 2, 16);

  // Build world-aligned terrain sample X coordinates + exact runway threshold/apron corners
  // so the ground line never wobbles or clips against runway edges as the camera moves.
  const firstStep = Math.floor(minWorldX / stepMeters) * stepMeters;
  const sampleXs: number[] = [minWorldX];
  for (let wx = firstStep + stepMeters; wx < maxWorldX; wx += stepMeters) {
    sampleXs.push(wx);
  }
  const criticalXs = [
    terrain.departureStart - 24,
    terrain.departureStart,
    terrain.departureEnd,
    terrain.departureEnd + 24,
    terrain.arrivalStart - 24,
    terrain.arrivalStart,
    terrain.arrivalEnd,
    terrain.arrivalEnd + 24,
  ];
  for (const cx of criticalXs) {
    if (cx > minWorldX && cx < maxWorldX) {
      sampleXs.push(cx);
    }
  }
  sampleXs.push(maxWorldX);
  sampleXs.sort((a, b) => a - b);

  // Background airfield ATC control towers (drawn BEFORE terrain foreground edges & aircraft)
  drawAirfieldTower(
    ctx,
    terrain.departureStart + 145,
    terrain.departureElevation,
    false,
    false,
    world.simTime,
    vp,
    width
  );
  drawAirfieldTower(
    ctx,
    terrain.arrivalStart + 215,
    terrain.arrivalElevation,
    true,
    world.approach.atcTransmittingTimer > 0,
    world.simTime,
    vp,
    width
  );

  // Procedural moonlit pine trees seated cleanly along natural slopes
  drawTerrainPineTrees(ctx, world, vp, minWorldX, maxWorldX, width, height);

  // Deep moonlit forest-earth landmass
  ctx.beginPath();
  ctx.moveTo(worldToScreenX(sampleXs[0], vp), height + 4);
  for (let i = 0; i < sampleXs.length; i += 1) {
    const wx = sampleXs[i];
    const wy = sampleTerrainHeight(terrain, wx);
    ctx.lineTo(worldToScreenX(wx, vp), worldToScreenY(wy, vp));
  }
  ctx.lineTo(worldToScreenX(sampleXs[sampleXs.length - 1], vp), height + 4);
  ctx.closePath();

  const groundRefY = worldToScreenY(Math.max(terrain.departureElevation, terrain.arrivalElevation), vp);
  const earthGrad = ctx.createLinearGradient(0, Math.max(40, groundRefY - 40), 0, height);
  earthGrad.addColorStop(0, NIGHT.groundTop);
  earthGrad.addColorStop(0.55, '#091A25');
  earthGrad.addColorStop(1, NIGHT.groundDeep);
  ctx.fillStyle = earthGrad;
  ctx.fill();

  // Subtle subsurface geological contour strata under natural terrain (skipped under paved runways)
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = 'rgba(148, 197, 255, 0.08)';
  ctx.lineWidth = 1;
  const strataStep = 24;
  const startStrata = Math.floor(minWorldX / strataStep) * strataStep;
  ctx.beginPath();
  for (let wx = startStrata; wx <= maxWorldX + strataStep; wx += strataStep) {
    const onDepApron = wx >= terrain.departureStart - 26 && wx <= terrain.departureEnd + 26;
    const onArrApron = wx >= terrain.arrivalStart - 26 && wx <= terrain.arrivalEnd + 26;
    if (onDepApron || onArrApron) continue;
    const wy = sampleTerrainHeight(terrain, wx);
    const sx = worldToScreenX(wx, vp);
    const sy = worldToScreenY(wy, vp);
    ctx.moveTo(sx, sy + 2);
    ctx.lineTo(sx - 10, sy + 16);
  }
  ctx.stroke();
  ctx.restore();

  // Crisp moonlit ground contour highlight so terrain elevation stays unmistakably legible at night
  ctx.strokeStyle = NIGHT.groundContour;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  for (let i = 0; i < sampleXs.length; i += 1) {
    const wx = sampleXs[i];
    const wy = sampleTerrainHeight(terrain, wx);
    const sx = worldToScreenX(wx, vp);
    const sy = worldToScreenY(wy, vp);
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.stroke();

  // Engineered Flush-Grounded Departure & Arrival Runways (with night lighting)
  drawRunwayStrip(
    ctx,
    terrain.departureStart,
    terrain.departureEnd,
    terrain.departureElevation,
    'RWY 09',
    false,
    world,
    vp,
    width
  );
  drawRunwayStrip(
    ctx,
    terrain.arrivalStart,
    terrain.arrivalEnd,
    terrain.arrivalElevation,
    'RWY 27',
    true,
    world,
    vp,
    width
  );
}

function drawRunwayStrip(
  ctx: CanvasRenderingContext2D,
  startX: number,
  endX: number,
  elev: number,
  label: string,
  isArrival: boolean,
  world: FlightWorld,
  vp: ViewportCamera,
  width: number
): void {
  const apronPadM = 24;
  const approachLeadM = isArrival ? 220 : 0;
  const fullSx1 = worldToScreenX(startX - apronPadM - approachLeadM, vp);
  const fullSx2 = worldToScreenX(endX + apronPadM, vp);
  if (fullSx2 < -40 || fullSx1 > width + 40) return;

  const sx1 = worldToScreenX(startX, vp);
  const sx2 = worldToScreenX(endX, vp);
  const sy = worldToScreenY(elev, vp);

  // Clamp paved span to viewport to prevent wide offscreen geometry glitches
  const visX1 = Math.max(-16, sx1);
  const visX2 = Math.min(width + 16, sx2);
  const deckH = clamp(vp.zoom * 2.5, 6.5, 10);
  const subH = 3.5;

  ctx.save();

  // 1. Arrival Approach Lighting System (ALSF lead-in strobes before RWY 27 threshold)
  if (isArrival) {
    const approachActive =
      world.phase === 'approach' ||
      world.approach.atcApproachNotified ||
      world.approach.atcClearedToLand;
    const seqSlot = Math.floor(world.simTime * 7.5) % 5;
    for (let i = 0; i < 5; i += 1) {
      const lxWorld = startX - (5 - i) * 40;
      const lx = worldToScreenX(lxWorld, vp);
      if (lx < -12 || lx > width + 12) continue;
      const groundY = sampleTerrainHeight(world.terrain, lxWorld);
      const lsy = worldToScreenY(groundY, vp);

      // Low-profile ground stanchion post seated cleanly on terrain
      ctx.strokeStyle = '#64748B';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(lx, lsy);
      ctx.lineTo(lx, lsy - 4.5);
      ctx.stroke();

      // Sequenced lead-in strobe ("rabbit") pulsing cool ice-white toward threshold
      const isLit = approachActive && seqSlot === i;
      if (isLit) {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.34)';
        ctx.beginPath();
        ctx.arc(lx, lsy - 5, 5.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = isLit ? '#FFFFFF' : '#94A3B8';
      ctx.beginPath();
      ctx.arc(lx, lsy - 5, isLit ? 2.1 : 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 2. Graded Overrun / Blast-Pad Shoulders tapering smoothly into ground
  const apronPx = clamp(apronPadM * vp.zoom, 6, 48);
  if (sx1 > -apronPx - 12 && sx1 < width + 12) {
    ctx.fillStyle = NIGHT.tarmacEdge;
    ctx.beginPath();
    ctx.moveTo(sx1 - apronPx, sy);
    ctx.lineTo(sx1, sy);
    ctx.lineTo(sx1, sy + deckH);
    ctx.lineTo(sx1 - apronPx * 0.65, sy + deckH * 0.45);
    ctx.closePath();
    ctx.fill();
  }
  if (sx2 > -12 && sx2 < width + apronPx + 12) {
    ctx.fillStyle = NIGHT.tarmacEdge;
    ctx.beginPath();
    ctx.moveTo(sx2, sy);
    ctx.lineTo(sx2 + apronPx, sy);
    ctx.lineTo(sx2 + apronPx * 0.65, sy + deckH * 0.45);
    ctx.lineTo(sx2, sy + deckH);
    ctx.closePath();
    ctx.fill();
  }

  // 3. Flush-Grounded Runway Subgrade & Midnight Asphalt Deck (top edge sits EXACTLY at sy!)
  if (visX2 > visX1) {
    const visW = visX2 - visX1;

    // Concrete foundation subgrade embedded into terrain below the asphalt
    ctx.fillStyle = NIGHT.tarmacSub;
    ctx.fillRect(visX1, sy + deckH, visW, subH);
    ctx.fillStyle = NIGHT.tarmacEdge;
    ctx.fillRect(visX1, sy + deckH + subH - 1, visW, 1);

    // Asphalt pavement deck
    ctx.fillStyle = NIGHT.tarmac;
    ctx.fillRect(visX1, sy, visW, deckH);

    // Crisp moonlit contact edge & lower shoulder bevel
    ctx.fillStyle = '#475569';
    ctx.fillRect(visX1, sy, visW, 1.3);
    ctx.fillStyle = NIGHT.tarmacEdge;
    ctx.fillRect(visX1, sy + deckH - 1.2, visW, 1.2);

    // 4. World-Space Anchored Centerline Dashes (mathematically pinned to meters: ZERO zoom shimmer!)
    const dashPitchM = 28;
    const dashLenM = 14;
    const dashMinWorld = Math.max(startX + 28, vp.camX - (vp.anchorX + 40) / vp.zoom);
    const dashMaxWorld = Math.min(endX - 28, vp.camX + (width - vp.anchorX + 40) / vp.zoom);
    if (dashMaxWorld > dashMinWorld) {
      const firstDashIdx = Math.max(0, Math.floor((dashMinWorld - (startX + 28)) / dashPitchM));
      const lastDashIdx = Math.ceil((dashMaxWorld - (startX + 28)) / dashPitchM);
      ctx.fillStyle = 'rgba(241, 245, 249, 0.92)';
      const cy = sy + deckH * 0.46;
      for (let i = firstDashIdx; i <= lastDashIdx; i += 1) {
        const dx1 = startX + 28 + i * dashPitchM;
        const dx2 = Math.min(dx1 + dashLenM, endX - 28);
        if (dx2 <= dx1) continue;
        const px1 = Math.max(visX1, worldToScreenX(dx1, vp));
        const px2 = Math.min(visX2, worldToScreenX(dx2, vp));
        if (px2 - px1 >= 1.2) {
          ctx.fillRect(px1, cy, px2 - px1, 1.2);
        }
      }
    }

    // 4b. Nighttime Cool-White Runway Edge Lights (spaced every 48m along the deck)
    const edgeLightPitchM = 48;
    const lightMinW = Math.max(startX + 24, vp.camX - (vp.anchorX + 30) / vp.zoom);
    const lightMaxW = Math.min(endX - 24, vp.camX + (width - vp.anchorX + 30) / vp.zoom);
    if (lightMaxW > lightMinW) {
      const firstL = Math.max(0, Math.floor((lightMinW - (startX + 24)) / edgeLightPitchM));
      const lastL = Math.ceil((lightMaxW - (startX + 24)) / edgeLightPitchM);
      for (let i = firstL; i <= lastL; i += 1) {
        const lx = worldToScreenX(startX + 24 + i * edgeLightPitchM, vp);
        if (lx < visX1 + 2 || lx > visX2 - 2) continue;
        ctx.fillStyle = 'rgba(186, 230, 253, 0.24)';
        ctx.beginPath();
        ctx.arc(lx, sy - 0.5, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = NIGHT.runwayLight;
        ctx.beginPath();
        ctx.arc(lx, sy - 0.5, 1.15, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 5. Flush Threshold Piano-Key Markings (embedded flat on asphalt at both ends)
    const drawThresholdKeys = (wxStart: number, wxEnd: number) => {
      const kx1 = worldToScreenX(wxStart, vp);
      const kx2 = worldToScreenX(wxEnd, vp);
      if (kx2 < -8 || kx1 > width + 8) return;
      const kw = Math.max(2, kx2 - kx1);
      ctx.fillStyle = PALETTE.white;
      ctx.fillRect(kx1, sy + 1.8, kw, 1.3);
      ctx.fillRect(kx1, sy + deckH - 3.1, kw, 1.3);
    };
    drawThresholdKeys(startX + 4, startX + 18);
    drawThresholdKeys(endX - 18, endX - 4);

    // 6. Arrival Touchdown Aiming Point Bars (at startX + 108..134m matching glideslope aim point)
    if (isArrival) {
      const aimX1 = worldToScreenX(startX + 108, vp);
      const aimX2 = worldToScreenX(startX + 134, vp);
      if (aimX2 > -8 && aimX1 < width + 8) {
        const aw = Math.max(3, aimX2 - aimX1);
        ctx.fillStyle = PALETTE.white;
        ctx.fillRect(aimX1, sy + 1.6, aw, 1.8);
        ctx.fillRect(aimX1, sy + deckH - 3.4, aw, 1.8);
      }
    }
  }

  // 7. Ground-Flush Illuminated Threshold & End-of-Runway Lights (emerald threshold, red end)
  if (sx1 >= -8 && sx1 <= width + 8) {
    ctx.fillStyle = isArrival ? 'rgba(16, 185, 129, 0.30)' : 'rgba(56, 189, 248, 0.28)';
    ctx.beginPath();
    ctx.arc(sx1 + 1.5, sy - 0.8, 4.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = isArrival ? '#10B981' : '#38BDF8';
    ctx.beginPath();
    ctx.arc(sx1 + 1.5, sy - 0.8, 2.0, 0, Math.PI * 2);
    ctx.fill();
  }
  if (sx2 >= -8 && sx2 <= width + 8) {
    ctx.fillStyle = 'rgba(239, 68, 68, 0.30)';
    ctx.beginPath();
    ctx.arc(sx2 - 1.5, sy - 0.8, 4.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#EF4444';
    ctx.beginPath();
    ctx.arc(sx2 - 1.5, sy - 0.8, 2.0, 0, Math.PI * 2);
    ctx.fill();
  }

  // 8. Grounded 4-Light ICAO PAPI Glideslope Indicator beside Arrival Aim Point
  if (isArrival) {
    const papiWorldX = startX + 112;
    const papiBaseX = worldToScreenX(papiWorldX, vp);
    if (papiBaseX > -30 && papiBaseX < width + 30) {
      const ac = world.aircraft;
      const distToAim = startX + 120 - ac.x;
      const heightAboveAim = Math.max(0, ac.y - elev - 2.0);
      const glideAngle =
        distToAim > 18
          ? Math.atan2(heightAboveAim, distToAim) * RAD_TO_DEG
          : 3.2;

      const boxW = 24;
      const boxH = 6.5;
      const boxX = papiBaseX - boxW * 0.5;
      const boxY = sy - boxH - 2.5;

      ctx.strokeStyle = '#64748B';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(boxX + 4, sy);
      ctx.lineTo(boxX + 4, boxY + boxH);
      ctx.moveTo(boxX + boxW - 4, sy);
      ctx.lineTo(boxX + boxW - 4, boxY + boxH);
      ctx.stroke();

      ctx.fillStyle = '#0B1320';
      ctx.fillRect(boxX, boxY, boxW, boxH);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 0.8;
      ctx.strokeRect(boxX, boxY, boxW, boxH);

      // 4 authentic ICAO PAPI transition angles (3.0-3.5 deg = 2 White + 2 Red = ON GLIDESLOPE)
      const angles = [2.4, 2.9, 3.6, 4.2];
      for (let i = 0; i < 4; i += 1) {
        const isWhite = glideAngle >= angles[i];
        const lx = boxX + 3.8 + i * 5.4;
        const ly = boxY + boxH * 0.5;
        ctx.fillStyle = isWhite ? 'rgba(224, 242, 254, 0.30)' : 'rgba(239, 68, 68, 0.30)';
        ctx.beginPath();
        ctx.arc(lx, ly, 3.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = isWhite ? PALETTE.white : '#EF4444';
        ctx.beginPath();
        ctx.arc(lx, ly, 1.65, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // 9. Clean Distance Ticks (every 250m) & Typographic Runway Designator tucked below subgrade
  ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
  for (let d = 250; d < endX - startX - 100; d += 250) {
    const mx = worldToScreenX(startX + d, vp);
    if (mx > 12 && mx < width - 12) {
      ctx.fillRect(mx - 0.5, sy + deckH + subH + 1, 1, 3.5);
    }
  }

  if (sx1 > -60 && sx1 < width + 20) {
    ctx.fillStyle = '#94A3B8';
    ctx.font = `700 8px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText(label, Math.max(14, sx1 + 4), sy + deckH + subH + 11);
  }

  ctx.restore();
}

function drawAircraft(
  ctx: CanvasRenderingContext2D,
  world: FlightWorld,
  vp: ViewportCamera
): void {
  const ac = world.aircraft;
  const sx = worldToScreenX(ac.x, vp);
  const sy = worldToScreenY(ac.y, vp);

  // Subtle cosmetic stall buffet jitter
  const sep = ac.onGround ? 0 : Math.max(0, ac.forces.flowSeparation - 0.35);
  const buffetY = sep > 0 ? Math.sin(world.simTime * 54) * sep * 2.0 : 0;

  // Guarantee crisp silhouette legibility even when zoomed out at cruise altitude
  const s = Math.max(vp.zoom, 2.75);
  const gearIntact = ac.landingGearCondition > 0.15;
  const mainComp = ac.contacts[0]?.compression ?? 0;
  const noseComp = ac.contacts[1]?.compression ?? 0;

  // Keep tire bottoms strictly flush on the runway when silhouette scale s > vp.zoom near ground
  const nearGroundBlend = clamp(1 - (ac.agl - 2.0) / 10, 0, 1);
  const gearReachM = gearIntact ? Math.max(1.2, 2.15 - Math.min(mainComp, noseComp)) : 1.1;
  const groundLiftPx = s > vp.zoom ? (s - vp.zoom) * gearReachM * nearGroundBlend : 0;

  ctx.save();
  ctx.translate(sx, sy + buffetY - groundLiftPx);
  ctx.rotate(-ac.theta);

  // Ground shadow right below aircraft when close to runway surface
  if (ac.agl < 28 && !ac.crashed) {
    ctx.save();
    ctx.rotate(ac.theta);
    const shadowAlpha = clamp((1 - ac.agl / 28) * 0.42, 0, 0.42);
    const shadowY = ac.agl * vp.zoom + groundLiftPx;
    ctx.fillStyle = '#030812';
    ctx.globalAlpha = shadowAlpha;
    ctx.beginPath();
    ctx.ellipse(0, shadowY, 7.6 * s * (1 - ac.agl * 0.014), 1.4 * s * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 0. Forward Cool-White Landing Headlight Beam when gear is deployed at night
  const gearVis = gearIntact ? ac.gearDeploy : 0;
  if (gearVis > 0.55 && !ac.crashed) {
    ctx.save();
    const beamLen = (18 + clamp(ac.airspeed * 0.14, 0, 12)) * s;
    const beamGrad = ctx.createLinearGradient(5.2 * s, 0.85 * s, 5.2 * s + beamLen, 3.6 * s);
    beamGrad.addColorStop(0, 'rgba(224, 242, 254, 0.28)');
    beamGrad.addColorStop(0.55, 'rgba(186, 230, 253, 0.10)');
    beamGrad.addColorStop(1, 'rgba(186, 230, 253, 0)');
    ctx.fillStyle = beamGrad;
    ctx.beginPath();
    ctx.moveTo(5.1 * s, 0.72 * s);
    ctx.lineTo(5.2 * s + beamLen, -0.6 * s);
    ctx.lineTo(5.2 * s + beamLen, 5.2 * s);
    ctx.lineTo(4.7 * s, 1.15 * s);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // 1. Retractable Metallic Landing Gear Struts & Dual-Detail Tires
  if (gearVis > 0.04) {
    const mainWheelY = (0.75 + (1.40 - mainComp) * gearVis) * s;
    const noseWheelY = (0.75 + (1.40 - noseComp) * gearVis) * s;
    const wheelR = Math.max(1.7, 0.35 * s) * clamp(gearVis * 1.25, 0, 1);
    const noseWheelR = wheelR * 0.84;

    // Chrome-silver oleo struts + diagonal drag brace
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = Math.max(1.3, 0.24 * s);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-0.65 * s, 0.70 * s);
    ctx.lineTo(-0.65 * s, mainWheelY - wheelR);
    ctx.moveTo(4.55 * s, 0.70 * s);
    ctx.lineTo(4.55 * s, noseWheelY - noseWheelR);
    ctx.stroke();

    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = Math.max(0.9, 0.14 * s);
    ctx.beginPath();
    ctx.moveTo(-0.65 * s, mainWheelY - wheelR * 1.6);
    ctx.lineTo(0.25 * s, 0.75 * s);
    ctx.moveTo(4.55 * s, noseWheelY - noseWheelR * 1.5);
    ctx.lineTo(3.95 * s, 0.75 * s);
    ctx.stroke();

    // Rubber tires + metallic silver hubs
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.arc(-0.65 * s, mainWheelY - wheelR, wheelR, 0, Math.PI * 2);
    ctx.arc(4.55 * s, noseWheelY - noseWheelR, noseWheelR, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#94A3B8';
    ctx.beginPath();
    ctx.arc(-0.65 * s, mainWheelY - wheelR, wheelR * 0.42, 0, Math.PI * 2);
    ctx.arc(4.55 * s, noseWheelY - noseWheelR, noseWheelR * 0.42, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. Jet Exhaust Shimmer, High-Altitude Contrail, & Reverse Thrust Deflector Jets
  if (ac.engineRunning && ac.rpm > 0.05 && !ac.crashed) {
    ctx.save();
    if (ac.reverseThrust) {
      // Forward-deflected cool sky-cyan reverse thrust air jets (zero yellow)
      ctx.strokeStyle = '#38BDF8';
      ctx.globalAlpha = 0.34 + ac.rpm * 0.36;
      ctx.lineWidth = Math.max(1.3, 0.28 * s);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0.95 * s, 0.55 * s);
      ctx.lineTo(3.1 * s, -0.85 * s);
      ctx.moveTo(0.95 * s, 1.10 * s);
      ctx.lineTo(3.1 * s, 2.25 * s);
      ctx.stroke();
    } else {
      // Crisp translucent jet exhaust & subtle cool-white contrail streaming aft
      const plumeLen = (2.4 + ac.rpm * 6.5 + clamp(ac.airspeed * 0.06, 0, 5)) * s;
      const plumeGrad = ctx.createLinearGradient(-1.1 * s, 0.92 * s, -1.1 * s - plumeLen, 0.92 * s);
      plumeGrad.addColorStop(0, `rgba(186, 230, 253, ${(0.28 + ac.rpm * 0.34).toFixed(2)})`);
      plumeGrad.addColorStop(0.45, `rgba(224, 242, 254, ${(0.12 + ac.rpm * 0.16).toFixed(2)})`);
      plumeGrad.addColorStop(1, 'rgba(224, 242, 254, 0)');
      ctx.strokeStyle = plumeGrad;
      ctx.lineWidth = Math.max(1.6, 0.42 * s);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-1.05 * s, 0.92 * s);
      ctx.lineTo(-1.05 * s - plumeLen, 0.92 * s);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 3. Sculpted Swept Vertical Tailfin (Midnight-Cobalt Livery + Pearl-White Lunar Chevron)
  const tailGrad = ctx.createLinearGradient(-7.8 * s, -3.9 * s, -3.5 * s, -0.3 * s);
  tailGrad.addColorStop(0, ac.crashed ? '#475569' : '#2563EB');
  tailGrad.addColorStop(1, ac.crashed ? '#334155' : '#1E3A8A');
  ctx.fillStyle = tailGrad;
  ctx.beginPath();
  ctx.moveTo(-5.1 * s, -0.35 * s);
  ctx.lineTo(-8.2 * s, -3.85 * s);
  ctx.lineTo(-6.35 * s, -3.85 * s);
  ctx.quadraticCurveTo(-4.7 * s, -1.85 * s, -3.2 * s, -0.55 * s);
  ctx.closePath();
  ctx.fill();

  // Crisp pearl-white & ice-blue swept tail livery ribbon
  if (!ac.crashed) {
    ctx.fillStyle = '#F8FAFC';
    ctx.beginPath();
    ctx.moveTo(-5.95 * s, -1.35 * s);
    ctx.lineTo(-7.55 * s, -3.35 * s);
    ctx.lineTo(-6.85 * s, -3.35 * s);
    ctx.lineTo(-5.25 * s, -1.35 * s);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#38BDF8';
    ctx.beginPath();
    ctx.moveTo(-5.15 * s, -1.35 * s);
    ctx.lineTo(-6.75 * s, -3.35 * s);
    ctx.lineTo(-6.40 * s, -3.35 * s);
    ctx.lineTo(-4.80 * s, -1.35 * s);
    ctx.closePath();
    ctx.fill();
  }

  // 4. Moving Horizontal Stabilizer Trim + Elevator Surface
  ctx.save();
  ctx.translate(-6.9 * s, -0.45 * s);
  ctx.rotate(ac.elevator * 0.40 + ac.pitchTrim * 0.14);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = Math.max(1.6, 0.30 * s);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0.95 * s, 0);
  ctx.lineTo(-1.35 * s, 0);
  ctx.stroke();
  ctx.restore();

  // 5. Gleaming Metallic Pearl-White Commercial Fuselage (moonlit top crown + cobalt lower cheatline)
  const drawFuselagePath = () => {
    ctx.beginPath();
    ctx.moveTo(7.55 * s, 0.28 * s);
    ctx.bezierCurveTo(7.1 * s, -0.58 * s, 5.7 * s, -1.12 * s, 3.8 * s, -1.14 * s);
    ctx.lineTo(-4.6 * s, -0.94 * s);
    ctx.lineTo(-8.1 * s, -0.26 * s);
    ctx.lineTo(-7.85 * s, 0.46 * s);
    ctx.lineTo(-3.4 * s, 1.06 * s);
    ctx.lineTo(4.7 * s, 1.06 * s);
    ctx.bezierCurveTo(6.5 * s, 1.02 * s, 7.45 * s, 0.72 * s, 7.55 * s, 0.28 * s);
    ctx.closePath();
  };

  const bodyGrad = ctx.createLinearGradient(0, -1.15 * s, 0, 1.12 * s);
  if (ac.crashed) {
    bodyGrad.addColorStop(0, '#94A3B8');
    bodyGrad.addColorStop(1, '#334155');
  } else {
    bodyGrad.addColorStop(0, '#FFFFFF');
    bodyGrad.addColorStop(0.42, '#F1F5F9');
    bodyGrad.addColorStop(0.74, '#CBD5E1');
    bodyGrad.addColorStop(1, '#64748B');
  }
  drawFuselagePath();
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  // Clipped fuselage livery details (cobalt belly stripe + dorsal moonlit specular rim)
  ctx.save();
  drawFuselagePath();
  ctx.clip();

  if (!ac.crashed) {
    // Sleek deep-cobalt belly cheatline running nose-to-tail
    ctx.fillStyle = '#1E3A8A';
    ctx.fillRect(-8.2 * s, 0.50 * s, 16.0 * s, 0.72 * s);
    ctx.fillStyle = '#38BDF8';
    ctx.fillRect(-8.2 * s, 0.36 * s, 15.8 * s, 0.14 * s);

    // Subtle metallic nose radome seam
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.35)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(6.35 * s, -0.65 * s);
    ctx.lineTo(6.15 * s, 0.95 * s);
    ctx.stroke();
  }
  ctx.restore();

  // Crisp subtle metallic fuselage outline & moonlit upper spine highlight
  drawFuselagePath();
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.42)';
  ctx.lineWidth = 0.8;
  ctx.stroke();

  if (!ac.crashed) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(4.0 * s, -1.04 * s);
    ctx.lineTo(-4.4 * s, -0.86 * s);
    ctx.stroke();
  }

  // 6. Sleek Obsidian Cockpit Windshield + Cool Ice-Blue Illuminated Cabin Windows
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.moveTo(6.18 * s, -0.14 * s);
  ctx.lineTo(5.05 * s, -0.82 * s);
  ctx.lineTo(4.25 * s, -0.82 * s);
  ctx.lineTo(4.25 * s, -0.14 * s);
  ctx.closePath();
  ctx.fill();

  // Subtle cyan flight-deck glass reflection glint
  if (!ac.crashed) {
    ctx.fillStyle = 'rgba(125, 211, 252, 0.65)';
    ctx.beginPath();
    ctx.moveTo(5.85 * s, -0.24 * s);
    ctx.lineTo(5.12 * s, -0.70 * s);
    ctx.lineTo(4.78 * s, -0.70 * s);
    ctx.lineTo(5.45 * s, -0.24 * s);
    ctx.closePath();
    ctx.fill();
  }

  // Row of 7 crisp illuminated passenger windows (cool ice-white, ZERO yellow)
  const winW = Math.max(1.4, 0.50 * s);
  const winH = Math.max(1.15, 0.36 * s);
  for (let i = 0; i < 7; i += 1) {
    const wx = (3.25 - i * 0.98) * s;
    const wy = -0.52 * s;
    ctx.fillStyle = ac.crashed ? '#334155' : '#0F172A';
    ctx.fillRect(wx - 0.35, wy - 0.35, winW + 0.7, winH + 0.7);
    ctx.fillStyle = ac.crashed ? '#475569' : '#E0F2FE';
    ctx.fillRect(wx, wy, winW, winH);
  }

  // 7. Swept Main Wing, Upturned Cobalt Winglet, Flaps, Spoilers & Under-Wing Turbofan Pod
  // Main wing fairing & swept profile
  const wingGrad = ctx.createLinearGradient(0, 0.05 * s, 0, 0.85 * s);
  wingGrad.addColorStop(0, '#E2E8F0');
  wingGrad.addColorStop(1, '#64748B');
  ctx.fillStyle = wingGrad;
  ctx.beginPath();
  ctx.moveTo(2.45 * s, 0.14 * s);
  ctx.lineTo(-2.65 * s, 0.38 * s);
  ctx.lineTo(-2.45 * s, 0.82 * s);
  ctx.lineTo(2.55 * s, 0.58 * s);
  ctx.closePath();
  ctx.fill();

  // Sleek upturned wingtip winglet accent
  if (!ac.crashed) {
    ctx.fillStyle = '#2563EB';
    ctx.beginPath();
    ctx.moveTo(-2.35 * s, 0.40 * s);
    ctx.lineTo(-2.95 * s, -0.35 * s);
    ctx.lineTo(-2.55 * s, -0.35 * s);
    ctx.lineTo(-1.95 * s, 0.42 * s);
    ctx.closePath();
    ctx.fill();
  }

  // Under-wing sculpted turbofan jet engine nacelle
  ctx.fillStyle = '#CBD5E1';
  ctx.beginPath();
  ctx.roundRect(-0.95 * s, 0.55 * s, 2.55 * s, 0.76 * s, 0.32 * s);
  ctx.fill();
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 0.75;
  ctx.stroke();

  // Metallic silver engine intake lip & dark turbine fan core
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(1.36 * s, 0.56 * s, 0.24 * s, 0.74 * s);
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(1.48 * s, 0.62 * s, 0.14 * s, 0.62 * s);
  // Metallic aft exhaust cone
  ctx.fillStyle = '#475569';
  ctx.beginPath();
  ctx.moveTo(-0.95 * s, 0.64 * s);
  ctx.lineTo(-1.32 * s, 0.78 * s);
  ctx.lineTo(-1.32 * s, 1.08 * s);
  ctx.lineTo(-0.95 * s, 1.22 * s);
  ctx.closePath();
  ctx.fill();

  // Animated Fowler Trailing-Edge Flaps (sky-blue highlight)
  if (ac.flaps > 0.03) {
    ctx.save();
    ctx.translate(-2.45 * s, 0.60 * s);
    ctx.rotate(-ac.flaps * 0.62);
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = Math.max(1.4, 0.26 * s);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-1.42 * s * (0.4 + 0.6 * ac.flaps), 0);
    ctx.stroke();
    ctx.restore();
  }

  // Animated Upper-Wing Speedbrakes / Spoilers (cool sky-cyan, zero yellow)
  if (ac.spoilers > 0.04) {
    ctx.save();
    ctx.translate(-0.25 * s, 0.14 * s);
    ctx.rotate(ac.spoilers * 0.78);
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = Math.max(1.4, 0.26 * s);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-1.3 * s, 0);
    ctx.stroke();
    ctx.restore();
  }

  // 8. Authentic Nighttime Aviation Strobe & Anti-Collision Beacons
  if (!ac.crashed) {
    const strobeCycle = world.simTime % 1.35;
    const strobeOn =
      (strobeCycle >= 0 && strobeCycle < 0.07) ||
      (strobeCycle >= 0.14 && strobeCycle < 0.21);
    const beaconPulse = Math.sin(world.simTime * 4.4) > 0.68;

    // Dorsal red anti-collision beacon
    if (beaconPulse) {
      ctx.fillStyle = 'rgba(239, 68, 68, 0.35)';
      ctx.beginPath();
      ctx.arc(0.4 * s, -1.16 * s, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#EF4444';
      ctx.beginPath();
      ctx.arc(0.4 * s, -1.16 * s, 1.35, 0, Math.PI * 2);
      ctx.fill();
    }

    // Crisp double-flash white tail/wingtip strobe
    if (strobeOn) {
      ctx.fillStyle = 'rgba(224, 242, 254, 0.42)';
      ctx.beginPath();
      ctx.arc(-8.1 * s, -0.20 * s, 4.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(-8.1 * s, -0.20 * s, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 9. Airflow separation visual indicator during stall
  if (sep > 0.12 && !ac.crashed) {
    ctx.strokeStyle = '#FB7185';
    ctx.globalAlpha = clamp(sep * 0.85, 0.22, 0.85);
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    for (let k = 0; k < 2; k += 1) {
      const yOff = (-1.45 - k * 0.55) * s;
      ctx.moveTo(1.2 * s, yOff);
      ctx.quadraticCurveTo(
        -0.5 * s,
        yOff + Math.sin(world.simTime * 28 + k * 2) * 0.45 * s,
        -2.9 * s,
        yOff - 0.3 * s
      );
    }
    ctx.stroke();
  }

  ctx.restore();

  // 10. Subtle Flight Director (FD) pitch command caret ahead of nose when AP/FD is active
  if (
    world.autopilot.flightDirector &&
    (world.autopilot.engaged || world.autopilot.autoThrottle) &&
    !world.miltron.enabled &&
    !ac.onGround &&
    !ac.crashed
  ) {
    ctx.save();
    ctx.translate(sx, sy + buffetY - groundLiftPx);
    ctx.rotate(-world.autopilot.fdPitchRad);
    const fdDist = Math.max(28, 10.8 * s);
    ctx.strokeStyle = '#38BDF8';
    ctx.globalAlpha = 0.82;
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(fdDist - 4, -3.5);
    ctx.lineTo(fdDist + 2, 0);
    ctx.lineTo(fdDist - 4, 3.5);
    ctx.stroke();
    ctx.restore();
  }
}

function drawDebugOverlay(
  ctx: CanvasRenderingContext2D,
  world: FlightWorld,
  vp: ViewportCamera
): void {
  const ac = world.aircraft;
  const sx = worldToScreenX(ac.x, vp);
  const sy = worldToScreenY(ac.y, vp);
  const forceScale = 0.00095;

  const drawVector = (fx: number, fy: number, color: string, label: string) => {
    const dx = fx * forceScale;
    const dy = -fy * forceScale;
    if (Math.hypot(dx, dy) < 3) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + dx, sy + dy);
    ctx.stroke();
    ctx.font = `700 8px ${FONT_MONO}`;
    ctx.fillText(label, sx + dx + 3, sy + dy);
    ctx.restore();
  };

  drawVector(ac.forces.lift.x, ac.forces.lift.y, PALETTE.accent, 'L');
  drawVector(ac.forces.drag.x, ac.forces.drag.y, PALETTE.advisory, 'D');
  drawVector(ac.forces.thrust.x, ac.forces.thrust.y, '#059669', 'T');
  drawVector(ac.forces.gravity.x, ac.forces.gravity.y, PALETTE.muted, 'G');

  ctx.save();
  ctx.strokeStyle = '#0891B2';
  ctx.lineWidth = 1.3;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(sx + ac.vx * 0.65, sy - ac.vy * 0.65);
  ctx.stroke();

  ctx.strokeStyle = ac.forces.timeToTerrainImpact < 3 ? PALETTE.alert : PALETTE.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  for (let t = 0.5; t <= 4.5; t += 0.5) {
    ctx.lineTo(
      worldToScreenX(ac.x + ac.vx * t, vp),
      worldToScreenY(ac.y + ac.vy * t, vp)
    );
  }
  ctx.stroke();
  ctx.setLineDash([]);

  // Center of Mass crosshair
  ctx.strokeStyle = PALETTE.ink;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(sx - 5, sy);
  ctx.lineTo(sx + 5, sy);
  ctx.moveTo(sx, sy - 5);
  ctx.lineTo(sx, sy + 5);
  ctx.stroke();

  // Contact points
  for (const cp of ac.contacts) {
    const cx = worldToScreenX(cp.worldX, vp);
    const cy = worldToScreenY(cp.worldY, vp);
    ctx.fillStyle = cp.inContact ? PALETTE.alert : '#16A34A';
    ctx.beginPath();
    ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Clean white debug card (consistent with white theme)
  const bx = 12;
  const by = 48;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
  ctx.strokeStyle = PALETTE.border;
  ctx.lineWidth = 1;
  ctx.fillRect(bx, by, 158, 66);
  ctx.strokeRect(bx, by, 158, 66);

  ctx.fillStyle = PALETTE.ink;
  ctx.font = `500 8.5px ${FONT_MONO}`;
  ctx.textAlign = 'left';
  ctx.fillText(
    `AoA ${(ac.angleOfAttack * RAD_TO_DEG).toFixed(1)}°  CL ${ac.forces.liftCoeff.toFixed(2)}  CD ${ac.forces.dragCoeff.toFixed(3)}`,
    bx + 6,
    by + 13
  );
  ctx.fillText(
    `n ${ac.loadFactor.toFixed(2)}G  Sep ${(ac.forces.flowSeparation * 100).toFixed(0)}%  m ${Math.round(ac.mass)}kg`,
    bx + 6,
    by + 26
  );
  ctx.fillText(
    `Vair ${ac.airspeed.toFixed(1)}  Vgnd ${ac.groundSpeed.toFixed(1)} m/s`,
    bx + 6,
    by + 39
  );
  ctx.fillText(
    `Wind ${ac.forces.wind.x.toFixed(1)},${ac.forces.wind.y.toFixed(1)}  Clr ${ac.forces.predictedClearance.toFixed(0)}m`,
    bx + 6,
    by + 52
  );
  ctx.fillText(
    `Gear ${(ac.landingGearCondition * 100).toFixed(0)}%  Eng ${(ac.engineCondition * 100).toFixed(0)}%`,
    bx + 6,
    by + 63
  );
  ctx.restore();
}

function drawWhiteModalCard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  borderColor: string = PALETTE.border
): void {
  ctx.save();
  ctx.shadowColor = 'rgba(15, 23, 42, 0.11)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.98)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.stroke();
  ctx.restore();
}

/**
 * Returns the exact screen-space rectangle of the Infinity Mode ATC Tower button
 * that replaces the FUEL bar in the bottom HUD strip.
 */
export function getInfinityAtcSlotRect(
  width: number,
  height: number
): { x: number; y: number; w: number; h: number } {
  const edge = 12;
  const barH = 30;
  const barY = height - barH;
  const innerW = width - edge * 2;
  const gaugeGap = 10;
  const cabColW = 48;
  const availW = innerW - cabColW - gaugeGap * 3;
  const segW = Math.max(40, availW / 3);
  return {
    x: edge + segW + gaugeGap,
    y: barY + 3,
    w: segW,
    h: barH - 6,
  };
}

function drawInfinityAtcSlot(
  ctx: CanvasRenderingContext2D,
  world: FlightWorld,
  rect: { x: number; y: number; w: number; h: number }
): void {
  const inf = world.infinity;
  if (!inf) return;
  const atc = inf.atc;
  const active = atc.requested;
  const cleared = atc.status === 'cleared-to-land';
  const goAround = atc.status === 'go-around';

  const bg = goAround
    ? '#FFF1F2'
    : cleared
      ? '#ECFDF5'
      : active
        ? '#EFF6FF'
        : '#F8FAFC';
  const border = goAround
    ? '#FDA4AF'
    : cleared
      ? '#6EE7B7'
      : active
        ? '#93C5FD'
        : '#CBD5E1';
  const fg = goAround
    ? PALETTE.advisory
    : cleared
      ? PALETTE.cleared
      : active
        ? PALETTE.accent
        : PALETTE.ink;

  ctx.save();
  ctx.fillStyle = bg;
  ctx.strokeStyle = border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(rect.x, rect.y, rect.w, rect.h, 7);
  ctx.fill();
  ctx.stroke();

  // Compact architectural ATC Control Tower silhouette icon (left side of button)
  const ix = rect.x + 11;
  const baseY = rect.y + rect.h - 4;
  ctx.fillStyle = fg;
  // Tapered shaft
  ctx.beginPath();
  ctx.moveTo(ix - 2.6, baseY);
  ctx.lineTo(ix - 1.4, baseY - 9.5);
  ctx.lineTo(ix + 1.4, baseY - 9.5);
  ctx.lineTo(ix + 2.6, baseY);
  ctx.closePath();
  ctx.fill();
  // Cantilevered cab
  ctx.beginPath();
  ctx.moveTo(ix - 3.6, baseY - 9.5);
  ctx.lineTo(ix - 4.6, baseY - 13.5);
  ctx.lineTo(ix + 4.6, baseY - 13.5);
  ctx.lineTo(ix + 3.6, baseY - 9.5);
  ctx.closePath();
  ctx.fill();
  // Antenna mast
  ctx.strokeStyle = fg;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(ix, baseY - 13.5);
  ctx.lineTo(ix, baseY - 16.5);
  ctx.stroke();
  // Radio wave arc when landing request is active
  if (active) {
    ctx.strokeStyle = fg;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.arc(ix, baseY - 15.5, 3.2, -Math.PI * 0.85, -Math.PI * 0.15);
    ctx.stroke();
  }

  // Concise status text (right of tower icon)
  const label = atc.statusTag || 'ATC';
  ctx.fillStyle = fg;
  ctx.font = `800 7.6px ${FONT_MONO}`;
  ctx.textAlign = 'center';
  ctx.fillText(label, rect.x + 18 + (rect.w - 20) * 0.5, rect.y + rect.h * 0.5 + 2.8, rect.w - 22);
  ctx.restore();
}

function drawInstrumentationHud(
  ctx: CanvasRenderingContext2D,
  world: FlightWorld,
  width: number,
  height: number
): void {
  const ac = world.aircraft;
  const t = world.terrain;
  const inf = world.infinity;
  const pax = world.passengerSummary;
  const edge = 12;

  const iasKnots = Math.round(ac.airspeed * MPS_TO_KNOTS);
  const aglMeters = Math.max(0, Math.round(ac.agl));
  const vsiMps = ac.verticalSpeed;

  let distLabel = 'DIST';
  let distText: string;
  if (inf) {
    if (inf.atc.assignedAirport && t.hasAssignedArrival) {
      distLabel = inf.atc.assignedAirport.code;
      const distToApt = Math.max(0, t.arrivalStart - ac.x);
      distText =
        ac.x >= t.arrivalStart && ac.x <= t.arrivalEnd
          ? 'RWY'
          : distToApt >= 1000
            ? `${(distToApt / 1000).toFixed(1)}KM`
            : `${Math.round(distToApt)}M`;
    } else {
      const hh = Math.floor(inf.clock.hourOfDay) % 24;
      const mm = Math.floor((inf.clock.hourOfDay - Math.floor(inf.clock.hourOfDay)) * 60);
      distLabel = `${hh.toString().padStart(2, '0')}:${mm.toString().padStart(2, '0')}`;
      distText =
        inf.stats.distanceMeters < 50
          ? 'ENDLESS'
          : `${(inf.stats.distanceMeters / 1000).toFixed(1)}KM`;
    }
  } else {
    const distMeters = Math.max(0, t.arrivalStart - ac.x);
    distText =
      ac.x >= t.arrivalStart && ac.x <= t.arrivalEnd
        ? 'RWY'
        : distMeters >= 1000
          ? `${(distMeters / 1000).toFixed(1)}KM`
          : `${Math.round(distMeters)}M`;
  }

  ctx.save();

  // 1. Clean-White Top Telemetry Strip with concise abbreviated instrument labels
  const topH = 38;
  ctx.fillStyle = PALETTE.white;
  ctx.fillRect(0, 0, width, topH);
  ctx.fillStyle = PALETTE.hairline;
  ctx.fillRect(0, topH, width, 1);

  const innerW = width - edge * 2;
  const colW = innerW / 4;
  const items = [
    { label: 'SPD', value: `${iasKnots} KT`, alert: world.warnings.active.OVERSPEED },
    {
      label: 'ALT',
      value: `${aglMeters} M`,
      alert: world.warnings.active.TERRAIN || world.warnings.active.PULL_UP,
    },
    {
      label: 'V/S',
      value: `${vsiMps >= 0 ? '+' : ''}${vsiMps.toFixed(1)}`,
      alert: world.warnings.active.SINK_RATE || world.warnings.active.DONT_SINK,
    },
    { label: distLabel, value: distText, alert: false },
  ];

  for (let i = 0; i < items.length; i += 1) {
    const cx = edge + colW * (i + 0.5);
    const it = items[i];

    if (i > 0) {
      ctx.fillStyle = PALETTE.hairline;
      ctx.fillRect(edge + colW * i, 7, 1, topH - 14);
    }

    ctx.textAlign = 'center';
    ctx.fillStyle = it.alert ? PALETTE.alert : PALETTE.muted;
    ctx.font = `700 7px ${FONT_MONO}`;
    ctx.fillText(it.label, cx, 12.5);

    ctx.fillStyle = it.alert ? PALETTE.alert : PALETTE.ink;
    ctx.font = `700 11px ${FONT_MONO}`;
    ctx.fillText(it.value, cx, 27.5, colW - 6);
  }

  // Subtle route/day-cycle progress bar along bottom edge of top strip
  const progress = inf
    ? inf.atc.assignedAirport && t.hasAssignedArrival
      ? clamp(1 - Math.max(0, t.arrivalStart - ac.x) / 9000, 0, 1)
      : clamp(inf.clock.hourOfDay / 24, 0, 1)
    : clamp((ac.x - t.departureStart) / Math.max(1, t.arrivalEnd - t.departureStart), 0, 1);
  ctx.fillStyle = inf && inf.atc.assignedAirport ? PALETTE.cleared : PALETTE.accent;
  ctx.fillRect(0, topH - 1.5, width * progress, 1.5);

  // 2. Single-Slot Upper White Modal Card (Strict Hierarchy: WARNING > TCAS > NOTICE > ROUTE > ATC)
  const activeWarnings = getActiveWarningsSorted(world.warnings);
  const activeTcas =
    inf &&
    (inf.tcas.activeType !== 'NONE' || inf.tcas.clearBannerTimer > 0) &&
    inf.tcas.bannerText.length > 0
      ? inf.tcas
      : null;

  if (activeWarnings.length > 0) {
    const topId: WarningId = activeWarnings[0];
    const def = WARNING_DEFINITIONS[topId];
    const isCritical = def.severity === 'critical';
    const pulse = 0.72 + 0.28 * Math.sin(world.simTime * 11);

    const cardW = Math.min(innerW, 256);
    const cardH = 38;
    const cardX = (width - cardW) * 0.5;
    const cardY = topH + 9;
    const textColor = isCritical ? PALETTE.alert : PALETTE.advisory;
    const borderColor = isCritical ? 'rgba(220, 38, 38, 0.34)' : 'rgba(190, 18, 60, 0.28)';

    drawWhiteModalCard(ctx, cardX, cardY, cardW, cardH, borderColor);

    ctx.save();
    ctx.globalAlpha = isCritical ? pulse : 1;
    ctx.textAlign = 'center';
    ctx.fillStyle = textColor;
    ctx.font = `700 7.5px ${FONT_MONO}`;
    ctx.fillText(isCritical ? 'MASTER WARNING' : 'CAUTION ADVISORY', width * 0.5, cardY + 13);
    ctx.restore();

    ctx.textAlign = 'center';
    ctx.fillStyle = textColor;
    ctx.font = `800 11.5px ${FONT_MONO}`;
    ctx.fillText(def.text, width * 0.5, cardY + 29, cardW - 20);
  } else if (activeTcas) {
    const isClear = activeTcas.activeType === 'CLEAR_OF_CONFLICT' || activeTcas.clearBannerTimer > 0;
    const isRa =
      !isClear &&
      (activeTcas.activeType === 'CLIMB' ||
        activeTcas.activeType === 'DESCEND' ||
        activeTcas.activeType === 'MAINTAIN_VS');
    const cardW = Math.min(innerW, 268);
    const cardH = 38;
    const cardX = (width - cardW) * 0.5;
    const cardY = topH + 9;
    const textColor = isClear ? PALETTE.cleared : isRa ? PALETTE.alert : PALETTE.advisory;
    const borderColor = isClear
      ? 'rgba(5, 150, 105, 0.32)'
      : isRa
        ? 'rgba(220, 38, 38, 0.36)'
        : 'rgba(190, 18, 60, 0.28)';

    drawWhiteModalCard(ctx, cardX, cardY, cardW, cardH, borderColor);

    ctx.textAlign = 'center';
    ctx.fillStyle = textColor;
    ctx.font = `700 7.5px ${FONT_MONO}`;
    ctx.fillText(
      isClear ? 'TCAS RESOLUTION' : isRa ? 'TCAS RESOLUTION ADVISORY' : 'TCAS TRAFFIC ADVISORY',
      width * 0.5,
      cardY + 13
    );

    ctx.font = `800 10.5px ${FONT_MONO}`;
    ctx.fillText(activeTcas.bannerText, width * 0.5, cardY + 29, cardW - 20);
  } else if (world.hudNotice) {
    const notice = world.hudNotice;
    const fadeAlpha = clamp(notice.timer / 0.35, 0, 1);
    const cardW = Math.min(innerW, 268);
    const cardH = 38;
    const cardX = (width - cardW) * 0.5;
    const cardY = topH + 9;

    const priorityColor =
      notice.severity === 'critical'
        ? PALETTE.alert
        : notice.severity === 'caution'
          ? PALETTE.advisory
          : notice.severity === 'cleared'
            ? PALETTE.cleared
            : PALETTE.accent;

    ctx.save();
    ctx.globalAlpha = fadeAlpha;
    drawWhiteModalCard(ctx, cardX, cardY, cardW, cardH, PALETTE.border);

    ctx.textAlign = 'center';
    ctx.fillStyle = priorityColor;
    ctx.font = `800 9px ${FONT_MONO}`;
    ctx.fillText(notice.title, width * 0.5, cardY + 15, cardW - 20);

    ctx.fillStyle = PALETTE.graphite;
    ctx.font = `600 8px ${FONT_MONO}`;
    ctx.fillText(notice.detail, width * 0.5, cardY + 28.5, cardW - 20);
    ctx.restore();
  } else if (world.phase === 'ground-prep') {
    const cardW = Math.min(innerW, 248);
    const cardH = 36;
    const cardX = (width - cardW) * 0.5;
    const cardY = topH + 9;

    drawWhiteModalCard(ctx, cardX, cardY, cardW, cardH, PALETTE.border);

    ctx.textAlign = 'left';
    ctx.fillStyle = PALETTE.muted;
    ctx.font = `700 7px ${FONT_MONO}`;
    ctx.fillText(inf ? 'SANDBOX' : 'ROUTE', cardX + 12, cardY + 12.5);

    ctx.fillStyle = PALETTE.ink;
    ctx.font = `700 9.5px ${FONT_MONO}`;
    ctx.fillText(world.scenario.name, cardX + 12, cardY + 26.5, cardW - 96);

    ctx.textAlign = 'right';
    ctx.fillStyle = PALETTE.accent;
    ctx.font = `700 8.5px ${FONT_MONO}`;
    ctx.fillText(
      inf ? 'ENDLESS | NEXT' : `${(world.scenario.routeDistance / 1000).toFixed(1)}KM | NEXT`,
      cardX + cardW - 12,
      cardY + 21.5
    );
  } else if (world.approach.activeAtcMessage) {
    // Clean White Floating ATC Tower Radio Card (no vertical stripe, no circular dots)
    const msg = world.approach.activeAtcMessage;
    const fadeAlpha = clamp(world.approach.activeAtcTimer / 0.45, 0, 1);
    const cardW = Math.min(innerW, 286);
    const cardH = 38;
    const cardX = (width - cardW) * 0.5;
    const cardY = topH + 9;
    const isTx = world.approach.atcTransmittingTimer > 0;

    const accentColor =
      msg.severity === 'cleared'
        ? PALETTE.cleared
        : msg.severity === 'advisory'
          ? PALETTE.advisory
          : PALETTE.accent;

    ctx.save();
    ctx.globalAlpha = fadeAlpha;
    drawWhiteModalCard(ctx, cardX, cardY, cardW, cardH, PALETTE.border);

    ctx.textAlign = 'left';
    ctx.fillStyle = accentColor;
    ctx.font = `700 7.5px ${FONT_MONO}`;
    ctx.fillText(
      `${msg.station} | VHF ${msg.frequency}${isTx ? ' | TX' : ''}`,
      cardX + 12,
      cardY + 13.5,
      cardW - 24
    );

    ctx.fillStyle = msg.severity === 'cleared' ? '#065F46' : msg.severity === 'advisory' ? '#9F1239' : PALETTE.ink;
    ctx.font = `600 8.8px ${FONT_SANS}`;
    ctx.fillText(msg.bannerText, cardX + 12, cardY + 28, cardW - 24);
    ctx.restore();
  }

  // 3. Clean-White Bottom Telemetry Strip with concise abbreviated labels (ZERO circular dots!)
  const barH = 30;
  const barY = height - barH;
  ctx.fillStyle = PALETTE.white;
  ctx.fillRect(0, barY, width, barH);
  ctx.fillStyle = PALETTE.hairline;
  ctx.fillRect(0, barY, width, 1);

  const fuelPct = ac.initialFuelMass > 0 ? clamp(ac.fuelMass / ac.initialFuelMass, 0, 1) : 0;
  const intPct = clamp(ac.structuralIntegrity, 0, 1);

  const gaugeGap = 10;
  const cabColW = 48;
  const availW = innerW - cabColW - gaugeGap * 3;
  const segW = Math.max(40, availW / 3);

  // 3a. Thrust / Reverse bar (unified cobalt/sky-cyan color matching the THR lever directly below)
  const thrLiveFill = ac.reverseThrust
    ? ac.rpm
    : clamp((ac.rpm - 0.06) / 0.94, 0, 1);
  drawLabeledMicroGauge(
    ctx,
    edge,
    barY + 5,
    segW,
    ac.reverseThrust ? 'REV' : 'THR',
    thrLiveFill,
    ac.reverseThrust ? PALETTE.transit : PALETTE.accent,
    ac.reverseThrust ? undefined : ac.throttle
  );

  // 3b. Fuel bar (Standard Modes) OR Interactive ATC Tower Button (Exclusively in Infinity Mode!)
  if (inf) {
    drawInfinityAtcSlot(ctx, world, getInfinityAtcSlotRect(width, height));
  } else {
    drawLabeledMicroGauge(
      ctx,
      edge + segW + gaugeGap,
      barY + 5,
      segW,
      'FUEL',
      fuelPct,
      fuelPct < 0.2 ? PALETTE.alert : PALETTE.graphite
    );
  }

  // 3c. Structural integrity bar
  drawLabeledMicroGauge(
    ctx,
    edge + (segW + gaugeGap) * 2,
    barY + 5,
    segW,
    'STR',
    intPct,
    intPct < 0.5 ? PALETTE.alert : PALETTE.graphite
  );

  // 3d. Cabin text status (NO circular status dot!)
  const cabSevere =
    pax.deceased > 0 ||
    pax.injured > 0 ||
    pax.cabinAudioState === 'screaming' ||
    pax.cabinAudioState === 'panic';
  const cabTense = pax.cabinAudioState === 'nervous' || pax.cabinAudioState === 'gasps';
  const cabX = width - edge - cabColW * 0.5;
  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.muted;
  ctx.font = `700 6.5px ${FONT_MONO}`;
  ctx.fillText('CAB', cabX, barY + 11.5);

  ctx.fillStyle = cabSevere ? PALETTE.alert : cabTense ? PALETTE.advisory : PALETTE.cleared;
  ctx.font = `800 8.5px ${FONT_MONO}`;
  ctx.fillText(cabSevere ? 'ALT' : cabTense ? 'TNS' : 'OK', cabX, barY + 23.5);

  // 4. Clean White Floating GPWS Radio Altimeter Callout Card (centered cleanly above bottom strip)
  if (world.approach.activeRaCallout && !ac.onGround && !ac.crashed) {
    const calloutId = world.approach.activeRaCallout;
    const isAdvisory = calloutId === 'RETARD' || calloutId === '200';
    const labelText = RA_CALLOUT_LABELS[calloutId];
    const raAlpha = clamp(world.approach.activeRaTimer / 0.3, 0, 1);

    ctx.save();
    ctx.globalAlpha = raAlpha;
    ctx.font = `800 9px ${FONT_MONO}`;
    const textW = ctx.measureText(labelText).width;
    const pillW = Math.max(54, textW + 20);
    const pillH = 22;
    const pillX = (width - pillW) * 0.5;
    const pillY = barY - pillH - 7;
    const textColor = isAdvisory ? PALETTE.advisory : PALETTE.ink;

    drawWhiteModalCard(ctx, pillX, pillY, pillW, pillH, PALETTE.border);

    ctx.fillStyle = textColor;
    ctx.textAlign = 'center';
    ctx.fillText(labelText, pillX + pillW * 0.5, pillY + 14.2);
    ctx.restore();
  }

  ctx.restore();
}

function drawLabeledMicroGauge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  label: string,
  actualRatio: number,
  color: string,
  commandedRatio?: number
): void {
  const actual = clamp(actualRatio, 0, 1);
  const displayPct = commandedRatio !== undefined ? clamp(commandedRatio, 0, 1) : actual;
  ctx.save();
  ctx.font = `700 6.8px ${FONT_MONO}`;
  ctx.fillStyle = PALETTE.muted;
  ctx.textAlign = 'left';
  ctx.fillText(label, x, y + 6.5);

  ctx.fillStyle = color;
  ctx.textAlign = 'right';
  ctx.fillText(`${Math.round(displayPct * 100)}%`, x + w, y + 6.5);

  const trackY = y + 12.5;
  const trackH = 4;
  ctx.fillStyle = PALETTE.hairline;
  ctx.beginPath();
  ctx.roundRect(x, trackY, w, trackH, 2);
  ctx.fill();

  // Subtle target preview when engine is still spooling toward commanded lever position
  if (commandedRatio !== undefined) {
    const cmd = clamp(commandedRatio, 0, 1);
    if (cmd > 0.005) {
      ctx.fillStyle = '#BFDBFE';
      ctx.beginPath();
      ctx.roundRect(x, trackY, Math.max(3, w * cmd), trackH, 2);
      ctx.fill();
    }
  }

  if (actual > 0.005) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x, trackY, Math.max(3, w * actual), trackH, 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number
): void {
  const words = text.split(' ');
  let line = '';
  let lineCount = 0;

  for (let i = 0; i < words.length; i += 1) {
    const testLine = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(testLine).width > maxWidth && line) {
      ctx.fillText(line, x, y + lineCount * lineHeight);
      line = words[i];
      lineCount += 1;
      if (lineCount >= maxLines - 1) {
        const rest = words.slice(i).join(' ');
        ctx.fillText(rest, x, y + lineCount * lineHeight, maxWidth);
        return;
      }
    } else {
      line = testLine;
    }
  }
  if (line && lineCount < maxLines) {
    ctx.fillText(line, x, y + lineCount * lineHeight, maxWidth);
  }
}

function drawPostFlightReport(
  ctx: CanvasRenderingContext2D,
  world: FlightWorld,
  width: number,
  height: number
): void {
  const report = world.report;
  if (!report) return;

  ctx.save();
  ctx.fillStyle = PALETTE.white;
  ctx.fillRect(0, 0, width, height);

  const pad = 16;
  const innerW = width - pad * 2;

  const isInfReport = Boolean(report.infinitySandbox && report.infinityStats);
  const outcomeLabel = isInfReport
    ? report.outcome === 'normal_landing'
      ? 'INFINITY ARRIVAL'
      : report.outcome === 'emergency_landing'
        ? 'INFINITY DIVERSION'
        : 'INFINITY INCIDENT'
    : report.outcome === 'normal_landing'
      ? 'NORMAL LANDING'
      : report.outcome === 'emergency_landing'
        ? 'EMERGENCY LANDING'
        : 'CATASTROPHIC CRASH';

  ctx.fillStyle = report.safetyFailed ? PALETTE.alert : PALETTE.ink;
  ctx.font = `700 9px ${FONT_MONO}`;
  ctx.textAlign = 'left';
  ctx.fillText(outcomeLabel, pad, 20);

  ctx.fillStyle = PALETTE.muted;
  ctx.textAlign = 'right';
  ctx.fillText(
    world.reportPage === 0 ? (isInfReport ? '01 / SESSION' : '01 / REPORT') : '02 / LOGBOOK',
    width - pad,
    20
  );

  ctx.fillStyle = PALETTE.hairline;
  ctx.fillRect(pad, 27, innerW, 1);

  if (world.reportPage === 0 && isInfReport && report.infinityStats) {
    const st = report.infinityStats;
    const distKm = (st.distanceMeters / 1000).toFixed(1);
    const avgComfort =
      st.comfortSamples > 0
        ? Math.round((st.comfortSum / st.comfortSamples) * 100)
        : Math.round(report.categories.comfort);

    ctx.fillStyle = PALETTE.ink;
    ctx.font = `800 ${Math.min(36, Math.max(26, width * 0.095))}px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText(`${distKm} KM`, pad, 66);

    const badgeW = 68;
    const badgeH = 34;
    const badgeX = width - pad - badgeW;
    const badgeY = 36;
    ctx.fillStyle = report.safetyFailed ? '#FEF2F2' : '#EFF6FF';
    ctx.strokeStyle = report.safetyFailed ? PALETTE.alert : PALETTE.accent;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(badgeX, badgeY, badgeW, badgeH, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = report.safetyFailed ? PALETTE.alert : PALETTE.accent;
    ctx.font = `800 10px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText('INFINITY', badgeX + badgeW * 0.5, badgeY + 15);
    ctx.font = `600 7.5px ${FONT_MONO}`;
    ctx.fillText('SANDBOX', badgeX + badgeW * 0.5, badgeY + 26.5);

    ctx.fillStyle = PALETTE.muted;
    ctx.font = `600 8px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText(
      report.miltronAssisted
        ? 'MILTRON OPERATED | RECORDS & ACHIEVEMENTS UNCHANGED'
        : 'ENDLESS SANDBOX | RECORDS & ACHIEVEMENTS UNCHANGED',
      pad,
      84,
      innerW
    );

    ctx.fillStyle = PALETTE.hairline;
    ctx.fillRect(pad, 94, innerW, 1);

    const halfW = (innerW - 14) * 0.5;
    const metrics: [string, string][] = [
      ['DURATION', formatDuration(st.flightDurationSec)],
      ['DISTANCE', `${distKm} KM`],
      ['AIRPORTS', `${st.airportsPassed}`],
      ['TCAS RES', `${st.resolvedTrafficConflicts}`],
      ['PEAK ALT', `${Math.round(st.peakAltitudeM)} M`],
      ['MAX SPD', `${Math.round(st.maxSpeedKt)} KT`],
      ['COMFORT', `${avgComfort}%`],
      ['INTEGRITY', `${Math.round(report.aircraftIntegrity)}%`],
      ['PAX SURV', `${report.passengersAlive}/${report.passengersTotal}`],
      ['TD V/S', `${report.touchdownVerticalSpeed.toFixed(1)} m/s`],
    ];

    let curY = 112;
    ctx.font = `600 8.5px ${FONT_MONO}`;
    for (let i = 0; i < metrics.length; i += 1) {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const mx = pad + col * (halfW + 14);
      const my = curY + row * 15.5;
      ctx.fillStyle = PALETTE.muted;
      ctx.textAlign = 'left';
      ctx.fillText(metrics[i][0], mx, my);
      ctx.fillStyle = PALETTE.ink;
      ctx.textAlign = 'right';
      ctx.fillText(metrics[i][1], mx + halfW, my);
    }

    curY += 5 * 15.5 + 10;
    const eventsLabel =
      st.encounteredEvents.length > 0
        ? st.encounteredEvents.slice(0, 5).join(', ').toUpperCase()
        : 'CALM SKIES';
    const phenLabel =
      st.rarePhenomenaSeen.length > 0
        ? st.rarePhenomenaSeen.slice(0, 4).join(', ').toUpperCase()
        : 'NONE OBSERVED';

    const boxH = Math.min(64, Math.max(44, height - curY - 34));
    ctx.fillStyle = PALETTE.alabaster;
    ctx.strokeStyle = PALETTE.border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(pad, curY, innerW, boxH, 7);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = PALETTE.muted;
    ctx.font = `700 7px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText('ATMOSPHERIC CONDITIONS', pad + 10, curY + 13);
    ctx.fillStyle = PALETTE.ink;
    ctx.font = `600 8px ${FONT_MONO}`;
    ctx.fillText(eventsLabel, pad + 10, curY + 25, innerW - 20);

    ctx.fillStyle = PALETTE.muted;
    ctx.font = `700 7px ${FONT_MONO}`;
    ctx.fillText('RARE PHENOMENA WITNESSED', pad + 10, curY + 39);
    ctx.fillStyle = PALETTE.accent;
    ctx.font = `600 8px ${FONT_MONO}`;
    ctx.fillText(phenLabel, pad + 10, curY + 51, innerW - 20);
  } else if (world.reportPage === 0) {
    const ratingStr = `${report.overallRating.toFixed(1)}%`;
    ctx.fillStyle = PALETTE.ink;
    ctx.font = `800 ${Math.min(42, Math.max(30, width * 0.11))}px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText(ratingStr, pad, 72);

    const badgeSize = 44;
    const badgeX = width - pad - badgeSize;
    const badgeY = 36;
    ctx.fillStyle = report.safetyFailed ? '#FEF2F2' : PALETTE.alabaster;
    ctx.strokeStyle = report.safetyFailed ? PALETTE.alert : PALETTE.ink;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(badgeX, badgeY, badgeSize, badgeSize, 4);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = report.safetyFailed ? PALETTE.alert : PALETTE.ink;
    ctx.font = `800 24px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText(report.grade, badgeX + badgeSize * 0.5, badgeY + 30);

    const bestPct = (world.saveData.bestRating / 100).toFixed(1);
    ctx.fillStyle = report.miltronAssisted ? PALETTE.cleared : PALETTE.muted;
    ctx.font = `600 8.2px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText(
      report.miltronAssisted
        ? `MILTRON ASSISTED | NO ACHIEVEMENTS`
        : `BEST ${bestPct}% | ${world.scenario.name}`,
      pad,
      88,
      innerW
    );

    const cats = [
      { label: 'TAKEOFF', val: report.categories.takeoff },
      { label: 'STABILITY', val: report.categories.stability },
      { label: 'COMFORT', val: report.categories.comfort },
      { label: 'MANAGEMENT', val: report.categories.management },
      { label: 'LANDING', val: report.categories.landing },
    ];

    let curY = 102;
    const rowH = Math.min(18, Math.max(14, (height - 235) / 7));
    for (const c of cats) {
      ctx.fillStyle = PALETTE.graphite;
      ctx.font = `600 8px ${FONT_MONO}`;
      ctx.textAlign = 'left';
      ctx.fillText(c.label, pad, curY + 7);

      const barX = pad + 68;
      const barW = Math.max(48, innerW - 102);
      ctx.fillStyle = PALETTE.paper;
      ctx.fillRect(barX, curY + 2, barW, 4);
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(barX, curY + 2, barW * clamp(c.val / 100, 0, 1), 4);

      ctx.fillStyle = PALETTE.ink;
      ctx.textAlign = 'right';
      ctx.fillText(`${Math.round(c.val)}`, width - pad, curY + 7);
      curY += rowH;
    }

    curY += 6;
    ctx.fillStyle = PALETTE.hairline;
    ctx.fillRect(pad, curY, innerW, 1);
    curY += 13;

    const halfW = (innerW - 14) * 0.5;
    const metrics: [string, string][] = [
      ['PAX SURV', `${report.passengersAlive}/${report.passengersTotal}`],
      ['PAX INJ', `${report.passengersInjured}${report.passengersDeceased > 0 ? ` (${report.passengersDeceased} FATAL)` : ''}`],
      ['INTEGRITY', `${Math.round(report.aircraftIntegrity)}%`],
      ['FUEL REM', `${Math.round(report.remainingFuelPercent)}%`],
      ['DURATION', formatDuration(report.flightDuration)],
      ['STALLS', `${report.stallEvents}`],
      ['WARNINGS', `${report.criticalWarnings}`],
      ['MAX LOAD', `${report.maxLoadFactor.toFixed(2)}G`],
      ['TD V/S', `${report.touchdownVerticalSpeed.toFixed(1)} m/s`],
      ['ACHIEV', `${world.saveData.achievements.length}/${ACHIEVEMENTS.length}`],
    ];

    ctx.font = `500 8.5px ${FONT_MONO}`;
    for (let i = 0; i < metrics.length; i += 1) {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const mx = pad + col * (halfW + 14);
      const my = curY + row * 13.5;

      ctx.fillStyle = PALETTE.muted;
      ctx.textAlign = 'left';
      ctx.fillText(metrics[i][0], mx, my);

      ctx.fillStyle = PALETTE.ink;
      ctx.textAlign = 'right';
      ctx.fillText(metrics[i][1], mx + halfW, my);
    }

    curY += 5 * 13.5 + 8;

    const quoteBoxH = Math.min(46, Math.max(32, height - curY - 36));
    ctx.fillStyle = report.safetyFailed ? '#FEF2F2' : PALETTE.alabaster;
    ctx.strokeStyle = report.safetyFailed ? 'rgba(220, 38, 38, 0.28)' : PALETTE.border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(pad, curY, innerW, quoteBoxH, 7);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = report.safetyFailed ? '#991B1B' : PALETTE.ink;
    ctx.font = `${report.safetyFailed ? '600' : 'italic 500'} 9.5px ${FONT_SANS}`;
    ctx.textAlign = 'left';
    const quoteText = report.safetyFailed
      ? report.feedbackComment
      : `"${report.feedbackComment}"`;
    drawWrappedText(ctx, quoteText, pad + 10, curY + 15, innerW - 20, 13, 3);

    if (report.newlyUnlockedAchievements.length > 0 && curY + quoteBoxH + 14 < height - 20) {
      const firstId = report.newlyUnlockedAchievements[0];
      const def = ACHIEVEMENTS.find((a) => a.id === firstId);
      if (def) {
        ctx.fillStyle = PALETTE.accent;
        ctx.font = `700 8.5px ${FONT_MONO}`;
        ctx.textAlign = 'left';
        const more =
          report.newlyUnlockedAchievements.length > 1
            ? ` +${report.newlyUnlockedAchievements.length - 1}`
            : '';
        ctx.fillText(`UNLOCKED: ${def.title.toUpperCase()}${more}`, pad, curY + quoteBoxH + 14);
      }
    }
  } else {
    ctx.fillStyle = PALETTE.muted;
    ctx.font = `600 8px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText('NEXT ROUTE (UP / DOWN)', pad, 42);

    const preset = SCENARIO_PRESETS[world.saveData.selectedScenario] ?? SCENARIO_PRESETS[0];
    ctx.fillStyle = PALETTE.alabaster;
    ctx.strokeStyle = PALETTE.border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(pad, 48, innerW, 24, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = PALETTE.ink;
    ctx.font = `700 9.5px ${FONT_MONO}`;
    ctx.fillText(preset.name, pad + 10, 63);
    ctx.fillStyle = PALETTE.muted;
    ctx.font = `500 8px ${FONT_MONO}`;
    ctx.textAlign = 'right';
    ctx.fillText(
      preset.mode === 'infinity'
        ? 'ENDLESS | SANDBOX'
        : `${preset.passengerCount} PAX | WIND ${preset.baseWindX > 0 ? '+' : ''}${preset.baseWindX}m/s`,
      width - pad - 10,
      63
    );

    ctx.fillStyle = PALETTE.ink;
    ctx.font = `700 9px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText(
      `ACHIEVEMENTS (${world.saveData.achievements.length}/${ACHIEVEMENTS.length})`,
      pad,
      88
    );

    const unlocked = new Set(world.saveData.achievements);
    let ay = 102;
    const itemStep = Math.min(24, Math.max(17, (height - 134) / ACHIEVEMENTS.length));
    for (const ach of ACHIEVEMENTS) {
      const done = unlocked.has(ach.id);
      ctx.fillStyle = done ? PALETTE.ink : PALETTE.muted;
      ctx.font = `700 8.5px ${FONT_MONO}`;
      ctx.fillText(`${done ? '[x]' : '[ ]'} ${ach.title}`, pad, ay);

      ctx.fillStyle = PALETTE.muted;
      ctx.font = `400 7.5px ${FONT_SANS}`;
      ctx.fillText(ach.description, pad + 22, ay + 9.5, innerW - 24);
      ay += itemStep;
    }
  }

  ctx.fillStyle = PALETTE.hairline;
  ctx.fillRect(pad, height - 24, innerW, 1);
  ctx.fillStyle = PALETTE.graphite;
  ctx.font = `600 8px ${FONT_MONO}`;
  ctx.textAlign = 'center';
  ctx.fillText('TAP: FLY AGAIN  |  < / > PAGE', width * 0.5, height - 9);

  ctx.restore();
}

/**
 * Pure read-only Canvas 2D renderer for Flying to the Moon.
 * Never mutates physics, RNG, or score state.
 */
export function renderFlightCanvas(
  ctx: CanvasRenderingContext2D,
  world: FlightWorld,
  width: number,
  height: number
): void {
  if (width <= 0 || height <= 0) return;

  const vp = computeViewportCamera(world, width, height);

  ctx.save();
  if (world.infinity) {
    drawInfinitySky(ctx, world, world.infinity, width, height);
    drawAltitudeVernierTicks(ctx, world, width, height);
    drawAirflowLines(ctx, world, vp, width, height);
    drawInfinityTerrainAndAirports(ctx, world, world.infinity, vp, width, height);
    drawInfinityTraffic(ctx, world, world.infinity, vp, width, height);
    drawAircraft(ctx, world, vp);
    drawInfinityWeatherOverlay(ctx, world, world.infinity, width, height);
  } else {
    drawNocturnalSky(ctx, world, width, height);
    drawAirflowLines(ctx, world, vp, width, height);
    drawTerrainAndRunways(ctx, world, vp, width, height);
    drawAircraft(ctx, world, vp);
  }

  if (world.debugEnabled && world.phase !== 'complete') {
    drawDebugOverlay(ctx, world, vp);
  }

  if (world.phase === 'complete' && world.report) {
    drawPostFlightReport(ctx, world, width, height);
  } else {
    drawInstrumentationHud(ctx, world, width, height);
  }

  ctx.restore();
}
