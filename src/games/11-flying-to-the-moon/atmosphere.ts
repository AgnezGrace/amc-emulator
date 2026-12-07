import { SEA_LEVEL_DENSITY, clamp, createSeededRng } from './config';
import type { ScenarioPreset, SurfaceType, TerrainProfile, TerrainSample, WindSample } from './types';

const SAMPLE_STEP = 20; // meters per terrain height sample

/**
 * International Standard Atmosphere (tropospheric approximation):
 * rho(h) = rho_0 * (1 - 2.25577e-5 * h)^4.25588
 */
export function computeAirDensity(altitude: number): number {
  const h = clamp(altitude, -500, 14000);
  const ratio = Math.max(0.15, 1 - 2.25577e-5 * h);
  return SEA_LEVEL_DENSITY * Math.pow(ratio, 4.25588);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Generates a deterministic, physically feasible procedural terrain & runway profile.
 * Departure runway sits flat at y = 0; arrival runway sits flat at arrivalElevation.
 * Both departure climbout and arrival glideslope corridors are guaranteed clear of cliffs.
 */
export function createTerrainProfile(scenario: ScenarioPreset): TerrainProfile {
  const rng = createSeededRng(scenario.seed ^ 0x9e3779b9);

  const departureStart = 0;
  const departureEnd = scenario.departureRunwayLength;
  const departureElevation = 0;
  const arrivalStart = departureEnd + scenario.routeDistance;
  const arrivalEnd = arrivalStart + scenario.arrivalRunwayLength;
  const arrivalElevation = scenario.arrivalElevation;

  // Extra buffer terrain before departure (-800m handled via clamping) and after arrival (+1800m)
  const totalLength = arrivalEnd + 1800;
  const sampleCount = Math.ceil(totalLength / SAMPLE_STEP) + 2;
  const heights = new Float32Array(sampleCount);

  // Harmonic ridge parameters (seeded)
  const p1 = rng() * Math.PI * 2;
  const p2 = rng() * Math.PI * 2;
  const p3 = rng() * Math.PI * 2;
  const p4 = rng() * Math.PI * 2;
  const f1 = (Math.PI * (1.2 + rng() * 1.1)) / Math.max(1200, scenario.routeDistance);
  const f2 = (Math.PI * (2.8 + rng() * 1.6)) / Math.max(1200, scenario.routeDistance);
  const f3 = (Math.PI * (5.5 + rng() * 2.5)) / Math.max(1200, scenario.routeDistance);
  const f4 = (Math.PI * (11.0 + rng() * 3.0)) / Math.max(1200, scenario.routeDistance);

  const flatMarginBeforeDep = 160;
  const depApronEnd = departureEnd + 45;
  const arrApronStart = arrivalStart - 45;
  const arrApronEnd = arrivalEnd + 45;
  const depClearEnd = departureEnd + 240;
  const arrClearStart = arrivalStart - 420;

  let maxTerrainHeight = Math.max(departureElevation, arrivalElevation);

  for (let i = 0; i < sampleCount; i += 1) {
    const x = i * SAMPLE_STEP;

    if (x <= depApronEnd) {
      heights[i] = departureElevation;
      continue;
    }

    if (x >= arrApronStart && x <= arrApronEnd) {
      heights[i] = arrivalElevation;
      continue;
    }

    if (x > arrApronEnd) {
      // Gentle graded terrain beyond arrival overrun (never an abrupt cliff off the runway)
      const past = x - arrApronEnd;
      const blend = smoothstep(0, 560, past);
      const undulation =
        (Math.sin(past * 0.0038 + p1) * 0.55 +
          Math.sin(past * 0.0095 + p2) * 0.3 +
          0.35) *
        Math.min(95, scenario.terrainMaxHeight * 0.4);
      heights[i] = Math.max(0, arrivalElevation + blend * undulation);
      maxTerrainHeight = Math.max(maxTerrainHeight, heights[i]);
      continue;
    }

    // En-route region between departure apron and arrival apron (exact C1 continuity at both thresholds)
    const u = smoothstep(depApronEnd, arrApronStart, x);
    const baseline =
      departureElevation * (1 - u) + arrivalElevation * u;

    // Smooth corridor envelope: 0 near departure & arrival, 1 mid-route
    const depRamp = smoothstep(depClearEnd - flatMarginBeforeDep, depClearEnd + 850, x);
    const arrRamp = 1 - smoothstep(arrClearStart - 1350, arrClearStart - 200, x);
    const corridorEnvelope = depRamp * arrRamp;

    const rawWave =
      0.50 * (0.5 + 0.5 * Math.sin(x * f1 + p1)) +
      0.27 * (0.5 + 0.5 * Math.sin(x * f2 + p2)) +
      0.15 * (0.5 + 0.5 * Math.sin(x * f3 + p3)) +
      0.08 * (0.5 + 0.5 * Math.sin(x * f4 + p4));

    const hillHeight = rawWave * scenario.terrainMaxHeight * corridorEnvelope;

    // Enforce safe climbout & standard 3-degree glideslope terrain clearance corridor
    const maxClimbCorridor =
      departureElevation + Math.max(0, x - departureEnd) * 0.12;
    const maxApproachCorridor =
      arrivalElevation + Math.max(0, arrivalStart - 550 - x) * 0.038;
    const corridorCap = Math.min(maxClimbCorridor, maxApproachCorridor);

    const h = Math.min(baseline + hillHeight, corridorCap);
    heights[i] = Math.max(0, h);
    if (heights[i] > maxTerrainHeight) {
      maxTerrainHeight = heights[i];
    }
  }

  const gustPhases = [
    rng() * Math.PI * 2,
    rng() * Math.PI * 2,
    rng() * Math.PI * 2,
    rng() * Math.PI * 2,
    rng() * Math.PI * 2,
    rng() * Math.PI * 2,
  ];

  const windShearAltitude = 140 + rng() * 190;

  return {
    seed: scenario.seed,
    departureStart,
    departureEnd,
    departureElevation,
    arrivalStart,
    arrivalEnd,
    arrivalElevation,
    totalLength,
    sampleStep: SAMPLE_STEP,
    heights,
    maxTerrainHeight,
    baseWindX: scenario.baseWindX,
    baseWindY: scenario.baseWindY,
    turbulenceIntensity: scenario.turbulenceIntensity,
    windShearStrength: scenario.windShearStrength,
    windShearAltitude,
    gustPhases,
  };
}

export function getSurfaceType(terrain: TerrainProfile, x: number): SurfaceType {
  if (terrain.infinitySurfaceSampler) {
    return terrain.infinitySurfaceSampler(x);
  }
  if (x >= terrain.departureStart && x <= terrain.departureEnd) {
    return 'departure-runway';
  }
  if (x >= terrain.arrivalStart && x <= terrain.arrivalEnd) {
    return 'arrival-runway';
  }
  return 'terrain';
}

export function sampleTerrainHeight(terrain: TerrainProfile, x: number): number {
  if (terrain.infinityHeightSampler) {
    return terrain.infinityHeightSampler(x);
  }
  if (x <= 0) {
    return terrain.departureElevation;
  }
  const maxIdx = terrain.heights.length - 1;
  const scaled = x / terrain.sampleStep;
  const idx = Math.floor(scaled);
  if (idx >= maxIdx) {
    return terrain.heights[maxIdx];
  }
  const frac = scaled - idx;
  const h0 = terrain.heights[idx];
  const h1 = terrain.heights[idx + 1];
  return h0 + (h1 - h0) * frac;
}

export function sampleTerrain(terrain: TerrainProfile, x: number): TerrainSample {
  const surface = getSurfaceType(terrain, x);
  if (surface === 'departure-runway') {
    return {
      height: terrain.departureElevation,
      slope: 0,
      normalX: 0,
      normalY: 1,
      surface,
    };
  }
  if (surface === 'arrival-runway') {
    return {
      height: terrain.arrivalElevation,
      slope: 0,
      normalX: 0,
      normalY: 1,
      surface,
    };
  }

  const height = sampleTerrainHeight(terrain, x);
  const dx = 4.0;
  const hLeft = sampleTerrainHeight(terrain, x - dx);
  const hRight = sampleTerrainHeight(terrain, x + dx);
  const slope = (hRight - hLeft) / (2 * dx);
  const invLen = 1 / Math.hypot(-slope, 1);

  return {
    height,
    slope,
    normalX: -slope * invLen,
    normalY: invLen,
    surface,
  };
}

/**
 * Temporally and spatially continuous atmospheric wind, shear, and turbulence model.
 * Uses smooth multi-frequency trigonometric field (no discontinuous per-frame jitter).
 */
export function sampleWind(
  terrain: TerrainProfile,
  x: number,
  y: number,
  time: number
): WindSample {
  const groundY = sampleTerrainHeight(terrain, x);
  const agl = Math.max(0, y - groundY);

  // Boundary layer attenuation near ground (wind slower right on runway surface)
  const boundaryFactor = 0.45 + 0.55 * smoothstep(0, 55, agl);

  // Smooth altitude wind shear layer
  const shearDelta = (y - terrain.windShearAltitude) / 75;
  const shearProfile = Math.tanh(shearDelta) * terrain.windShearStrength * smoothstep(10, 60, agl);

  // Temporally continuous turbulence waves (calm near ground, stronger aloft & near ridges)
  const turbScale = terrain.turbulenceIntensity * smoothstep(6, 45, agl);
  const ph = terrain.gustPhases;

  const gustX =
    (Math.sin(time * 0.53 + x * 0.0017 + ph[0]) * 0.52 +
      Math.sin(time * 1.19 + x * 0.0041 + y * 0.006 + ph[1]) * 0.31 +
      Math.cos(time * 2.13 + x * 0.0079 + ph[2]) * 0.17) *
    (6.2 * turbScale);

  const gustY =
    (Math.sin(time * 0.67 + x * 0.0023 + ph[3]) * 0.5 +
      Math.cos(time * 1.47 + x * 0.0053 + y * 0.005 + ph[4]) * 0.32 +
      Math.sin(time * 2.57 + x * 0.0091 + ph[5]) * 0.18) *
    (3.4 * turbScale);

  // Subtle orographic ridge lift/sink near sloped terrain
  const sample = sampleTerrain(terrain, x);
  const ridgeFactor = Math.exp(-agl / 140) * smoothstep(8, 30, agl);
  const orographicY = clamp(sample.slope * Math.abs(terrain.baseWindX) * 0.32 * ridgeFactor, -2.2, 2.2);

  const wx = terrain.baseWindX * boundaryFactor + shearProfile + gustX;
  const wy = terrain.baseWindY * boundaryFactor + orographicY + gustY;

  const turbulenceLevel = clamp(
    (Math.abs(gustX) / 6.5 + Math.abs(gustY) / 3.5) * 0.55,
    0,
    1
  );

  return { wx, wy, turbulenceLevel };
}
