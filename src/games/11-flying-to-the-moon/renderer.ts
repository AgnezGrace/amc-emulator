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

function worldToScreenX(wx: number, camX: number, zoom: number, width: number): number {
  return width * 0.34 + (wx - camX) * zoom;
}

function worldToScreenY(wy: number, camY: number, zoom: number, height: number): number {
  return height * 0.60 - (wy - camY) * zoom;
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, '0')}`;
}

function drawSkyAndMoon(
  ctx: CanvasRenderingContext2D,
  world: FlightWorld,
  width: number,
  height: number
): void {
  const altRatio = clamp(world.aircraft.altitude / 900, 0, 1);

  // Restrained monochromatic / cool slate atmospheric sky
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  const topL = Math.round(234 - altRatio * 56);
  const midL = Math.round(244 - altRatio * 34);
  const botL = Math.round(250 - altRatio * 18);
  grad.addColorStop(0, `rgb(${topL - 10}, ${topL - 3}, ${topL + 8})`);
  grad.addColorStop(0.65, `rgb(${midL - 4}, ${midL}, ${midL + 5})`);
  grad.addColorStop(1, `rgb(${botL}, ${botL + 2}, ${botL + 4})`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Distant crescent Moon in the upper sky (subtle thematic signature)
  const moonX = width * 0.81 - world.camera.x * 0.0025;
  const moonY = height * 0.19 + clamp(altRatio * -16, -16, 0);
  const moonR = Math.min(width, height) * 0.048;

  ctx.save();
  ctx.fillStyle = altRatio > 0.35 ? '#F8FAFC' : '#CBD5E1';
  ctx.globalAlpha = 0.52 + altRatio * 0.35;
  ctx.beginPath();
  ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2);
  ctx.fill();

  // Crescent shadow cutout
  ctx.fillStyle = `rgb(${topL - 8}, ${topL - 1}, ${topL + 8})`;
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.arc(moonX - moonR * 0.34, moonY - moonR * 0.12, moonR * 0.88, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Subtle parallax distant ridge layers (2 clean geometric silhouettes)
  drawParallaxLayer(ctx, world.camera.x, world.camera.y, width, height, 0.14, 0.72, '#DDE5EF', 42, 0.0011, 1.3);
  drawParallaxLayer(ctx, world.camera.x, world.camera.y, width, height, 0.28, 0.78, '#CBD5E1', 56, 0.0019, 3.7);
}

function drawParallaxLayer(
  ctx: CanvasRenderingContext2D,
  camX: number,
  camY: number,
  width: number,
  height: number,
  parallax: number,
  baseFracY: number,
  fill: string,
  amp: number,
  freq: number,
  phase: number
): void {
  const baseY = height * baseFracY + clamp(camY * parallax * 0.22, -40, 80);
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(0, height);
  const step = Math.max(12, width / 26);
  for (let sx = 0; sx <= width + step; sx += step) {
    const wx = sx + camX * parallax;
    const h =
      Math.sin(wx * freq + phase) * amp * 0.6 +
      Math.sin(wx * freq * 2.3 + phase * 1.9) * amp * 0.28 +
      Math.cos(wx * freq * 4.1) * amp * 0.12;
    ctx.lineTo(sx, baseY - Math.max(-amp * 0.4, h));
  }
  ctx.lineTo(width, height);
  ctx.closePath();
  ctx.fill();
}

function drawWindStreaks(
  ctx: CanvasRenderingContext2D,
  world: FlightWorld,
  width: number,
  height: number
): void {
  const ac = world.aircraft;
  if (ac.airspeed < 12) return;

  const alpha = clamp((ac.airspeed - 12) / 90, 0, 0.28);
  const vax = ac.forces.relativeAir.x;
  const vay = ac.forces.relativeAir.y;
  const speed = Math.max(1, Math.hypot(vax, vay));
  const dx = -(vax / speed);
  const dy = vay / speed; // screen Y inverted

  ctx.save();
  ctx.strokeStyle = '#475569';
  ctx.globalAlpha = alpha;
  ctx.lineWidth = 1;

  const count = 14;
  const len = clamp(10 + ac.airspeed * 0.34, 12, 48);
  const offsetX = world.camera.x * world.camera.zoom * 0.9;
  const offsetY = world.camera.y * world.camera.zoom * 0.9;

  ctx.beginPath();
  for (let i = 0; i < count; i += 1) {
    const seedX = ((i * 197.3 - offsetX) % (width + 80) + (width + 80)) % (width + 80) - 40;
    const seedY = ((i * 131.7 + offsetY) % (height + 60) + (height + 60)) % (height + 60) - 30;
    ctx.moveTo(seedX, seedY);
    ctx.lineTo(seedX + dx * len, seedY + dy * len);
  }
  ctx.stroke();
  ctx.restore();
}

function drawTerrainAndRunways(
  ctx: CanvasRenderingContext2D,
  world: FlightWorld,
  width: number,
  height: number
): void {
  const { terrain, camera } = world;
  const { x: camX, y: camY, zoom } = camera;

  const minWorldX = camX - (width * 0.45) / zoom - 40;
  const maxWorldX = camX + (width * 0.85) / zoom + 40;
  const stepMeters = clamp(6 / zoom, 2, 16);

  // Foreground procedural terrain polygon
  ctx.beginPath();
  const firstSx = worldToScreenX(minWorldX, camX, zoom, width);
  ctx.moveTo(firstSx, height + 4);

  for (let wx = minWorldX; wx <= maxWorldX; wx += stepMeters) {
    const wy = sampleTerrainHeight(terrain, wx);
    const sx = worldToScreenX(wx, camX, zoom, width);
    const sy = worldToScreenY(wy, camY, zoom, height);
    ctx.lineTo(sx, sy);
  }
  const endSy = worldToScreenY(sampleTerrainHeight(terrain, maxWorldX), camY, zoom, height);
  ctx.lineTo(worldToScreenX(maxWorldX, camX, zoom, width), endSy);
  ctx.lineTo(worldToScreenX(maxWorldX, camX, zoom, width), height + 4);
  ctx.closePath();

  ctx.fillStyle = '#1E293B';
  ctx.fill();

  // Crisp top terrain ridge highlight
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 2;
  ctx.beginPath();
  let started = false;
  for (let wx = minWorldX; wx <= maxWorldX; wx += stepMeters) {
    const wy = sampleTerrainHeight(terrain, wx);
    const sx = worldToScreenX(wx, camX, zoom, width);
    const sy = worldToScreenY(wy, camY, zoom, height);
    if (!started) {
      ctx.moveTo(sx, sy);
      started = true;
    } else {
      ctx.lineTo(sx, sy);
    }
  }
  ctx.stroke();

  // Draw Departure & Arrival Runways
  drawRunwayStrip(
    ctx,
    terrain.departureStart,
    terrain.departureEnd,
    terrain.departureElevation,
    'DEP',
    false,
    world,
    width,
    height
  );
  drawRunwayStrip(
    ctx,
    terrain.arrivalStart,
    terrain.arrivalEnd,
    terrain.arrivalElevation,
    'ARR',
    true,
    world,
    width,
    height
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
  width: number,
  height: number
): void {
  const { x: camX, y: camY, zoom } = world.camera;
  const sx1 = worldToScreenX(startX, camX, zoom, width);
  const sx2 = worldToScreenX(endX, camX, zoom, width);
  if (sx2 < -40 || sx1 > width + 40) return;

  const sy = worldToScreenY(elev, camY, zoom, height);
  const rwyWidth = Math.max(4, sx2 - sx1);

  // Asphalt deck surface
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(sx1, sy - 1.5, rwyWidth, 7);

  // Crisp top concrete edge
  ctx.fillStyle = '#E2E8F0';
  ctx.fillRect(sx1, sy - 1.5, rwyWidth, 2);

  // Centerline dashes
  ctx.save();
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 1.2;
  ctx.setLineDash([Math.max(4, 14 * zoom * 0.16), Math.max(4, 14 * zoom * 0.16)]);
  ctx.beginPath();
  ctx.moveTo(sx1 + 8, sy + 2);
  ctx.lineTo(sx2 - 8, sy + 2);
  ctx.stroke();
  ctx.restore();

  // Threshold markers (left & right ends)
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(sx1 + 2, sy - 4, 3, 5);
  ctx.fillRect(sx2 - 5, sy - 4, 3, 5);

  // Distance remaining markers every 250 m
  ctx.fillStyle = '#64748B';
  ctx.font = `600 8px ${FONT_MONO}`;
  ctx.textAlign = 'center';
  for (let d = 250; d < endX - startX - 100; d += 250) {
    const mx = worldToScreenX(startX + d, camX, zoom, width);
    if (mx > -20 && mx < width + 20) {
      ctx.fillRect(mx - 0.5, sy + 5, 1, 4);
    }
  }

  // Runway beacon & Arrival PAPI glideslope guidance
  if (isArrival) {
    const ac = world.aircraft;
    const distToThreshold = startX + 120 - ac.x;
    const heightAboveThreshold = ac.y - elev;
    const glideAngle =
      distToThreshold > 20
        ? Math.atan2(heightAboveThreshold, distToThreshold) * RAD_TO_DEG
        : 3.0;

    // 2-light PAPI indicator: 2 white = high (>4.5°), 1 white 1 red = on glide (2.2°..4.5°), 2 red = low (<2.2°)
    const papiX = sx1 + Math.min(28, rwyWidth * 0.12);
    const papiY = sy - 9;
    const light1White = glideAngle >= 2.3;
    const light2White = glideAngle >= 4.6;

    ctx.fillStyle = light1White ? '#F8FAFC' : '#DC2626';
    ctx.beginPath();
    ctx.arc(papiX, papiY, 2.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = light2White ? '#F8FAFC' : '#DC2626';
    ctx.beginPath();
    ctx.arc(papiX + 8, papiY, 2.8, 0, Math.PI * 2);
    ctx.fill();
  }

  // Compact minimalist runway tag
  if (sx1 > -30 && sx1 < width + 30) {
    ctx.fillStyle = '#475569';
    ctx.font = `700 9px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText(label, sx1 + 4, sy + 18);
  }
}

function drawAircraft(
  ctx: CanvasRenderingContext2D,
  world: FlightWorld,
  width: number,
  height: number
): void {
  const ac = world.aircraft;
  const { x: camX, y: camY, zoom } = world.camera;

  const sx = worldToScreenX(ac.x, camX, zoom, width);
  const sy = worldToScreenY(ac.y, camY, zoom, height);

  // Subtle stall buffet visual jitter (cosmetic only)
  const sep = ac.onGround ? 0 : Math.max(0, ac.forces.flowSeparation - 0.35);
  const buffetY = sep > 0 ? Math.sin(world.simTime * 52) * sep * 2.2 : 0;

  ctx.save();
  ctx.translate(sx, sy + buffetY);
  // Screen Y is down, world theta is +nose-up => rotate by -theta
  ctx.rotate(-ac.theta);

  // Scale from meters to screen pixels (minimum readable scale when zoomed far out)
  const s = Math.max(zoom, 2.4);

  const gearIntact = ac.landingGearCondition > 0.15;
  const mainComp = ac.contacts[0]?.compression ?? 0;
  const noseComp = ac.contacts[1]?.compression ?? 0;

  // 1. Landing Gear (drawn behind fuselage)
  if (gearIntact) {
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = Math.max(1.4, 0.24 * s);
    ctx.lineCap = 'round';

    const mainWheelY = (2.15 - mainComp) * s;
    const noseWheelY = (2.15 - noseComp) * s;
    const wheelR = Math.max(2.0, 0.36 * s);

    // Main strut
    ctx.beginPath();
    ctx.moveTo(-0.65 * s, 0.65 * s);
    ctx.lineTo(-0.65 * s, mainWheelY - wheelR * 0.5);
    ctx.stroke();

    // Nose strut
    ctx.beginPath();
    ctx.moveTo(4.55 * s, 0.65 * s);
    ctx.lineTo(4.55 * s, noseWheelY - wheelR * 0.5);
    ctx.stroke();

    // Tires
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.arc(-0.65 * s, mainWheelY - wheelR * 0.35, wheelR, 0, Math.PI * 2);
    ctx.arc(4.55 * s, noseWheelY - wheelR * 0.35, wheelR * 0.85, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. Engine thrust plume (clean subtle slipstream line; disappears on engine shutdown)
  if (ac.engineRunning && ac.rpm > 0.12 && !ac.crashed) {
    const plumeLen = (1.5 + ac.rpm * 4.2) * s;
    ctx.save();
    ctx.strokeStyle = '#64748B';
    ctx.globalAlpha = 0.22 + ac.rpm * 0.32;
    ctx.lineWidth = Math.max(1.2, 0.32 * s);
    ctx.beginPath();
    ctx.moveTo(-1.1 * s, 0.2 * s);
    ctx.lineTo(-1.1 * s - plumeLen, 0.2 * s);
    ctx.stroke();
    ctx.restore();
  }

  // 3. Vertical tail fin
  ctx.fillStyle = ac.crashed ? '#475569' : '#0F172A';
  ctx.beginPath();
  ctx.moveTo(-5.2 * s, -0.35 * s);
  ctx.lineTo(-7.9 * s, -3.55 * s);
  ctx.lineTo(-6.1 * s, -3.55 * s);
  ctx.lineTo(-3.4 * s, -0.55 * s);
  ctx.closePath();
  ctx.fill();

  // 4. Moving horizontal stabilizer / elevator
  ctx.save();
  ctx.translate(-6.7 * s, -0.6 * s);
  ctx.rotate(ac.elevator * 0.38);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = Math.max(1.5, 0.28 * s);
  ctx.beginPath();
  ctx.moveTo(0.8 * s, 0);
  ctx.lineTo(-1.2 * s, 0);
  ctx.stroke();
  ctx.restore();

  // 5. Fuselage silhouette (sleek commuter airliner)
  ctx.fillStyle = ac.crashed ? '#334155' : '#0F172A';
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

  // 6. High-contrast fuselage stripe & cockpit/cabin windows
  ctx.fillStyle = '#F8FAFC';
  // Cockpit windshield
  ctx.beginPath();
  ctx.moveTo(5.85 * s, -0.15 * s);
  ctx.lineTo(4.75 * s, -0.76 * s);
  ctx.lineTo(4.15 * s, -0.76 * s);
  ctx.lineTo(4.15 * s, -0.15 * s);
  ctx.closePath();
  ctx.fill();

  // Cabin passenger windows (6 compact crisp rectangles)
  const winW = Math.max(1.2, 0.48 * s);
  const winH = Math.max(1.1, 0.38 * s);
  for (let i = 0; i < 6; i += 1) {
    const wx = (2.8 - i * 1.08) * s;
    ctx.fillRect(wx, -0.52 * s, winW, winH);
  }

  // 7. Wing & engine nacelle silhouette
  ctx.fillStyle = '#475569';
  ctx.beginPath();
  ctx.moveTo(2.1 * s, 0.1 * s);
  ctx.lineTo(-2.6 * s, 0.35 * s);
  ctx.lineTo(-2.4 * s, 0.78 * s);
  ctx.lineTo(2.3 * s, 0.52 * s);
  ctx.closePath();
  ctx.fill();

  // 8. Stall airflow separation visual cue (subtle wavy separation lines over wing)
  if (sep > 0.12 && !ac.crashed) {
    ctx.strokeStyle = '#DC2626';
    ctx.globalAlpha = clamp(sep * 0.75, 0.15, 0.75);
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
  width: number,
  height: number
): void {
  const ac = world.aircraft;
  const { x: camX, y: camY, zoom } = world.camera;
  const sx = worldToScreenX(ac.x, camX, zoom, width);
  const sy = worldToScreenY(ac.y, camY, zoom, height);

  const forceScale = 0.00095; // pixels per Newton

  const drawVector = (fx: number, fy: number, color: string, label: string) => {
    const dx = fx * forceScale;
    const dy = -fy * forceScale;
    const len = Math.hypot(dx, dy);
    if (len < 3) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + dx, sy + dy);
    ctx.stroke();
    ctx.font = `700 8px ${FONT_MONO}`;
    ctx.fillText(label, sx + dx + 3, sy + dy);
    ctx.restore();
  };

  drawVector(ac.forces.lift.x, ac.forces.lift.y, '#2563EB', 'L');
  drawVector(ac.forces.drag.x, ac.forces.drag.y, '#D97706', 'D');
  drawVector(ac.forces.thrust.x, ac.forces.thrust.y, '#059669', 'T');
  drawVector(ac.forces.gravity.x, ac.forces.gravity.y, '#475569', 'G');

  // Velocity & relative airflow vectors
  const velScale = 0.65;
  ctx.save();
  ctx.strokeStyle = '#0891B2';
  ctx.lineWidth = 1.4;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(sx + ac.vx * velScale, sy - ac.vy * velScale);
  ctx.stroke();

  // Predicted terrain clearance trajectory
  ctx.strokeStyle = ac.forces.timeToTerrainImpact < 3 ? '#DC2626' : '#64748B';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  for (let t = 0.5; t <= 4.5; t += 0.5) {
    const px = worldToScreenX(ac.x + ac.vx * t, camX, zoom, width);
    const py = worldToScreenY(ac.y + ac.vy * t, camY, zoom, height);
    ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.setLineDash([]);

  // Center of Mass crosshair
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(sx - 5, sy);
  ctx.lineTo(sx + 5, sy);
  ctx.moveTo(sx, sy - 5);
  ctx.lineTo(sx, sy + 5);
  ctx.stroke();

  // Ground contact points
  for (const cp of ac.contacts) {
    const cx = worldToScreenX(cp.worldX, camX, zoom, width);
    const cy = worldToScreenY(cp.worldY, camY, zoom, height);
    ctx.fillStyle = cp.inContact ? '#DC2626' : '#16A34A';
    ctx.beginPath();
    ctx.arc(cx, cy, 2.6, 0, Math.PI * 2);
    ctx.fill();
  }

  // Compact numeric telemetry debug block
  const bx = 8;
  const by = 52;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
  ctx.fillRect(bx, by, 152, 66);
  ctx.fillStyle = '#F8FAFC';
  ctx.font = `500 8.5px ${FONT_MONO}`;
  ctx.textAlign = 'left';
  ctx.fillText(
    `AoA ${(ac.angleOfAttack * RAD_TO_DEG).toFixed(1)}°  CL ${ac.forces.liftCoeff.toFixed(2)}  CD ${ac.forces.dragCoeff.toFixed(3)}`,
    bx + 5,
    by + 13
  );
  ctx.fillText(
    `n ${ac.loadFactor.toFixed(2)}G  Sep ${(ac.forces.flowSeparation * 100).toFixed(0)}%  m ${Math.round(ac.mass)}kg`,
    bx + 5,
    by + 26
  );
  ctx.fillText(
    `Vair ${ac.airspeed.toFixed(1)}  Vgnd ${ac.groundSpeed.toFixed(1)} m/s`,
    bx + 5,
    by + 39
  );
  ctx.fillText(
    `Wind ${ac.forces.wind.x.toFixed(1)},${ac.forces.wind.y.toFixed(1)}  Clr ${ac.forces.predictedClearance.toFixed(0)}m`,
    bx + 5,
    by + 52
  );
  ctx.fillText(
    `Gear ${(ac.landingGearCondition * 100).toFixed(0)}%  Eng ${(ac.engineCondition * 100).toFixed(0)}%`,
    bx + 5,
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

  // 1. Minimalist Top Instrument Strip (4 crisp columns)
  ctx.save();
  ctx.fillStyle = 'rgba(248, 250, 252, 0.88)';
  ctx.fillRect(0, 0, width, 34);
  ctx.fillStyle = '#CBD5E1';
  ctx.fillRect(0, 34, width, 1);

  const colW = width / 4;
  const items = [
    { label: 'IAS', value: `${iasKnots}KT`, alert: ac.airspeed > world.config.vNeverExceed },
    { label: 'AGL', value: `${aglMeters}M`, alert: world.warnings.active.TERRAIN || world.warnings.active.PULL_UP },
    {
      label: 'V/S',
      value: `${vsiMps >= 0 ? '+' : ''}${vsiMps.toFixed(1)}`,
      alert: world.warnings.active.SINK_RATE || world.warnings.active.DONT_SINK,
    },
    { label: 'DST', value: distText, alert: false },
  ];

  ctx.textAlign = 'center';
  for (let i = 0; i < items.length; i += 1) {
    const cx = colW * (i + 0.5);
    const it = items[i];
    ctx.fillStyle = '#64748B';
    ctx.font = `600 7.5px ${FONT_MONO}`;
    ctx.fillText(it.label, cx, 11);

    ctx.fillStyle = it.alert ? '#DC2626' : '#0F172A';
    ctx.font = `700 12px ${FONT_MONO}`;
    ctx.fillText(it.value, cx, 26);
  }

  // 2. Active Cockpit Warning Banner (visual accessibility even when muted)
  const activeWarnings = getActiveWarningsSorted(world.warnings);
  if (activeWarnings.length > 0) {
    const topId: WarningId = activeWarnings[0];
    const def = WARNING_DEFINITIONS[topId];
    const blink = Math.floor(world.simTime * 5) % 2 === 0;
    const isCritical = def.severity === 'critical';

    const bannerW = Math.min(width - 24, 210);
    const bannerX = (width - bannerW) * 0.5;
    const bannerY = 40;

    ctx.fillStyle = isCritical
      ? blink
        ? '#B91C1C'
        : '#0F172A'
      : '#0F172A';
    ctx.beginPath();
    ctx.roundRect(bannerX, bannerY, bannerW, 22, 6);
    ctx.fill();

    ctx.fillStyle = isCritical ? '#FFFFFF' : '#FBBF24';
    ctx.font = `700 10.5px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText(def.text, width * 0.5, bannerY + 14.5);
  }

  // 3. Minimal Ground Prep departure cue (no preflight menu!)
  if (world.phase === 'ground-prep') {
    const pillW = Math.min(width - 28, 254);
    const pillX = (width - pillW) * 0.5;
    const pillY = height * 0.25;

    ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, 42, 10);
    ctx.fill();

    ctx.fillStyle = '#F8FAFC';
    ctx.font = `700 10px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText(`${world.scenario.name}  ·  ${Math.round(world.scenario.routeDistance / 1000 * 10) / 10} KM`, width * 0.5, pillY + 16);

    ctx.fillStyle = '#CBD5E1';
    ctx.font = `500 9px ${FONT_MONO}`;
    ctx.fillText('HOLD → THROTTLE  ·  ↑ ROTATE  ·  TAP TOP FOR ROUTE', width * 0.5, pillY + 32);
  }

  // 4. Compact Bottom Telemetry Strip (Throttle, Fuel, Integrity, Cabin Condition)
  const barH = 30;
  const barY = height - barH;
  ctx.fillStyle = 'rgba(248, 250, 252, 0.90)';
  ctx.fillRect(0, barY, width, barH);
  ctx.fillStyle = '#CBD5E1';
  ctx.fillRect(0, barY, width, 1);

  const fuelPct =
    ac.initialFuelMass > 0 ? clamp(ac.fuelMass / ac.initialFuelMass, 0, 1) : 0;
  const intPct = clamp(ac.structuralIntegrity, 0, 1);

  const pad = 8;
  const segW = (width - pad * 2 - 18) / 4;

  // Throttle bar with actual RPM marker
  drawMiniGauge(ctx, pad, barY + 5, segW, 'THR', ac.throttle, '#0F172A', ac.rpm);
  // Fuel bar
  drawMiniGauge(
    ctx,
    pad + (segW + 6),
    barY + 5,
    segW,
    'FUEL',
    fuelPct,
    fuelPct < 0.2 ? '#DC2626' : '#334155'
  );
  // Structural Integrity bar
  drawMiniGauge(
    ctx,
    pad + (segW + 6) * 2,
    barY + 5,
    segW,
    'INT',
    intPct,
    intPct < 0.5 ? '#DC2626' : '#334155'
  );

  // Cabin Condition compact indicator (NO final rating shown during flight!)
  const cabX = pad + (segW + 6) * 3;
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
      ? '#DC2626'
      : cabLabel === 'TENSE'
        ? '#B45309'
        : '#0F172A';

  ctx.textAlign = 'left';
  ctx.fillStyle = '#64748B';
  ctx.font = `600 7px ${FONT_MONO}`;
  ctx.fillText('CABIN', cabX, barY + 11);

  ctx.fillStyle = cabColor;
  ctx.beginPath();
  ctx.arc(cabX + 4, barY + 21, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = `700 9.5px ${FONT_MONO}`;
  ctx.fillText(cabLabel, cabX + 10, barY + 24);

  // Brake active indicator on ground
  if (ac.onGround && ac.brakeInput > 0.15) {
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(width - 48, barY - 18, 42, 14);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 8px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText('BRK', width - 27, barY - 8);
  }

  ctx.restore();
}

function drawMiniGauge(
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
  ctx.fillStyle = '#64748B';
  ctx.font = `600 7px ${FONT_MONO}`;
  ctx.fillText(label, x, y + 6);

  ctx.textAlign = 'right';
  ctx.fillStyle = color;
  ctx.font = `700 8px ${FONT_MONO}`;
  ctx.fillText(`${pct}%`, x + w, y + 6);

  const trackY = y + 11;
  const trackH = 6;
  ctx.fillStyle = '#E2E8F0';
  ctx.fillRect(x, trackY, w, trackH);

  ctx.fillStyle = color;
  ctx.fillRect(x, trackY, w * clamp(ratio, 0, 1), trackH);

  if (markerRatio !== undefined) {
    const mx = x + w * clamp(markerRatio, 0, 1);
    ctx.fillStyle = '#2563EB';
    ctx.fillRect(mx - 1, trackY - 1, 2, trackH + 2);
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
  // Clean minimalist monochromatic paper-slate overlay
  ctx.fillStyle = 'rgba(248, 250, 252, 0.96)';
  ctx.fillRect(0, 0, width, height);

  const pad = Math.max(12, width * 0.045);
  const innerW = width - pad * 2;

  // Header bar: Outcome + Page indicator
  const outcomeLabel =
    report.outcome === 'normal_landing'
      ? 'NORMAL LANDING'
      : report.outcome === 'emergency_landing'
        ? 'EMERGENCY LANDING'
        : 'CATASTROPHIC CRASH';

  ctx.fillStyle = report.safetyFailed ? '#B91C1C' : '#0F172A';
  ctx.font = `700 9.5px ${FONT_MONO}`;
  ctx.textAlign = 'left';
  ctx.fillText(outcomeLabel, pad, 20);

  ctx.fillStyle = '#64748B';
  ctx.textAlign = 'right';
  ctx.fillText(
    world.reportPage === 0 ? 'REPORT [1/2]' : 'LOGBOOK [2/2]',
    width - pad,
    20
  );

  ctx.fillStyle = '#CBD5E1';
  ctx.fillRect(pad, 26, innerW, 1);

  if (world.reportPage === 0) {
    // Dominant Rating Percentage + Grade Badge
    const ratingStr = `${report.overallRating.toFixed(1)}%`;
    ctx.fillStyle = '#0F172A';
    ctx.font = `800 ${Math.min(44, Math.max(30, width * 0.115))}px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText(ratingStr, pad, 72);

    // Grade block on right
    const badgeSize = 46;
    const badgeX = width - pad - badgeSize;
    const badgeY = 34;
    ctx.fillStyle = report.safetyFailed ? '#B91C1C' : '#0F172A';
    ctx.beginPath();
    ctx.roundRect(badgeX, badgeY, badgeSize, badgeSize, 8);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 26px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText(report.grade, badgeX + badgeSize * 0.5, badgeY + 32);

    // Best rating micro-label
    const bestPct = (world.saveData.bestRating / 100).toFixed(1);
    ctx.fillStyle = '#64748B';
    ctx.font = `600 8.5px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText(`BEST ${bestPct}%  ·  ${world.scenario.name}`, pad, 86);

    // 5 Category Bars
    const cats = [
      { label: 'TAKEOFF', val: report.categories.takeoff },
      { label: 'STABILITY', val: report.categories.stability },
      { label: 'COMFORT', val: report.categories.comfort },
      { label: 'MANAGEMENT', val: report.categories.management },
      { label: 'LANDING', val: report.categories.landing },
    ];

    let curY = 98;
    const rowH = Math.min(18, Math.max(14, (height - 220) / 8));
    for (const c of cats) {
      ctx.fillStyle = '#334155';
      ctx.font = `600 8.5px ${FONT_MONO}`;
      ctx.textAlign = 'left';
      ctx.fillText(c.label, pad, curY + 8);

      const barX = pad + 68;
      const barW = Math.max(50, innerW - 106);
      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(barX, curY + 2, barW, 6);
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(barX, curY + 2, barW * clamp(c.val / 100, 0, 1), 6);

      ctx.fillStyle = '#0F172A';
      ctx.textAlign = 'right';
      ctx.fillText(`${Math.round(c.val)}`, width - pad, curY + 8);
      curY += rowH;
    }

    // Divider
    curY += 4;
    ctx.fillStyle = '#CBD5E1';
    ctx.fillRect(pad, curY, innerW, 1);
    curY += 12;

    // Compact 2-column Flight Telemetry Grid (all Section 18 metrics)
    const halfW = innerW * 0.5;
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
      const mx = pad + col * (halfW + 6);
      const my = curY + row * 13;
      const colSpan = halfW - 6;

      ctx.fillStyle = '#64748B';
      ctx.textAlign = 'left';
      ctx.fillText(metrics[i][0], mx, my);

      ctx.fillStyle = '#0F172A';
      ctx.textAlign = 'right';
      ctx.fillText(metrics[i][1], mx + colSpan, my);
    }

    curY += 5 * 13 + 8;

    // Satirical Passenger Feedback (or neutral incident report)
    const quoteBoxH = Math.min(46, Math.max(32, height - curY - 34));
    ctx.fillStyle = '#F1F5F9';
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(pad, curY, innerW, quoteBoxH, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = report.safetyFailed ? '#991B1B' : '#1E293B';
    ctx.font = `${report.safetyFailed ? '600' : 'italic 500'} 9.5px ${FONT_SANS}`;
    ctx.textAlign = 'left';
    const quoteText = report.safetyFailed
      ? report.feedbackComment
      : `"${report.feedbackComment}"`;
    drawWrappedText(ctx, quoteText, pad + 8, curY + 15, innerW - 16, 13, 3);

    // Newly unlocked achievement toast if any
    if (report.newlyUnlockedAchievements.length > 0 && curY + quoteBoxH + 14 < height - 18) {
      const firstId = report.newlyUnlockedAchievements[0];
      const def = ACHIEVEMENTS.find((a) => a.id === firstId);
      if (def) {
        ctx.fillStyle = '#0F172A';
        ctx.font = `700 8.5px ${FONT_MONO}`;
        ctx.textAlign = 'center';
        const more =
          report.newlyUnlockedAchievements.length > 1
            ? ` +${report.newlyUnlockedAchievements.length - 1}`
            : '';
        ctx.fillText(`★ UNLOCKED: ${def.title.toUpperCase()}${more}`, width * 0.5, curY + quoteBoxH + 13);
      }
    }
  } else {
    // Page 1: Route Selector & Achievements Logbook
    ctx.fillStyle = '#0F172A';
    ctx.font = `700 9.5px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText('NEXT ROUTE (↑/↓)', pad, 42);

    const preset = SCENARIO_PRESETS[world.saveData.selectedScenario] ?? SCENARIO_PRESETS[0];
    ctx.fillStyle = '#F1F5F9';
    ctx.strokeStyle = '#94A3B8';
    ctx.beginPath();
    ctx.roundRect(pad, 48, innerW, 24, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#0F172A';
    ctx.font = `700 10px ${FONT_MONO}`;
    ctx.fillText(preset.name, pad + 8, 63);
    ctx.fillStyle = '#64748B';
    ctx.font = `500 8.5px ${FONT_MONO}`;
    ctx.textAlign = 'right';
    ctx.fillText(
      `${preset.passengerCount} PAX · WIND ${preset.baseWindX > 0 ? '+' : ''}${preset.baseWindX}m/s`,
      width - pad - 8,
      63
    );

    ctx.fillStyle = '#0F172A';
    ctx.font = `700 9.5px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText(
      `ACHIEVEMENTS (${world.saveData.achievements.length}/${ACHIEVEMENTS.length})`,
      pad,
      88
    );

    const unlocked = new Set(world.saveData.achievements);
    let ay = 102;
    const itemStep = Math.min(24, Math.max(17, (height - 130) / ACHIEVEMENTS.length));
    for (const ach of ACHIEVEMENTS) {
      const done = unlocked.has(ach.id);
      ctx.fillStyle = done ? '#0F172A' : '#94A3B8';
      ctx.font = `700 8.5px ${FONT_MONO}`;
      ctx.fillText(`${done ? '[x]' : '[ ]'} ${ach.title}`, pad, ay);

      ctx.fillStyle = '#64748B';
      ctx.font = `400 7.5px ${FONT_SANS}`;
      ctx.fillText(ach.description, pad + 22, ay + 9.5, innerW - 24);
      ay += itemStep;
    }
  }

  // Footer instructions
  ctx.fillStyle = '#475569';
  ctx.font = `600 8.5px ${FONT_MONO}`;
  ctx.textAlign = 'center';
  ctx.fillText(
    'TAP OR ACTION: FLY AGAIN  ·  ◄/► PAGE',
    width * 0.5,
    height - 9
  );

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

  ctx.save();
  drawSkyAndMoon(ctx, world, width, height);
  drawWindStreaks(ctx, world, width, height);
  drawTerrainAndRunways(ctx, world, width, height);
  drawAircraft(ctx, world, width, height);

  if (world.debugEnabled && world.phase !== 'complete') {
    drawDebugOverlay(ctx, world, width, height);
  }

  if (world.phase === 'complete' && world.report) {
    drawPostFlightReport(ctx, world, width, height);
  } else {
    drawInstrumentationHud(ctx, world, width, height);
  }

  ctx.restore();
}
