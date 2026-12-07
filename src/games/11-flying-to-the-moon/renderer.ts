import {
  ACHIEVEMENTS,
  MPS_TO_KNOTS,
  RAD_TO_DEG,
  SCENARIO_PRESETS,
  clamp,
} from './config';
import { sampleTerrainHeight } from './atmosphere';
import { WARNING_DEFINITIONS, getActiveWarningsSorted } from './warnings';
import type { FlightWorld, WarningId } from './types';

const FONT_MONO = '"IBM Plex Mono", ui-monospace, SFMono-Regular, monospace';
const FONT_SANS = '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif';

// Clean-White Architectural Aviation Palette (Anti-Slop R-21 & R-29: 2 neutrals + 1 accent)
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
  alert: '#DC2626',  // Semantic critical warning only
  caution: '#D97706', // Semantic caution only
  cautionBg: '#FEF3C7',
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

  // Clean architectural pale landmass (fits pure white AMC theme without heavy black wall)
  ctx.beginPath();
  ctx.moveTo(worldToScreenX(minWorldX, vp), height + 4);
  for (let wx = minWorldX; wx <= maxWorldX; wx += stepMeters) {
    const wy = sampleTerrainHeight(terrain, wx);
    ctx.lineTo(worldToScreenX(wx, vp), worldToScreenY(wy, vp));
  }
  ctx.lineTo(worldToScreenX(maxWorldX, vp), worldToScreenY(sampleTerrainHeight(terrain, maxWorldX), vp));
  ctx.lineTo(worldToScreenX(maxWorldX, vp), height + 4);
  ctx.closePath();

  ctx.fillStyle = PALETTE.paper;
  ctx.fill();

  // Subtle topographic contour depth band right under surface
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = PALETTE.hairline;
  ctx.lineWidth = 1;
  const hatchStep = 18;
  const startHatch = Math.floor(minWorldX / hatchStep) * hatchStep;
  ctx.beginPath();
  for (let wx = startHatch; wx <= maxWorldX + hatchStep; wx += hatchStep) {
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
  ctx.lineWidth = 1.75;
  ctx.beginPath();
  let started = false;
  for (let wx = minWorldX; wx <= maxWorldX; wx += stepMeters) {
    const wy = sampleTerrainHeight(terrain, wx);
    const sx = worldToScreenX(wx, vp);
    const sy = worldToScreenY(wy, vp);
    if (!started) {
      ctx.moveTo(sx, sy);
      started = true;
    } else {
      ctx.lineTo(sx, sy);
    }
  }
  ctx.stroke();

  // Minimalist Departure & Arrival Runways
  drawRunwayStrip(
    ctx,
    terrain.departureStart,
    terrain.departureEnd,
    terrain.departureElevation,
    'DEP 09',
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
    'ARR 27',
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
  const sx1 = worldToScreenX(startX, vp);
  const sx2 = worldToScreenX(endX, vp);
  if (sx2 < -40 || sx1 > width + 40) return;

  const sy = worldToScreenY(elev, vp);
  const rwyWidth = Math.max(4, sx2 - sx1);

  // Crisp charcoal pavement ribbon
  ctx.fillStyle = PALETTE.ink;
  ctx.fillRect(sx1, sy - 1.5, rwyWidth, 5.5);

  // Clean dashed centerline
  ctx.save();
  ctx.strokeStyle = PALETTE.white;
  ctx.lineWidth = 1;
  ctx.setLineDash([Math.max(4, 12 * vp.zoom * 0.18), Math.max(4, 12 * vp.zoom * 0.18)]);
  ctx.beginPath();
  ctx.moveTo(sx1 + 8, sy + 1.2);
  ctx.lineTo(sx2 - 8, sy + 1.2);
  ctx.stroke();
  ctx.restore();

  // Sharp threshold markers
  ctx.fillStyle = isArrival ? PALETTE.accent : PALETTE.ink;
  ctx.fillRect(sx1, sy - 5, 2.5, 9);
  ctx.fillRect(sx2 - 2.5, sy - 5, 2.5, 9);

  // Distance ticks every 250 m
  ctx.fillStyle = PALETTE.muted;
  ctx.font = `600 7.5px ${FONT_MONO}`;
  ctx.textAlign = 'center';
  for (let d = 250; d < endX - startX - 100; d += 250) {
    const mx = worldToScreenX(startX + d, vp);
    if (mx > 12 && mx < width - 12) {
      ctx.fillRect(mx - 0.5, sy + 5, 1, 4);
    }
  }

  // Arrival 2-light PAPI glideslope indicator
  if (isArrival) {
    const ac = world.aircraft;
    const distToThreshold = startX + 120 - ac.x;
    const heightAboveThreshold = ac.y - elev;
    const glideAngle =
      distToThreshold > 20
        ? Math.atan2(heightAboveThreshold, distToThreshold) * RAD_TO_DEG
        : 3.0;

    const papiX = sx1 + Math.min(26, rwyWidth * 0.12);
    const papiY = sy - 10;
    const light1White = glideAngle >= 2.3;
    const light2White = glideAngle >= 4.6;

    // Minimalist PAPI light housing
    ctx.fillStyle = PALETTE.white;
    ctx.strokeStyle = PALETTE.border;
    ctx.lineWidth = 1;
    ctx.fillRect(papiX - 5, papiY - 4.5, 18, 9);
    ctx.strokeRect(papiX - 5, papiY - 4.5, 18, 9);

    ctx.fillStyle = light1White ? PALETTE.accent : PALETTE.alert;
    ctx.beginPath();
    ctx.arc(papiX, papiY, 2.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = light2White ? PALETTE.accent : PALETTE.alert;
    ctx.beginPath();
    ctx.arc(papiX + 8, papiY, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Clean typographic runway designator
  if (sx1 > -40 && sx1 < width + 20) {
    ctx.fillStyle = PALETTE.graphite;
    ctx.font = `700 8.5px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText(label, Math.max(12, sx1 + 4), sy + 16);
  }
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

  ctx.save();
  ctx.translate(sx, sy + buffetY);
  ctx.rotate(-ac.theta);

  // Guarantee crisp silhouette legibility even when zoomed out at cruise altitude
  const s = Math.max(vp.zoom, 2.35);

  const gearIntact = ac.landingGearCondition > 0.15;
  const mainComp = ac.contacts[0]?.compression ?? 0;
  const noseComp = ac.contacts[1]?.compression ?? 0;

  // Ground shadow right below aircraft when close to surface (enhances landing height judgment!)
  if (ac.agl < 28 && !ac.crashed) {
    ctx.save();
    ctx.rotate(ac.theta); // un-rotate shadow onto horizontal ground plane
    const shadowAlpha = clamp((1 - ac.agl / 28) * 0.18, 0, 0.18);
    const shadowY = ac.agl * vp.zoom;
    ctx.fillStyle = PALETTE.ink;
    ctx.globalAlpha = shadowAlpha;
    ctx.beginPath();
    ctx.ellipse(0, shadowY, 7.2 * s * (1 - ac.agl * 0.015), 1.3 * s * 0.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 1. Landing Gear struts & tires
  if (gearIntact) {
    ctx.strokeStyle = PALETTE.graphite;
    ctx.lineWidth = Math.max(1.4, 0.24 * s);
    ctx.lineCap = 'round';

    const mainWheelY = (2.15 - mainComp) * s;
    const noseWheelY = (2.15 - noseComp) * s;
    const wheelR = Math.max(2.0, 0.36 * s);

    ctx.beginPath();
    ctx.moveTo(-0.65 * s, 0.65 * s);
    ctx.lineTo(-0.65 * s, mainWheelY - wheelR * 0.45);
    ctx.moveTo(4.55 * s, 0.65 * s);
    ctx.lineTo(4.55 * s, noseWheelY - wheelR * 0.45);
    ctx.stroke();

    ctx.fillStyle = PALETTE.ink;
    ctx.beginPath();
    ctx.arc(-0.65 * s, mainWheelY - wheelR * 0.3, wheelR, 0, Math.PI * 2);
    ctx.arc(4.55 * s, noseWheelY - wheelR * 0.3, wheelR * 0.84, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. Engine thrust slipstream & subtle spinning prop disc (disappears cleanly on shutdown)
  if (ac.engineRunning && ac.rpm > 0.05 && !ac.crashed) {
    const plumeLen = (1.4 + ac.rpm * 4.4) * s;
    ctx.save();
    ctx.strokeStyle = PALETTE.accent;
    ctx.globalAlpha = 0.16 + ac.rpm * 0.26;
    ctx.lineWidth = Math.max(1.2, 0.28 * s);
    ctx.beginPath();
    ctx.moveTo(-1.0 * s, 0.25 * s);
    ctx.lineTo(-1.0 * s - plumeLen, 0.25 * s);
    ctx.stroke();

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

  // 4. Moving horizontal elevator surface
  ctx.save();
  ctx.translate(-6.7 * s, -0.55 * s);
  ctx.rotate(ac.elevator * 0.40);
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

  // 7. Wing & engine nacelle
  ctx.fillStyle = PALETTE.graphite;
  ctx.beginPath();
  ctx.moveTo(2.2 * s, 0.12 * s);
  ctx.lineTo(-2.5 * s, 0.35 * s);
  ctx.lineTo(-2.3 * s, 0.78 * s);
  ctx.lineTo(2.4 * s, 0.52 * s);
  ctx.closePath();
  ctx.fill();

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

function drawInstrumentationHud(
  ctx: CanvasRenderingContext2D,
  world: FlightWorld,
  width: number,
  height: number
): void {
  const ac = world.aircraft;
  const t = world.terrain;
  const pax = world.passengerSummary;
  const edge = 14; // Equal left/right content edges (Taste Skill rule 4)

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

  // 1. Clean Flush Pure-White Top Instrument Header (no blurry glass slop, crisp 1px hairline)
  const topH = 38;
  ctx.fillStyle = PALETTE.white;
  ctx.fillRect(0, 0, width, topH);
  ctx.fillStyle = PALETTE.hairline;
  ctx.fillRect(0, topH, width, 1);

  const innerW = width - edge * 2;
  const colW = innerW / 4;
  const items = [
    { label: 'IAS', value: `${iasKnots}`, unit: 'KT', alert: ac.airspeed > world.config.vNeverExceed },
    { label: 'AGL', value: `${aglMeters}`, unit: 'M', alert: world.warnings.active.TERRAIN || world.warnings.active.PULL_UP },
    {
      label: 'V/S',
      value: `${vsiMps >= 0 ? '+' : ''}${vsiMps.toFixed(1)}`,
      unit: '',
      alert: world.warnings.active.SINK_RATE || world.warnings.active.DONT_SINK,
    },
    { label: 'DST', value: distText, unit: '', alert: false },
  ];

  for (let i = 0; i < items.length; i += 1) {
    const cx = edge + colW * (i + 0.5);
    const it = items[i];

    // Subtle vertical divider between instrument cells
    if (i > 0) {
      ctx.fillStyle = PALETTE.hairline;
      ctx.fillRect(edge + colW * i, 8, 1, 22);
    }

    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.muted;
    ctx.font = `600 7.5px ${FONT_MONO}`;
    ctx.fillText(it.label, cx, 12);

    ctx.fillStyle = it.alert ? PALETTE.alert : PALETTE.ink;
    ctx.font = `700 12px ${FONT_MONO}`;
    ctx.fillText(`${it.value}${it.unit}`, cx, 29);
  }

  // Subtle route progress hairline along bottom of top HUD (single cobalt accent line)
  const routeSpan = Math.max(1, t.arrivalEnd - t.departureStart);
  const progress = clamp((ac.x - t.departureStart) / routeSpan, 0, 1);
  ctx.fillStyle = PALETTE.accent;
  ctx.fillRect(0, topH - 1.5, width * progress, 1.5);

  // 2. Crisp Aviation Master Warning / Caution Annunciator (sharp 4px architectural corners)
  const activeWarnings = getActiveWarningsSorted(world.warnings);
  if (activeWarnings.length > 0) {
    const topId: WarningId = activeWarnings[0];
    const def = WARNING_DEFINITIONS[topId];
    const blink = Math.floor(world.simTime * 4.5) % 2 === 0;
    const isCritical = def.severity === 'critical';

    const bannerW = Math.min(innerW, 220);
    const bannerX = (width - bannerW) * 0.5;
    const bannerY = topH + 8;

    ctx.fillStyle = isCritical
      ? blink
        ? PALETTE.alert
        : PALETTE.white
      : PALETTE.cautionBg;
    ctx.strokeStyle = isCritical ? PALETTE.alert : PALETTE.caution;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(bannerX, bannerY, bannerW, 24, 4);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = isCritical
      ? blink
        ? PALETTE.white
        : PALETTE.alert
      : '#92400E';
    ctx.font = `700 10.5px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText(def.text, width * 0.5, bannerY + 15.5);
  }

  // 3. Clean-White Ground Prep Card (replaces heavy dark floating modal pill!)
  if (world.phase === 'ground-prep') {
    const cardW = Math.min(innerW, 272);
    const cardX = (width - cardW) * 0.5;
    const cardY = topH + 14;

    ctx.fillStyle = PALETTE.white;
    ctx.strokeStyle = PALETTE.border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(cardX, cardY, cardW, 44, 6);
    ctx.fill();
    ctx.stroke();

    // Left cobalt accent bar
    ctx.fillStyle = PALETTE.accent;
    ctx.fillRect(cardX, cardY + 6, 2.5, 32);

    ctx.textAlign = 'left';
    ctx.fillStyle = PALETTE.ink;
    ctx.font = `700 10px ${FONT_MONO}`;
    ctx.fillText(world.scenario.name, cardX + 11, cardY + 17);

    ctx.textAlign = 'right';
    ctx.fillStyle = PALETTE.accent;
    ctx.font = `600 8.5px ${FONT_MONO}`;
    ctx.fillText('TAP ROUTE ▸', cardX + cardW - 10, cardY + 17);

    ctx.textAlign = 'left';
    ctx.fillStyle = PALETTE.muted;
    ctx.font = `500 8.5px ${FONT_MONO}`;
    ctx.fillText(
      `HOLD → THROTTLE  ·  ↑ ROTATE  ·  ${(world.scenario.routeDistance / 1000).toFixed(1)} KM`,
      cardX + 11,
      cardY + 33
    );
  }

  // 4. Clean Flush Pure-White Bottom Instrument Strip
  const barH = 34;
  const barY = height - barH;
  ctx.fillStyle = PALETTE.white;
  ctx.fillRect(0, barY, width, barH);
  ctx.fillStyle = PALETTE.hairline;
  ctx.fillRect(0, barY, width, 1);

  const fuelPct = ac.initialFuelMass > 0 ? clamp(ac.fuelMass / ac.initialFuelMass, 0, 1) : 0;
  const intPct = clamp(ac.structuralIntegrity, 0, 1);
  const gap = 10;
  const segW = (innerW - gap * 3) / 4;

  drawPrecisionGauge(ctx, edge, barY + 7, segW, 'THR', ac.throttle, PALETTE.ink, ac.rpm);
  drawPrecisionGauge(
    ctx,
    edge + segW + gap,
    barY + 7,
    segW,
    'FUEL',
    fuelPct,
    fuelPct < 0.2 ? PALETTE.alert : PALETTE.graphite
  );
  drawPrecisionGauge(
    ctx,
    edge + (segW + gap) * 2,
    barY + 7,
    segW,
    'INT',
    intPct,
    intPct < 0.5 ? PALETTE.alert : PALETTE.graphite
  );

  // Compact Cabin Condition indicator (never displays final rating during flight)
  const cabX = edge + (segW + gap) * 3;
  const cabLabel =
    pax.deceased > 0
      ? 'LOSS'
      : pax.injured > 0
        ? 'INJ'
        : pax.cabinAudioState === 'screaming' || pax.cabinAudioState === 'panic'
          ? 'PANIC'
          : pax.cabinAudioState === 'nervous' || pax.cabinAudioState === 'gasps'
            ? 'TENSE'
            : pax.cabinAudioState === 'murmuring'
              ? 'UNSY'
              : 'CALM';
  const cabColor =
    cabLabel === 'LOSS' || cabLabel === 'INJ' || cabLabel === 'PANIC'
      ? PALETTE.alert
      : cabLabel === 'TENSE'
        ? PALETTE.caution
        : PALETTE.ink;

  ctx.textAlign = 'left';
  ctx.fillStyle = PALETTE.muted;
  ctx.font = `600 7px ${FONT_MONO}`;
  ctx.fillText('CABIN', cabX, barY + 13);

  ctx.fillStyle = cabColor;
  ctx.beginPath();
  ctx.arc(cabX + 3.5, barY + 23, 2.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = `700 9.5px ${FONT_MONO}`;
  ctx.fillText(cabLabel, cabX + 10, barY + 26);

  // Crisp brake tag above bottom bar when braking on ground
  if (ac.onGround && ac.brakeInput > 0.15) {
    ctx.fillStyle = PALETTE.white;
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 1.2;
    ctx.fillRect(width - edge - 44, barY - 22, 44, 16);
    ctx.strokeRect(width - edge - 44, barY - 22, 44, 16);
    ctx.fillStyle = PALETTE.ink;
    ctx.font = `700 8px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText('BRAKE', width - edge - 22, barY - 11);
  }

  ctx.restore();
}

function drawPrecisionGauge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  label: string,
  ratio: number,
  color: string,
  markerRatio?: number
): void {
  const pct = Math.round(clamp(ratio, 0, 1) * 100);
  ctx.textAlign = 'left';
  ctx.fillStyle = PALETTE.muted;
  ctx.font = `600 7px ${FONT_MONO}`;
  ctx.fillText(label, x, y + 6);

  ctx.textAlign = 'right';
  ctx.fillStyle = color;
  ctx.font = `700 8.5px ${FONT_MONO}`;
  ctx.fillText(`${pct}%`, x + w, y + 6);

  const trackY = y + 12;
  const trackH = 4;
  ctx.fillStyle = PALETTE.hairline;
  ctx.fillRect(x, trackY, w, trackH);

  ctx.fillStyle = color;
  ctx.fillRect(x, trackY, w * clamp(ratio, 0, 1), trackH);

  if (markerRatio !== undefined) {
    const mx = x + w * clamp(markerRatio, 0, 1);
    ctx.fillStyle = PALETTE.accent;
    ctx.fillRect(mx - 1, trackY - 2, 2, trackH + 4);
  }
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
  // Pure clean-white Swiss editorial aviation sheet
  ctx.fillStyle = PALETTE.white;
  ctx.fillRect(0, 0, width, height);

  const pad = 16; // Equal left/right content edges
  const innerW = width - pad * 2;

  const outcomeLabel =
    report.outcome === 'normal_landing'
      ? 'NORMAL LANDING'
      : report.outcome === 'emergency_landing'
        ? 'EMERGENCY LANDING'
        : 'CATASTROPHIC CRASH';

  // Top hairline header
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
    // Dominant Rating Percentage (Primary Hierarchy #1)
    const ratingStr = `${report.overallRating.toFixed(1)}%`;
    ctx.fillStyle = PALETTE.ink;
    ctx.font = `800 ${Math.min(42, Math.max(30, width * 0.11))}px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText(ratingStr, pad, 72);

    // Architectural framed Grade stamp on right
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

    // Best rating & route subline
    const bestPct = (world.saveData.bestRating / 100).toFixed(1);
    ctx.fillStyle = PALETTE.muted;
    ctx.font = `500 8.5px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText(`BEST ${bestPct}%  ·  ${world.scenario.name}`, pad, 88);

    // 5 Precision Category Bars (Secondary Hierarchy #2)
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

    // Hairline divider
    curY += 6;
    ctx.fillStyle = PALETTE.hairline;
    ctx.fillRect(pad, curY, innerW, 1);
    curY += 13;

    // 2-column Flight Telemetry Ledger (Tertiary Hierarchy #3)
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

    // Editorial left-accented passenger feedback (or neutral incident report)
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
    // Page 2: Route Selector & Achievements Logbook on pure white
    ctx.fillStyle = PALETTE.muted;
    ctx.font = `600 8px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText('NEXT ROUTE (↑ / ↓)', pad, 42);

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
      `${preset.passengerCount} PAX · WIND ${preset.baseWindX > 0 ? '+' : ''}${preset.baseWindX}m/s`,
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

  // Clean hairline footer bar
  ctx.fillStyle = PALETTE.hairline;
  ctx.fillRect(pad, height - 24, innerW, 1);
  ctx.fillStyle = PALETTE.graphite;
  ctx.font = `600 8px ${FONT_MONO}`;
  ctx.textAlign = 'center';
  ctx.fillText('TAP OR ACTION: FLY AGAIN   ·   ◄ / ► PAGE', width * 0.5, height - 9);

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
