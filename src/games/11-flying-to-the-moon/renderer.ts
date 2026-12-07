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
import type { FlightWorld, WarningId } from './types';

const FONT_MONO = '"IBM Plex Mono", ui-monospace, SFMono-Regular, monospace';
const FONT_SANS = '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif';

// Clean-White Architectural Aviation Palette (Anti-Slop R-21 & R-29: 2 neutrals + 1 accent + semantic aviation cues)
const PALETTE = {
  white: '#FFFFFF',
  alabaster: '#F8FAFC',
  paper: '#F1F5F9',
  hairline: '#E2E8F0',
  border: '#CBD5E1',
  muted: '#64748B',
  graphite: '#334155',
  ink: '#0F172A',
  accent: '#2563EB', // Single deliberate AMC cobalt accent
  alert: '#DC2626',  // Semantic critical warning & PAPI red
  caution: '#D97706', // Semantic caution / advisory
  cautionBg: '#FEF3C7',
  cleared: '#059669', // Semantic ATC landing clearance & threshold green
  clearedBg: '#ECFDF5',
} as const;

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

function drawCleanWhiteSky(
  ctx: CanvasRenderingContext2D,
  world: FlightWorld,
  width: number,
  height: number
): void {
  const altRatio = clamp(world.aircraft.altitude / 1000, 0, 1);

  // Pure clean-white ceramic sky with whisper-subtle airy horizon gradient (no muddy dark grey)
  const grad = ctx.createLinearGradient(0, 38, 0, height - 34);
  const topTint = Math.round(255 - altRatio * 10);
  grad.addColorStop(0, `rgb(${topTint - 4}, ${topTint - 1}, 255)`);
  grad.addColorStop(0.55, PALETTE.white);
  grad.addColorStop(1, PALETTE.alabaster);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Minimalist geometric crescent Moon in upper right (architectural ink outline + soft fill)
  const moonX = width * 0.80 - clamp(world.camera.x * 0.0018, 0, width * 0.08);
  const moonY = 66 + clamp(altRatio * -10, -10, 4);
  const moonR = Math.min(width, height) * 0.042;

  ctx.save();
  ctx.fillStyle = PALETTE.hairline;
  ctx.beginPath();
  ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = PALETTE.white;
  ctx.beginPath();
  ctx.arc(moonX - moonR * 0.36, moonY - moonR * 0.14, moonR * 0.86, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = PALETTE.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(moonX, moonY, moonR, -0.55, 2.05);
  ctx.stroke();
  ctx.restore();

  // Whisper-light architectural parallax ridge contours
  drawParallaxRidge(ctx, world.camera.x, world.camera.y, width, height, 0.12, 0.72, '#F8FAFC', '#E2E8F0', 38, 0.0011, 1.3);
  drawParallaxRidge(ctx, world.camera.x, world.camera.y, width, height, 0.24, 0.78, '#F1F5F9', '#CBD5E1', 48, 0.0018, 3.7);

  // Subtle right-edge altitude vernier tape (authentic aviation motif, not a stock grid)
  drawAltitudeVernierTicks(ctx, world, width, height);
}

function drawParallaxRidge(
  ctx: CanvasRenderingContext2D,
  camX: number,
  camY: number,
  width: number,
  height: number,
  parallax: number,
  baseFracY: number,
  fill: string,
  stroke: string,
  amp: number,
  freq: number,
  phase: number
): void {
  const baseY = height * baseFracY + clamp(camY * parallax * 0.25, -36, 72);
  const step = Math.max(12, width / 26);

  ctx.beginPath();
  ctx.moveTo(0, height);
  for (let sx = 0; sx <= width + step; sx += step) {
    const wx = sx + camX * parallax;
    const h =
      Math.sin(wx * freq + phase) * amp * 0.58 +
      Math.sin(wx * freq * 2.3 + phase * 1.9) * amp * 0.28 +
      Math.cos(wx * freq * 4.1) * amp * 0.14;
    ctx.lineTo(sx, baseY - Math.max(-amp * 0.35, h));
  }
  ctx.lineTo(width, height);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();

  ctx.beginPath();
  for (let sx = 0; sx <= width + step; sx += step) {
    const wx = sx + camX * parallax;
    const h =
      Math.sin(wx * freq + phase) * amp * 0.58 +
      Math.sin(wx * freq * 2.3 + phase * 1.9) * amp * 0.28 +
      Math.cos(wx * freq * 4.1) * amp * 0.14;
    const sy = baseY - Math.max(-amp * 0.35, h);
    if (sx === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1;
  ctx.stroke();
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
  ctx.strokeStyle = PALETTE.border;
  ctx.fillStyle = PALETTE.muted;
  ctx.font = `500 7.5px ${FONT_MONO}`;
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
    const gsX = width - 8;
    const gsSpan = Math.min(44, (botY - topY) * 0.22);
    // Clean white backing strip behind glideslope ticks so it never collides with alt labels
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.fillRect(gsX - 7, midY - gsSpan - 12, 14, gsSpan * 2 + 24);
    ctx.strokeStyle = PALETTE.hairline;
    ctx.strokeRect(gsX - 7, midY - gsSpan - 12, 14, gsSpan * 2 + 24);

    // Center reference notch + 4 deviation dots
    ctx.strokeStyle = PALETTE.graphite;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(gsX - 4.5, midY);
    ctx.lineTo(gsX + 4.5, midY);
    ctx.stroke();

    ctx.fillStyle = PALETTE.border;
    for (const frac of [-1, -0.5, 0.5, 1]) {
      ctx.beginPath();
      ctx.arc(gsX, midY + frac * gsSpan, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Positive deviation (above glideslope) -> diamond sits BELOW center (fly down), standard ILS convention
    const normDev = clamp(world.approach.glideslopeDeviationDeg / 2.2, -1, 1);
    const diaY = midY + normDev * gsSpan;
    const offGlide = Math.abs(world.approach.glideslopeDeviationDeg) > 1.6;
    ctx.fillStyle = offGlide ? PALETTE.caution : PALETTE.accent;
    ctx.beginPath();
    ctx.moveTo(gsX, diaY - 3.6);
    ctx.lineTo(gsX + 3.6, diaY);
    ctx.lineTo(gsX, diaY + 3.6);
    ctx.lineTo(gsX - 3.6, diaY);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = PALETTE.muted;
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
  ctx.strokeStyle = PALETTE.border;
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

  // Architectural tapered concrete shaft (drawn softly behind flight line)
  ctx.fillStyle = PALETTE.alabaster;
  ctx.strokeStyle = PALETTE.border;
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
  ctx.fillStyle = PALETTE.white;
  ctx.strokeStyle = PALETTE.muted;
  ctx.beginPath();
  ctx.moveTo(sx - cabW * 0.42, cabBotY);
  ctx.lineTo(sx - cabW * 0.54, cabTopY + 1.5);
  ctx.lineTo(sx + cabW * 0.54, cabTopY + 1.5);
  ctx.lineTo(sx + cabW * 0.42, cabBotY);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Dark tinted cab glass band
  ctx.fillStyle = PALETTE.graphite;
  ctx.fillRect(sx - cabW * 0.43, cabTopY + 2.5, cabW * 0.86, Math.max(2, cabH * 0.42));

  // Roof cap & VHF antenna mast
  ctx.fillStyle = PALETTE.ink;
  ctx.fillRect(sx - cabW * 0.58, cabTopY, cabW * 1.16, 1.8);

  const mastH = (isArrival ? 10 : 6.5) * scale;
  ctx.strokeStyle = PALETTE.muted;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(sx, cabTopY);
  ctx.lineTo(sx, cabTopY - mastH);
  ctx.stroke();

  // Subtle top beacon (steady muted red normally, crisp pulsing cobalt when ATC Tower is transmitting)
  const beaconY = cabTopY - mastH;
  const txBlink = transmitting && Math.floor(simTime * 6) % 2 === 0;
  ctx.fillStyle = transmitting ? (txBlink ? PALETTE.accent : PALETTE.cleared) : PALETTE.border;
  ctx.beginPath();
  ctx.arc(sx, beaconY, transmitting ? 2.1 : 1.3, 0, Math.PI * 2);
  ctx.fill();

  if (transmitting) {
    // Subtle architectural radio wave arc (single minimal ring, no neon glow)
    const phase = (simTime * 1.8) % 1;
    ctx.strokeStyle = PALETTE.accent;
    ctx.globalAlpha = (1 - phase) * 0.55;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(sx, beaconY, 3.5 + phase * 11, -Math.PI * 0.85, -Math.PI * 0.15);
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

  // Clean architectural pale landmass
  ctx.beginPath();
  ctx.moveTo(worldToScreenX(sampleXs[0], vp), height + 4);
  for (let i = 0; i < sampleXs.length; i += 1) {
    const wx = sampleXs[i];
    const wy = sampleTerrainHeight(terrain, wx);
    ctx.lineTo(worldToScreenX(wx, vp), worldToScreenY(wy, vp));
  }
  ctx.lineTo(worldToScreenX(sampleXs[sampleXs.length - 1], vp), height + 4);
  ctx.closePath();

  ctx.fillStyle = PALETTE.paper;
  ctx.fill();

  // Subtle topographic contour depth band under natural terrain only (skipped cleanly under paved runways)
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = PALETTE.hairline;
  ctx.lineWidth = 1;
  const hatchStep = 18;
  const startHatch = Math.floor(minWorldX / hatchStep) * hatchStep;
  ctx.beginPath();
  for (let wx = startHatch; wx <= maxWorldX + hatchStep; wx += hatchStep) {
    const onDepApron = wx >= terrain.departureStart - 26 && wx <= terrain.departureEnd + 26;
    const onArrApron = wx >= terrain.arrivalStart - 26 && wx <= terrain.arrivalEnd + 26;
    if (onDepApron || onArrApron) continue;
    const wy = sampleTerrainHeight(terrain, wx);
    const sx = worldToScreenX(wx, vp);
    const sy = worldToScreenY(wy, vp);
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx - 12, sy + 18);
  }
  ctx.stroke();
  ctx.restore();

  // Crisp ink ground contour line
  ctx.strokeStyle = PALETTE.ink;
  ctx.lineWidth = 1.5;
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

  // Engineered Flush-Grounded Departure & Arrival Runways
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

  // 1. Arrival Approach Lighting System (ALSF lead-in stanchions before RWY 27 threshold)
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
      ctx.strokeStyle = PALETTE.muted;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(lx, lsy);
      ctx.lineTo(lx, lsy - 4.5);
      ctx.stroke();

      // Sequenced lead-in strobe ("rabbit") pulsing cleanly toward threshold on approach
      const isLit = approachActive && seqSlot === i;
      ctx.fillStyle = isLit ? PALETTE.accent : PALETTE.border;
      ctx.beginPath();
      ctx.arc(lx, lsy - 5, isLit ? 2.1 : 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 2. Graded Overrun / Blast-Pad Shoulders tapering smoothly into ground (no vertical wall spikes!)
  const apronPx = clamp(apronPadM * vp.zoom, 6, 48);
  if (sx1 > -apronPx - 12 && sx1 < width + 12) {
    ctx.fillStyle = PALETTE.border;
    ctx.beginPath();
    ctx.moveTo(sx1 - apronPx, sy);
    ctx.lineTo(sx1, sy);
    ctx.lineTo(sx1, sy + deckH);
    ctx.lineTo(sx1 - apronPx * 0.65, sy + deckH * 0.45);
    ctx.closePath();
    ctx.fill();
  }
  if (sx2 > -12 && sx2 < width + apronPx + 12) {
    ctx.fillStyle = PALETTE.border;
    ctx.beginPath();
    ctx.moveTo(sx2, sy);
    ctx.lineTo(sx2 + apronPx, sy);
    ctx.lineTo(sx2 + apronPx * 0.65, sy + deckH * 0.45);
    ctx.lineTo(sx2, sy + deckH);
    ctx.closePath();
    ctx.fill();
  }

  // 3. Flush-Grounded Runway Subgrade & Charcoal Asphalt Deck (top edge sits EXACTLY at sy!)
  if (visX2 > visX1) {
    const visW = visX2 - visX1;

    // Concrete foundation subgrade embedded into terrain below the asphalt
    ctx.fillStyle = PALETTE.hairline;
    ctx.fillRect(visX1, sy + deckH, visW, subH);
    ctx.fillStyle = PALETTE.border;
    ctx.fillRect(visX1, sy + deckH + subH - 1, visW, 1);

    // Asphalt pavement deck
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(visX1, sy, visW, deckH);

    // Crisp top contact edge & lower shoulder bevel
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(visX1, sy, visW, 1.4);
    ctx.fillStyle = PALETTE.graphite;
    ctx.fillRect(visX1, sy + deckH - 1.2, visW, 1.2);

    // 4. World-Space Anchored Centerline Dashes (mathematically pinned to meters: ZERO zoom shimmer!)
    const dashPitchM = 28;
    const dashLenM = 14;
    const dashMinWorld = Math.max(startX + 28, vp.camX - (vp.anchorX + 40) / vp.zoom);
    const dashMaxWorld = Math.min(endX - 28, vp.camX + (width - vp.anchorX + 40) / vp.zoom);
    if (dashMaxWorld > dashMinWorld) {
      const firstDashIdx = Math.max(0, Math.floor((dashMinWorld - (startX + 28)) / dashPitchM));
      const lastDashIdx = Math.ceil((dashMaxWorld - (startX + 28)) / dashPitchM);
      ctx.fillStyle = PALETTE.white;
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

  // 7. Ground-Flush Threshold & End-of-Runway Edge Lights (green threshold, red runway end)
  if (sx1 >= -8 && sx1 <= width + 8) {
    ctx.fillStyle = isArrival ? PALETTE.cleared : PALETTE.accent;
    ctx.beginPath();
    ctx.arc(sx1 + 1.5, sy - 0.8, 2.0, 0, Math.PI * 2);
    ctx.fill();
  }
  if (sx2 >= -8 && sx2 <= width + 8) {
    ctx.fillStyle = PALETTE.alert;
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

      // Grounded short support legs + compact dark matte light housing
      const boxW = 24;
      const boxH = 6.5;
      const boxX = papiBaseX - boxW * 0.5;
      const boxY = sy - boxH - 2.5;

      ctx.strokeStyle = PALETTE.graphite;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(boxX + 4, sy);
      ctx.lineTo(boxX + 4, boxY + boxH);
      ctx.moveTo(boxX + boxW - 4, sy);
      ctx.lineTo(boxX + boxW - 4, boxY + boxH);
      ctx.stroke();

      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(boxX, boxY, boxW, boxH);

      // 4 authentic ICAO PAPI transition angles (3.0-3.5 deg = 2 White + 2 Red = ON GLIDESLOPE)
      const angles = [2.4, 2.9, 3.6, 4.2];
      for (let i = 0; i < 4; i += 1) {
        const isWhite = glideAngle >= angles[i];
        ctx.fillStyle = isWhite ? PALETTE.white : PALETTE.alert;
        ctx.beginPath();
        ctx.arc(boxX + 3.8 + i * 5.4, boxY + boxH * 0.5, 1.65, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // 9. Clean Distance Ticks (every 250m) & Typographic Runway Designator tucked below subgrade
  ctx.fillStyle = PALETTE.muted;
  for (let d = 250; d < endX - startX - 100; d += 250) {
    const mx = worldToScreenX(startX + d, vp);
    if (mx > 12 && mx < width - 12) {
      ctx.fillRect(mx - 0.5, sy + deckH + subH + 1, 1, 3.5);
    }
  }

  if (sx1 > -60 && sx1 < width + 20) {
    ctx.fillStyle = PALETTE.graphite;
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
  const s = Math.max(vp.zoom, 2.35);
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

  // Ground shadow right below aircraft when close to surface (enhances landing height judgment!)
  if (ac.agl < 28 && !ac.crashed) {
    ctx.save();
    ctx.rotate(ac.theta); // un-rotate shadow onto horizontal ground plane
    const shadowAlpha = clamp((1 - ac.agl / 28) * 0.18, 0, 0.18);
    const shadowY = ac.agl * vp.zoom + groundLiftPx;
    ctx.fillStyle = PALETTE.ink;
    ctx.globalAlpha = shadowAlpha;
    ctx.beginPath();
    ctx.ellipse(0, shadowY, 7.2 * s * (1 - ac.agl * 0.015), 1.3 * s * 0.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 1. Retractable Landing Gear struts & tires (smooth hydraulic extension/retraction)
  const gearVis = gearIntact ? ac.gearDeploy : 0;
  if (gearVis > 0.04) {
    ctx.strokeStyle = PALETTE.graphite;
    ctx.lineWidth = Math.max(1.4, 0.24 * s);
    ctx.lineCap = 'round';

    const mainWheelY = (0.75 + (1.40 - mainComp) * gearVis) * s;
    const noseWheelY = (0.75 + (1.40 - noseComp) * gearVis) * s;
    const wheelR = Math.max(1.6, 0.34 * s) * clamp(gearVis * 1.25, 0, 1);
    const noseWheelR = wheelR * 0.84;

    ctx.beginPath();
    ctx.moveTo(-0.65 * s, 0.65 * s);
    ctx.lineTo(-0.65 * s, mainWheelY - wheelR);
    ctx.moveTo(4.55 * s, 0.65 * s);
    ctx.lineTo(4.55 * s, noseWheelY - noseWheelR);
    ctx.stroke();

    ctx.fillStyle = PALETTE.ink;
    ctx.beginPath();
    ctx.arc(-0.65 * s, mainWheelY - wheelR, wheelR, 0, Math.PI * 2);
    ctx.arc(4.55 * s, noseWheelY - noseWheelR, noseWheelR, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. Engine thrust slipstream / reverse thrust deflector & spinning prop disc
  if (ac.engineRunning && ac.rpm > 0.05 && !ac.crashed) {
    const plumeLen = (1.4 + ac.rpm * 4.4) * s;
    ctx.save();
    if (ac.reverseThrust) {
      // Forward-deflected reverse thrust air jets
      ctx.strokeStyle = PALETTE.caution;
      ctx.globalAlpha = 0.28 + ac.rpm * 0.32;
      ctx.lineWidth = Math.max(1.2, 0.26 * s);
      ctx.beginPath();
      ctx.moveTo(0.8 * s, -0.3 * s);
      ctx.lineTo(2.9 * s, -1.65 * s);
      ctx.moveTo(0.8 * s, 0.85 * s);
      ctx.lineTo(2.9 * s, 1.95 * s);
      ctx.stroke();
    } else {
      ctx.strokeStyle = PALETTE.accent;
      ctx.globalAlpha = 0.16 + ac.rpm * 0.26;
      ctx.lineWidth = Math.max(1.2, 0.28 * s);
      ctx.beginPath();
      ctx.moveTo(-1.0 * s, 0.25 * s);
      ctx.lineTo(-1.0 * s - plumeLen, 0.25 * s);
      ctx.stroke();
    }

    // Spinning prop disc line at engine front
    const bladeLen = (0.75 + Math.abs(Math.sin(world.simTime * (18 + ac.rpm * 55))) * 0.45) * s;
    ctx.strokeStyle = PALETTE.graphite;
    ctx.globalAlpha = 0.32 + ac.rpm * 0.25;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(2.45 * s, 0.35 * s - bladeLen);
    ctx.lineTo(2.45 * s, 0.35 * s + bladeLen);
    ctx.stroke();
    ctx.restore();
  }

  // 3. Vertical tail fin + single deliberate AMC cobalt accent stripe
  ctx.fillStyle = ac.crashed ? PALETTE.muted : PALETTE.ink;
  ctx.beginPath();
  ctx.moveTo(-5.2 * s, -0.35 * s);
  ctx.lineTo(-7.9 * s, -3.55 * s);
  ctx.lineTo(-6.1 * s, -3.55 * s);
  ctx.lineTo(-3.4 * s, -0.55 * s);
  ctx.closePath();
  ctx.fill();

  if (!ac.crashed) {
    ctx.fillStyle = PALETTE.accent;
    ctx.beginPath();
    ctx.moveTo(-5.8 * s, -1.2 * s);
    ctx.lineTo(-7.3 * s, -3.05 * s);
    ctx.lineTo(-6.55 * s, -3.05 * s);
    ctx.lineTo(-5.05 * s, -1.2 * s);
    ctx.closePath();
    ctx.fill();
  }

  // 4. Moving horizontal stabilizer trim + elevator surface
  ctx.save();
  ctx.translate(-6.7 * s, -0.55 * s);
  ctx.rotate(ac.elevator * 0.40 + ac.pitchTrim * 0.14);
  ctx.strokeStyle = PALETTE.graphite;
  ctx.lineWidth = Math.max(1.6, 0.28 * s);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0.8 * s, 0);
  ctx.lineTo(-1.2 * s, 0);
  ctx.stroke();
  ctx.restore();

  // 5. Fuselage silhouette (high contrast deep ink against pure white sky)
  ctx.fillStyle = ac.crashed ? PALETTE.graphite : PALETTE.ink;
  ctx.beginPath();
  ctx.moveTo(7.1 * s, 0.25 * s);
  ctx.quadraticCurveTo(6.4 * s, -0.95 * s, 4.1 * s, -1.05 * s);
  ctx.lineTo(-4.8 * s, -0.82 * s);
  ctx.lineTo(-7.8 * s, -0.25 * s);
  ctx.lineTo(-7.6 * s, 0.55 * s);
  ctx.lineTo(-3.2 * s, 1.05 * s);
  ctx.lineTo(4.6 * s, 1.05 * s);
  ctx.quadraticCurveTo(6.9 * s, 0.92 * s, 7.1 * s, 0.25 * s);
  ctx.closePath();
  ctx.fill();

  // 6. Crisp white cockpit windshield & passenger windows
  ctx.fillStyle = PALETTE.white;
  ctx.beginPath();
  ctx.moveTo(5.85 * s, -0.15 * s);
  ctx.lineTo(4.75 * s, -0.76 * s);
  ctx.lineTo(4.15 * s, -0.76 * s);
  ctx.lineTo(4.15 * s, -0.15 * s);
  ctx.closePath();
  ctx.fill();

  const winW = Math.max(1.3, 0.48 * s);
  const winH = Math.max(1.1, 0.36 * s);
  for (let i = 0; i < 6; i += 1) {
    const wx = (2.8 - i * 1.08) * s;
    ctx.fillRect(wx, -0.50 * s, winW, winH);
  }

  // 7. Wing, trailing-edge flaps & upper-wing speedbrake/spoilers
  ctx.fillStyle = PALETTE.graphite;
  ctx.beginPath();
  ctx.moveTo(2.2 * s, 0.12 * s);
  ctx.lineTo(-2.5 * s, 0.35 * s);
  ctx.lineTo(-2.3 * s, 0.78 * s);
  ctx.lineTo(2.4 * s, 0.52 * s);
  ctx.closePath();
  ctx.fill();

  if (ac.flaps > 0.03) {
    ctx.save();
    ctx.translate(-2.35 * s, 0.56 * s);
    ctx.rotate(-ac.flaps * 0.62);
    ctx.strokeStyle = PALETTE.accent;
    ctx.lineWidth = Math.max(1.4, 0.26 * s);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-1.35 * s * (0.4 + 0.6 * ac.flaps), 0);
    ctx.stroke();
    ctx.restore();
  }

  if (ac.spoilers > 0.04) {
    ctx.save();
    ctx.translate(-0.2 * s, 0.12 * s);
    ctx.rotate(ac.spoilers * 0.78);
    ctx.strokeStyle = PALETTE.caution;
    ctx.lineWidth = Math.max(1.4, 0.26 * s);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-1.25 * s, 0);
    ctx.stroke();
    ctx.restore();
  }

  // 8. Airflow separation visual indicator during stall
  if (sep > 0.12 && !ac.crashed) {
    ctx.strokeStyle = PALETTE.alert;
    ctx.globalAlpha = clamp(sep * 0.75, 0.18, 0.78);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let k = 0; k < 2; k += 1) {
      const yOff = (-1.35 - k * 0.55) * s;
      ctx.moveTo(1.2 * s, yOff);
      ctx.quadraticCurveTo(
        -0.5 * s,
        yOff + Math.sin(world.simTime * 28 + k * 2) * 0.45 * s,
        -2.8 * s,
        yOff - 0.3 * s
      );
    }
    ctx.stroke();
  }

  ctx.restore();

  // 9. Subtle Flight Director (FD) pitch command caret ahead of aircraft nose when FD is active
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
    const fdDist = Math.max(26, 10.5 * s);
    ctx.strokeStyle = PALETTE.accent;
    ctx.globalAlpha = 0.72;
    ctx.lineWidth = 1.5;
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
  drawVector(ac.forces.drag.x, ac.forces.drag.y, PALETTE.caution, 'D');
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
  accentColor: string,
  borderColor: string = PALETTE.border
): void {
  ctx.save();
  ctx.shadowColor = 'rgba(15, 23, 42, 0.12)';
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

  // Crisp left priority bar (no circular dots)
  ctx.fillStyle = accentColor;
  ctx.beginPath();
  ctx.roundRect(x + 4, y + 6, 3, h - 12, 1.5);
  ctx.fill();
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
  const pax = world.passengerSummary;
  const edge = 12;

  const iasKnots = Math.round(ac.airspeed * MPS_TO_KNOTS);
  const aglMeters = Math.max(0, Math.round(ac.agl));
  const vsiMps = ac.verticalSpeed;
  const distMeters = Math.max(0, t.arrivalStart - ac.x);
  const distText =
    ac.x >= t.arrivalStart && ac.x <= t.arrivalEnd
      ? 'RWY'
      : distMeters >= 1000
        ? `${(distMeters / 1000).toFixed(1)}KM`
        : `${Math.round(distMeters)}M`;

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
    { label: 'DIST', value: distText, alert: false },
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

  // Subtle route progress bar along bottom edge of top strip
  const routeSpan = Math.max(1, t.arrivalEnd - t.departureStart);
  const progress = clamp((ac.x - t.departureStart) / routeSpan, 0, 1);
  ctx.fillStyle = PALETTE.accent;
  ctx.fillRect(0, topH - 1.5, width * progress, 1.5);

  // 2. Single-Slot Upper White Modal Card (Strict Hierarchy: WARNING > NOTICE > ROUTE > ATC)
  const activeWarnings = getActiveWarningsSorted(world.warnings);
  if (activeWarnings.length > 0) {
    const topId: WarningId = activeWarnings[0];
    const def = WARNING_DEFINITIONS[topId];
    const isCritical = def.severity === 'critical';
    const pulse = 0.72 + 0.28 * Math.sin(world.simTime * 11);

    const cardW = Math.min(innerW, 256);
    const cardH = 38;
    const cardX = (width - cardW) * 0.5;
    const cardY = topH + 9;
    const textColor = isCritical ? PALETTE.alert : '#B45309';
    const borderColor = isCritical ? 'rgba(220, 38, 38, 0.34)' : 'rgba(217, 119, 6, 0.32)';

    drawWhiteModalCard(ctx, cardX, cardY, cardW, cardH, textColor, borderColor);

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
    ctx.fillText(def.text, width * 0.5, cardY + 29, cardW - 22);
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
          ? '#B45309'
          : notice.severity === 'cleared'
            ? PALETTE.cleared
            : PALETTE.accent;

    ctx.save();
    ctx.globalAlpha = fadeAlpha;
    drawWhiteModalCard(ctx, cardX, cardY, cardW, cardH, priorityColor, PALETTE.border);

    ctx.textAlign = 'left';
    ctx.fillStyle = priorityColor;
    ctx.font = `800 9px ${FONT_MONO}`;
    ctx.fillText(notice.title, cardX + 14, cardY + 15, cardW - 22);

    ctx.fillStyle = PALETTE.graphite;
    ctx.font = `600 8px ${FONT_MONO}`;
    ctx.fillText(notice.detail, cardX + 14, cardY + 28.5, cardW - 22);
    ctx.restore();
  } else if (world.phase === 'ground-prep') {
    const cardW = Math.min(innerW, 248);
    const cardH = 36;
    const cardX = (width - cardW) * 0.5;
    const cardY = topH + 9;

    drawWhiteModalCard(ctx, cardX, cardY, cardW, cardH, PALETTE.accent, PALETTE.border);

    ctx.textAlign = 'left';
    ctx.fillStyle = PALETTE.muted;
    ctx.font = `700 7px ${FONT_MONO}`;
    ctx.fillText('ROUTE', cardX + 14, cardY + 12.5);

    ctx.fillStyle = PALETTE.ink;
    ctx.font = `700 9.5px ${FONT_MONO}`;
    ctx.fillText(world.scenario.name, cardX + 14, cardY + 26.5, cardW - 92);

    ctx.textAlign = 'right';
    ctx.fillStyle = PALETTE.accent;
    ctx.font = `700 8.5px ${FONT_MONO}`;
    ctx.fillText(
      `${(world.scenario.routeDistance / 1000).toFixed(1)}KM | NEXT`,
      cardX + cardW - 10,
      cardY + 21.5
    );
  } else if (world.approach.activeAtcMessage) {
    // Clean White Floating ATC Tower Radio Card (no circular TX dot!)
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
          ? '#B45309'
          : PALETTE.accent;

    ctx.save();
    ctx.globalAlpha = fadeAlpha;
    drawWhiteModalCard(ctx, cardX, cardY, cardW, cardH, accentColor, PALETTE.border);

    ctx.textAlign = 'left';
    ctx.fillStyle = accentColor;
    ctx.font = `700 7.5px ${FONT_MONO}`;
    ctx.fillText(
      `${msg.station} | VHF ${msg.frequency}${isTx ? ' | TX' : ''}`,
      cardX + 14,
      cardY + 13.5,
      cardW - 22
    );

    ctx.fillStyle = msg.severity === 'cleared' ? '#065F46' : msg.severity === 'advisory' ? '#92400E' : PALETTE.ink;
    ctx.font = `600 8.8px ${FONT_SANS}`;
    ctx.fillText(msg.bannerText, cardX + 14, cardY + 28, cardW - 22);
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

  // 3a. Thrust / Reverse bar
  drawLabeledMicroGauge(
    ctx,
    edge,
    barY + 5,
    segW,
    ac.reverseThrust ? 'REV' : 'THR',
    ac.reverseThrust ? ac.rpm : ac.throttle,
    ac.reverseThrust ? '#B45309' : PALETTE.ink,
    ac.rpm
  );

  // 3b. Fuel bar
  drawLabeledMicroGauge(
    ctx,
    edge + segW + gaugeGap,
    barY + 5,
    segW,
    'FUEL',
    fuelPct,
    fuelPct < 0.2 ? PALETTE.alert : PALETTE.graphite
  );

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

  ctx.fillStyle = cabSevere ? PALETTE.alert : cabTense ? '#B45309' : PALETTE.cleared;
  ctx.font = `800 8.5px ${FONT_MONO}`;
  ctx.fillText(cabSevere ? 'ALT' : cabTense ? 'TNS' : 'OK', cabX, barY + 23.5);

  // 4. Lower-Left Clean White FMA Status Chip (MILTRON or AP / A/THR active — never overlaps center RA pill)
  const showMiltronChip = world.miltron.enabled;
  const showApChip = !showMiltronChip && (world.autopilot.engaged || world.autopilot.autoThrottle);
  if (showMiltronChip || showApChip) {
    const chipText = showMiltronChip ? world.miltron.statusLabel : world.autopilot.statusText;
    const chipColor = showMiltronChip
      ? world.miltron.recoverable
        ? PALETTE.cleared
        : PALETTE.alert
      : PALETTE.accent;

    ctx.save();
    ctx.font = `700 7.8px ${FONT_MONO}`;
    const maxChipW = Math.min(168, width * 0.52);
    const chipW = Math.min(maxChipW, ctx.measureText(chipText).width + 20);
    const chipH = 22;
    const chipX = edge;
    const chipY = barY - chipH - 7;

    drawWhiteModalCard(ctx, chipX, chipY, chipW, chipH, chipColor, PALETTE.border);
    ctx.fillStyle = chipColor;
    ctx.textAlign = 'left';
    ctx.fillText(chipText, chipX + 11, chipY + 14, chipW - 16);
    ctx.restore();
  }

  // 5. Clean White Floating GPWS Radio Altimeter Callout Card (right-aligned when FMA chip is present, else centered)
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
    const pillX =
      showMiltronChip || showApChip
        ? width - edge - pillW
        : (width - pillW) * 0.5;
    const pillY = barY - pillH - 7;
    const accentColor = isAdvisory ? '#B45309' : PALETTE.ink;

    drawWhiteModalCard(ctx, pillX, pillY, pillW, pillH, accentColor, PALETTE.border);

    ctx.fillStyle = accentColor;
    ctx.textAlign = 'center';
    ctx.fillText(labelText, pillX + pillW * 0.5 + 2, pillY + 14.2);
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
  ratio: number,
  color: string,
  markerRatio?: number
): void {
  const clamped = clamp(ratio, 0, 1);
  ctx.save();
  ctx.font = `700 6.8px ${FONT_MONO}`;
  ctx.fillStyle = PALETTE.muted;
  ctx.textAlign = 'left';
  ctx.fillText(label, x, y + 6.5);

  ctx.fillStyle = color;
  ctx.textAlign = 'right';
  ctx.fillText(`${Math.round(clamped * 100)}%`, x + w, y + 6.5);

  const trackY = y + 12.5;
  const trackH = 4;
  ctx.fillStyle = PALETTE.hairline;
  ctx.beginPath();
  ctx.roundRect(x, trackY, w, trackH, 2);
  ctx.fill();

  if (clamped > 0.005) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x, trackY, Math.max(3, w * clamped), trackH, 2);
    ctx.fill();
  }

  if (markerRatio !== undefined) {
    const mx = x + w * clamp(markerRatio, 0, 1);
    ctx.fillStyle = PALETTE.accent;
    ctx.fillRect(mx - 1, trackY - 1.5, 2, trackH + 3);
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

  const outcomeLabel =
    report.outcome === 'normal_landing'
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
  ctx.fillText(world.reportPage === 0 ? '01 / REPORT' : '02 / LOGBOOK', width - pad, 20);

  ctx.fillStyle = PALETTE.hairline;
  ctx.fillRect(pad, 27, innerW, 1);

  if (world.reportPage === 0) {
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
    ctx.fillRect(pad, curY, innerW, quoteBoxH);
    ctx.fillStyle = report.safetyFailed ? PALETTE.alert : PALETTE.ink;
    ctx.fillRect(pad, curY, 2.5, quoteBoxH);

    ctx.fillStyle = report.safetyFailed ? '#991B1B' : PALETTE.ink;
    ctx.font = `${report.safetyFailed ? '600' : 'italic 500'} 9.5px ${FONT_SANS}`;
    ctx.textAlign = 'left';
    const quoteText = report.safetyFailed
      ? report.feedbackComment
      : `"${report.feedbackComment}"`;
    drawWrappedText(ctx, quoteText, pad + 10, curY + 15, innerW - 18, 13, 3);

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
    ctx.fillRect(pad, 48, innerW, 24);
    ctx.strokeRect(pad, 48, innerW, 24);
    ctx.fillStyle = PALETTE.accent;
    ctx.fillRect(pad, 48, 2.5, 24);

    ctx.fillStyle = PALETTE.ink;
    ctx.font = `700 9.5px ${FONT_MONO}`;
    ctx.fillText(preset.name, pad + 9, 63);
    ctx.fillStyle = PALETTE.muted;
    ctx.font = `500 8px ${FONT_MONO}`;
    ctx.textAlign = 'right';
    ctx.fillText(
      `${preset.passengerCount} PAX | WIND ${preset.baseWindX > 0 ? '+' : ''}${preset.baseWindX}m/s`,
      width - pad - 8,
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
  drawCleanWhiteSky(ctx, world, width, height);
  drawAirflowLines(ctx, world, vp, width, height);
  drawTerrainAndRunways(ctx, world, vp, width, height);
  drawAircraft(ctx, world, vp);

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
