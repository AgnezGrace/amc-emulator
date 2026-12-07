import {
  INFINITY_DAY_DURATION_SEC,
  clamp,
  createSeededRng,
} from './config';
import type {
  FlightWorld,
  InfinityAirport,
  InfinityAtmosphereSample,
  InfinityBiome,
  InfinityClockState,
  InfinityState,
  InfinityTerrainChunk,
  InfinityTimePhase,
  RarePhenomenonState,
  SurfaceType,
  WeatherConditionType,
  WeatherRegion,
} from './types';

export const INFINITY_CHUNK_LEN_M = 2000;
export const INFINITY_CHUNK_STEP_M = 20;
export const INFINITY_KEEP_BEHIND_CHUNKS = 8;
export const INFINITY_KEEP_AHEAD_CHUNKS = 11;
export const INFINITY_ORIGIN_THRESHOLD_M = 12000;
export const INFINITY_ORIGIN_SHIFT_M = 10000;

const AIRPORT_PREFIXES = ['LN', 'KA', 'EN', 'RJ', 'NZ', 'PA', 'CY', 'BG'];
const AIRPORT_NAMES_BY_BIOME: Readonly<Record<InfinityBiome, readonly string[]>> = {
  ocean: ['CORAL ATOLL', 'PACIFIC REEF', 'AZURE SHOAL'],
  coastline: ['NORTHSHORE INTL', 'HARBOR BAY', 'CLIFFSIDE PORT'],
  grasslands: ['MEADOW FIELD', 'GREENVALE', 'PRAIRIE CROSS'],
  forest: ['PINECREST', 'TIMBERLINE', 'CEDAR RIDGE'],
  mountains: ['ALPINE PASS', 'SUMMIT FIELD', 'GRANITE VALLEY'],
  valley: ['RIVERBEND', 'CLEARWATER', 'GLEN HAVEN'],
  snow: ['ARCTIC SOUND', 'FROSTBAY', 'GLACIER POINT'],
  desert: ['RED MESA', 'DUNESIDE', 'OASIS STRIP'],
  island: ['SOLITUDE ISLE', 'ARCHIPELAGO', 'LIGHTHOUSE KEY'],
  settlement: ['OUTPOST CREEK', 'HIGHLAND TOWN', 'MILLBROOK'],
  city: ['METRO HARBOR', 'SKYLINE INTL', 'CENTRAL HUB'],
  airport: ['LUNARICA INTL', 'MIDWAY FIELD', 'HORIZON PORT'],
};

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function hashInt(n: number, seed: number): number {
  let x = (Math.imul(n | 0, 374761393) ^ Math.imul(seed | 0, 668265263)) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

function valueNoise1D(x: number, seed: number): number {
  const i0 = Math.floor(x);
  const f = x - i0;
  const u = f * f * (3 - 2 * f);
  const a = hashInt(i0, seed);
  const b = hashInt(i0 + 1, seed);
  return a + (b - a) * u;
}

function fbm1D(x: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o += 1) {
    sum += valueNoise1D(x * freq, seed + o * 1013) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return norm > 0 ? sum / norm : 0.5;
}

/**
 * Computes continuous atmospheric clock state.
 * 1 complete day = 1200s (20 real minutes) -> 1 hour = 50s.
 */
export function computeInfinityClock(dayTimeSec: number, dayCount = 0): InfinityClockState {
  const wrapped =
    ((dayTimeSec % INFINITY_DAY_DURATION_SEC) + INFINITY_DAY_DURATION_SEC) %
    INFINITY_DAY_DURATION_SEC;
  const hourOfDay = (wrapped / INFINITY_DAY_DURATION_SEC) * 24;

  // Solar elevation: 0 at 06:00 sunrise & 18:00 sunset, +1 at 12:00 noon, -1 at 00:00 midnight
  const sunAngle = ((hourOfDay - 6) / 24) * Math.PI * 2;
  const sunElevation = Math.sin(sunAngle);

  // Lunar elevation: roughly opposite the sun with slight orbital drift per day
  const moonAngle = ((hourOfDay - 18.25 - (dayCount % 29) * 0.18) / 24) * Math.PI * 2;
  const moonElevation = Math.sin(moonAngle);

  const daylight = smoothstep(-0.08, 0.22, sunElevation);
  const darkness = smoothstep(0.05, -0.26, sunElevation);
  const twilight = clamp(1 - Math.abs(sunElevation + 0.02) / 0.24, 0, 1);

  let phase: InfinityTimePhase;
  if (hourOfDay >= 4.75 && hourOfDay < 5.75) {
    phase = 'dawn';
  } else if (hourOfDay >= 5.75 && hourOfDay < 7.0) {
    phase = 'sunrise';
  } else if (hourOfDay >= 7.0 && hourOfDay < 10.5) {
    phase = 'morning';
  } else if (hourOfDay >= 10.5 && hourOfDay < 14.5) {
    phase = 'midday';
  } else if (hourOfDay >= 14.5 && hourOfDay < 17.0) {
    phase = 'afternoon';
  } else if (hourOfDay >= 17.0 && hourOfDay < 18.0) {
    phase = 'golden-hour';
  } else if (hourOfDay >= 18.0 && hourOfDay < 18.95) {
    phase = 'sunset';
  } else if (hourOfDay >= 18.95 && hourOfDay < 20.0) {
    phase = 'twilight';
  } else {
    phase = 'night';
  }

  return {
    dayTimeSec: wrapped,
    hourOfDay,
    dayCount,
    phase,
    sunElevation,
    moonElevation,
    daylight,
    twilight,
    darkness,
  };
}

export function stepInfinityClock(clock: InfinityClockState, dt: number): void {
  if (dt <= 0) return;
  let nextSec = clock.dayTimeSec + dt;
  let nextDays = clock.dayCount;
  while (nextSec >= INFINITY_DAY_DURATION_SEC) {
    nextSec -= INFINITY_DAY_DURATION_SEC;
    nextDays += 1;
  }
  const updated = computeInfinityClock(nextSec, nextDays);
  clock.dayTimeSec = updated.dayTimeSec;
  clock.hourOfDay = updated.hourOfDay;
  clock.dayCount = updated.dayCount;
  clock.phase = updated.phase;
  clock.sunElevation = updated.sunElevation;
  clock.moonElevation = updated.moonElevation;
  clock.daylight = updated.daylight;
  clock.twilight = updated.twilight;
  clock.darkness = updated.darkness;
}

/**
 * Macro geography field: continuous continent, moisture, latitude, and urban signals.
 * Guarantees smooth, geographically coherent biome transitions with zero seams.
 */
export function sampleMacroGeography(
  globalX: number,
  seed: number
): {
  continent: number; // -1..+1 (< -0.18 ocean)
  moisture: number;  // -1..+1
  latitude: number;  // -1..+1 (> 0.42 arctic/snow, < -0.42 antarctic/snow)
  urban: number;     // 0..1
  biome: InfinityBiome;
} {
  // Keep initial departure basin coastal-grasslands so takeoff is welcoming
  const depBlend = smoothstep(1400, 5200, Math.abs(globalX));
  const rawContinent = fbm1D(globalX / 15500 + 3.1, seed ^ 0x1a2b3c, 3) * 2 - 1;
  const continent = 0.22 * (1 - depBlend) + rawContinent * depBlend;

  const moisture = fbm1D(globalX / 19000 + 7.4, seed ^ 0x4d5e6f, 3) * 2 - 1;
  const latitude = Math.sin(globalX / 24000 + hashInt(17, seed) * Math.PI * 2) * 0.82 +
    (fbm1D(globalX / 30000, seed ^ 0x718293, 2) - 0.5) * 0.35;
  const urban = fbm1D(globalX / 5800 + 1.9, seed ^ 0x91a2b3, 2);

  // Island peaks inside ocean regions
  const islandBump = fbm1D(globalX / 2800 + 11.3, seed ^ 0x334455, 2);

  let biome: InfinityBiome;
  if (continent < -0.22) {
    biome = islandBump > 0.72 ? 'island' : 'ocean';
  } else if (continent < -0.04) {
    biome = 'coastline';
  } else if (Math.abs(latitude) > 0.44) {
    biome = continent > 0.36 ? 'mountains' : 'snow';
  } else if (continent > 0.42) {
    const valleyDip = fbm1D(globalX / 3600 + 5.2, seed ^ 0x667788, 2);
    biome = valleyDip < 0.34 ? 'valley' : 'mountains';
  } else if (moisture < -0.26) {
    biome = 'desert';
  } else if (urban > 0.73 && continent < 0.26) {
    biome = 'city';
  } else if (urban > 0.62 && continent < 0.32) {
    biome = 'settlement';
  } else if (moisture > 0.14) {
    biome = 'forest';
  } else {
    biome = 'grasslands';
  }

  return { continent, moisture, latitude, urban, biome };
}

/**
 * Pure raw elevation function (without airport flattening) — C1-continuous everywhere.
 */
function sampleRawInfinityHeight(globalX: number, seed: number): number {
  const geo = sampleMacroGeography(globalX, seed);

  // Sea level ocean floor with occasional smooth volcanic islands
  const landMask = smoothstep(-0.22, -0.02, geo.continent);
  const islandNoise = fbm1D(globalX / 2800 + 11.3, seed ^ 0x334455, 2);
  const islandHeight = smoothstep(0.66, 0.88, islandNoise) * (1 - landMask) * 58;

  // Base undulating landmass
  const lowHills = fbm1D(globalX / 2400, seed ^ 0x55aa11, 3) * 54;
  const duneWaves = fbm1D(globalX / 1100, seed ^ 0x22cc44, 3) * 32;
  const alpineMask = smoothstep(0.28, 0.58, geo.continent);
  const valleyCarve = smoothstep(0.25, 0.45, fbm1D(globalX / 3600 + 5.2, seed ^ 0x667788, 2));
  const ridgeDetail = Math.abs(fbm1D(globalX / 1650, seed ^ 0x998877, 4) * 2 - 1);
  const mountainHeight = alpineMask * (0.28 + 0.72 * valleyCarve) * (120 + ridgeDetail * 235);

  const desertBlend = smoothstep(-0.18, -0.38, geo.moisture) * landMask * (1 - alpineMask);
  const baseLand = landMask * (12 + lowHills * (1 - desertBlend * 0.45) + duneWaves * desertBlend);

  return Math.max(0, islandHeight + baseLand + mountainHeight);
}

/**
 * Deterministic airport layout check for a given chunk index.
 * Chunk 0 holds the departure airfield (0..1080m at elev 0).
 * Subsequent airports appear every 3..5 chunks (~6..10 km) so ATC always has reachable fields.
 */
function buildAirportForChunk(chunkIndex: number, seed: number): InfinityAirport | null {
  if (chunkIndex === 0) {
    return {
      id: 'apt-0',
      code: 'LNR0',
      name: 'LUNARICA INTL',
      worldStartX: 0,
      worldEndX: 1080,
      elevation: 0,
      runwayLength: 1080,
      biome: 'airport',
      status: 'open',
      closedUntilSimTime: 0,
      occupiedByTrafficId: null,
    };
  }
  if (chunkIndex < 3) return null;

  // Place one procedural airfield per deterministic 4-chunk sector (chunks 3..6, 7..10, ...)
  // guaranteeing an airport every 6..10 km even across oceans (island/coastal strips).
  const sector = Math.floor((chunkIndex - 3) / 4);
  const slotInSector = Math.floor(hashInt(sector + 91, seed ^ 0x51f2) * 3); // 0, 1, or 2
  const chosenChunk = 3 + sector * 4 + slotInSector;
  if (chunkIndex !== chosenChunk) return null;

  const h1 = hashInt(chunkIndex * 31 + 7, seed ^ 0x7a3d);
  const h2 = hashInt(chunkIndex * 47 + 13, seed ^ 0x2c9b);
  const h3 = hashInt(chunkIndex * 59 + 19, seed ^ 0x8e41);

  const runwayLength = Math.round(940 + h1 * 280); // 940..1220m
  const worldStartX = chunkIndex * INFINITY_CHUNK_LEN_M + Math.round(360 + h2 * 240);
  const worldEndX = worldStartX + runwayLength;

  const midX = (worldStartX + worldEndX) * 0.5;
  const geo = sampleMacroGeography(midX, seed);
  const rawElev = sampleRawInfinityHeight(midX, seed);
  // Keep procedural runway elevations realistic and approachable (0..95m)
  const elevation =
    geo.biome === 'ocean' || geo.biome === 'island' || geo.biome === 'coastline'
      ? Math.round(clamp(rawElev * 0.25, 0, 18))
      : Math.round(clamp(rawElev * 0.38, 0, 92));

  const prefix = AIRPORT_PREFIXES[Math.floor(h3 * AIRPORT_PREFIXES.length) % AIRPORT_PREFIXES.length];
  const suffixNum = ((Math.abs(chunkIndex) * 7 + Math.floor(h1 * 89)) % 90) + 10;
  const code = `${prefix}${suffixNum}`;
  const names = AIRPORT_NAMES_BY_BIOME[geo.biome] ?? AIRPORT_NAMES_BY_BIOME.airport;
  const name = names[Math.floor(h2 * names.length) % names.length];

  return {
    id: `apt-${chunkIndex}`,
    code,
    name,
    worldStartX,
    worldEndX,
    elevation,
    runwayLength,
    biome: geo.biome,
    status: 'open',
    closedUntilSimTime: 0,
    occupiedByTrafficId: null,
  };
}

/**
 * Evaluates true world elevation including smooth C1-blended airport aprons and approach corridors
 * across neighboring chunks so there are ZERO terrain seams at chunk boundaries.
 */
function evaluateInfinityElevationWithAirports(
  globalX: number,
  seed: number,
  nearbyAirports: readonly InfinityAirport[]
): { height: number; biome: InfinityBiome } {
  const geo = sampleMacroGeography(globalX, seed);
  let height = sampleRawInfinityHeight(globalX, seed);
  let biome = geo.biome;

  for (let i = 0; i < nearbyAirports.length; i += 1) {
    const apt = nearbyAirports[i];
    const apronStart = apt.worldStartX - 50;
    const apronEnd = apt.worldEndX + 50;
    const blendLead = 620;
    const blendTrail = 560;

    if (globalX >= apronStart && globalX <= apronEnd) {
      return { height: apt.elevation, biome: 'airport' };
    }

    if (globalX > apronStart - blendLead && globalX < apronStart) {
      // Smooth approach grading + guaranteed 3-degree glideslope terrain clearance
      const u = smoothstep(apronStart - blendLead, apronStart, globalX);
      const blended = height * (1 - u) + apt.elevation * u;
      const distToThresh = Math.max(0, apt.worldStartX - globalX);
      const approachCap = apt.elevation + Math.max(0, distToThresh - 180) * 0.042;
      height = Math.min(blended, approachCap);
    } else if (globalX > apronEnd && globalX < apronEnd + blendTrail) {
      const u = smoothstep(apronEnd, apronEnd + blendTrail, globalX);
      const blended = apt.elevation * (1 - u) + height * u;
      const distPastEnd = globalX - apt.worldEndX;
      const climbCap = apt.elevation + Math.max(0, distPastEnd - 80) * 0.11;
      height = Math.min(blended, climbCap);
    } else if (globalX > apt.worldStartX - 1800 && globalX <= apronStart - blendLead) {
      // Extended glideslope obstacle clearance corridor (prevents cliffs directly before runway)
      const distToThresh = apt.worldStartX - globalX;
      const approachCap = apt.elevation + Math.max(0, distToThresh - 320) * 0.048;
      height = Math.min(height, approachCap);
    }
  }

  return { height: Math.max(0, height), biome };
}

function generateInfinityChunk(
  chunkIndex: number,
  seed: number,
  airportsMap: Map<string, InfinityAirport>
): InfinityTerrainChunk {
  const worldStartX = chunkIndex * INFINITY_CHUNK_LEN_M;
  const worldEndX = worldStartX + INFINITY_CHUNK_LEN_M;

  // Gather airports in [chunkIndex - 1 .. chunkIndex + 1] so cross-boundary grading is exact
  const nearbyAirports: InfinityAirport[] = [];
  for (let c = chunkIndex - 1; c <= chunkIndex + 1; c += 1) {
    const key = `apt-${c}`;
    let apt = airportsMap.get(key) ?? null;
    if (!apt) {
      apt = buildAirportForChunk(c, seed);
      if (apt) airportsMap.set(apt.id, apt);
    }
    if (apt) nearbyAirports.push(apt);
  }

  const sampleCount = Math.floor(INFINITY_CHUNK_LEN_M / INFINITY_CHUNK_STEP_M) + 1;
  const heights = new Float32Array(sampleCount);
  const biomes: InfinityBiome[] = new Array(sampleCount);
  const biomeCounts = new Map<InfinityBiome, number>();

  for (let i = 0; i < sampleCount; i += 1) {
    const gx = worldStartX + i * INFINITY_CHUNK_STEP_M;
    const sampled = evaluateInfinityElevationWithAirports(gx, seed, nearbyAirports);
    heights[i] = sampled.height;
    biomes[i] = sampled.biome;
    if (sampled.biome !== 'airport') {
      biomeCounts.set(sampled.biome, (biomeCounts.get(sampled.biome) ?? 0) + 1);
    }
  }

  let primaryBiome: InfinityBiome = 'grasslands';
  let bestCount = -1;
  for (const [b, cnt] of biomeCounts.entries()) {
    if (cnt > bestCount) {
      bestCount = cnt;
      primaryBiome = b;
    }
  }

  const ownAirport = airportsMap.get(`apt-${chunkIndex}`) ?? null;

  return {
    chunkIndex,
    worldStartX,
    worldEndX,
    sampleStep: INFINITY_CHUNK_STEP_M,
    heights,
    biomes,
    primaryBiome,
    airport: ownAirport,
  };
}

export function ensureInfinityChunks(inf: InfinityState, aircraftLocalX: number): void {
  const globalX = inf.originOffsetX + aircraftLocalX;
  const centerChunk = Math.floor(globalX / INFINITY_CHUNK_LEN_M);
  const minChunk = centerChunk - INFINITY_KEEP_BEHIND_CHUNKS;
  const maxChunk = centerChunk + INFINITY_KEEP_AHEAD_CHUNKS;

  for (let c = minChunk; c <= maxChunk; c += 1) {
    if (!inf.chunks.has(c)) {
      inf.chunks.set(c, generateInfinityChunk(c, inf.seed, inf.airports));
    }
  }

  // Unload distant chunks to guarantee strictly bounded O(1) memory across multi-hour runs
  for (const idx of inf.chunks.keys()) {
    if (idx < minChunk - 1 || idx > maxChunk + 1) {
      inf.chunks.delete(idx);
    }
  }

  // Evict distant airports except the currently assigned ATC arrival airport
  const assignedId = inf.atc.assignedAirport?.id ?? null;
  for (const [id, apt] of inf.airports.entries()) {
    if (id === assignedId) continue;
    if (Math.abs(apt.worldStartX - globalX) > 26000) {
      inf.airports.delete(id);
    }
  }
}

export function sampleInfinityHeightGlobal(inf: InfinityState, globalX: number): number {
  const chunkIndex = Math.floor(globalX / INFINITY_CHUNK_LEN_M);
  let chunk = inf.chunks.get(chunkIndex);
  if (!chunk) {
    chunk = generateInfinityChunk(chunkIndex, inf.seed, inf.airports);
    // Only cache if reasonably near active corridor so distant probes never leak memory
    if (inf.chunks.size < 40) {
      inf.chunks.set(chunkIndex, chunk);
    }
  }
  const relX = globalX - chunk.worldStartX;
  const scaled = clamp(relX / chunk.sampleStep, 0, chunk.heights.length - 1);
  const i0 = Math.floor(scaled);
  const i1 = Math.min(chunk.heights.length - 1, i0 + 1);
  const frac = scaled - i0;
  return chunk.heights[i0] + (chunk.heights[i1] - chunk.heights[i0]) * frac;
}

export function sampleInfinityHeightLocal(inf: InfinityState, localX: number): number {
  return sampleInfinityHeightGlobal(inf, inf.originOffsetX + localX);
}

export function sampleInfinityBiomeLocal(inf: InfinityState, localX: number): InfinityBiome {
  const globalX = inf.originOffsetX + localX;
  const chunkIndex = Math.floor(globalX / INFINITY_CHUNK_LEN_M);
  const chunk = inf.chunks.get(chunkIndex);
  if (chunk) {
    const idx = clamp(
      Math.round((globalX - chunk.worldStartX) / chunk.sampleStep),
      0,
      chunk.biomes.length - 1
    );
    return chunk.biomes[idx];
  }
  return sampleMacroGeography(globalX, inf.seed).biome;
}

export function sampleInfinitySurfaceLocal(inf: InfinityState, localX: number): SurfaceType {
  const globalX = inf.originOffsetX + localX;
  const assigned = inf.atc.assignedAirport;
  if (assigned && globalX >= assigned.worldStartX && globalX <= assigned.worldEndX) {
    return 'arrival-runway';
  }
  const chunkIndex = Math.floor(globalX / INFINITY_CHUNK_LEN_M);
  const chunk = inf.chunks.get(chunkIndex);
  const apt = chunk?.airport ?? inf.airports.get(`apt-${chunkIndex}`) ?? null;
  if (apt && globalX >= apt.worldStartX && globalX <= apt.worldEndX) {
    return apt.id === 'apt-0' ? 'departure-runway' : 'arrival-runway';
  }
  return 'terrain';
}

export function getVisibleInfinityAirports(
  inf: InfinityState,
  minLocalX: number,
  maxLocalX: number
): InfinityAirport[] {
  const minGlobal = inf.originOffsetX + minLocalX;
  const maxGlobal = inf.originOffsetX + maxLocalX;
  const result: InfinityAirport[] = [];
  for (const apt of inf.airports.values()) {
    if (apt.worldEndX >= minGlobal - 400 && apt.worldStartX <= maxGlobal + 400) {
      result.push(apt);
    }
  }
  return result;
}

/**
 * Floating-origin shift: keeps local physics & camera coordinates bounded near zero
 * across hours of continuous flight while preserving global coordinate continuity.
 */
export function shiftInfinityOriginIfNeeded(world: FlightWorld): boolean {
  const inf = world.infinity;
  if (!inf) return false;
  if (world.aircraft.x < INFINITY_ORIGIN_THRESHOLD_M) return false;

  const shift = INFINITY_ORIGIN_SHIFT_M;
  inf.originOffsetX += shift;
  world.aircraft.x -= shift;
  world.camera.x -= shift;
  world.terrain.departureStart -= shift;
  world.terrain.departureEnd -= shift;
  world.terrain.arrivalStart -= shift;
  world.terrain.arrivalEnd -= shift;

  for (let i = 0; i < world.aircraft.contacts.length; i += 1) {
    world.aircraft.contacts[i].worldX -= shift;
  }
  for (let i = 0; i < inf.traffic.length; i += 1) {
    inf.traffic[i].x -= shift;
  }
  return true;
}

/**
 * Weather region spawning & natural spatial/temporal evolution.
 * Preserves long peaceful periods (~65% calm/clear) with organic moving fronts & storms.
 */
function createWeatherRegion(
  id: number,
  worldCenterX: number,
  biome: InfinityBiome,
  rng: () => number
): WeatherRegion {
  const roll = rng();
  let type: WeatherConditionType;
  if (biome === 'mountains' && roll < 0.28) {
    type = 'mountain-wave';
  } else if (biome === 'snow' && roll < 0.34) {
    type = 'snow';
  } else if (roll < 0.24) {
    type = 'light-clouds';
  } else if (roll < 0.38) {
    type = 'heavy-clouds';
  } else if (roll < 0.48) {
    type = 'rain';
  } else if (roll < 0.56) {
    type = 'fog';
  } else if (roll < 0.65) {
    type = 'headwind';
  } else if (roll < 0.74) {
    type = 'tailwind';
  } else if (roll < 0.81) {
    type = 'turbulence';
  } else if (roll < 0.86) {
    type = 'updraft';
  } else if (roll < 0.90) {
    type = 'downdraft';
  } else if (roll < 0.94) {
    type = 'wind-shear';
  } else if (roll < 0.985) {
    type = 'thunderstorm';
  } else {
    type = 'severe-convective';
  }

  const base: WeatherRegion = {
    id,
    type,
    worldCenterX,
    radiusM: 2200 + rng() * 3400,
    baseAltM: 0,
    topAltM: 900,
    driftMps: (rng() - 0.5) * 8,
    intensity: 0.45 + rng() * 0.45,
    ageSec: 0,
    durationSec: 180 + rng() * 240,
    windX: 0,
    windY: 0,
    turbulence: 0.08,
    shear: 0.8,
    pressureDeltaHpa: 0,
    visibilityM: 18000,
    precipRate: 0,
    cloudCover: 0.25,
  };

  switch (type) {
    case 'light-clouds':
      base.cloudCover = 0.34 + rng() * 0.18;
      base.turbulence = 0.06;
      base.pressureDeltaHpa = 4;
      break;
    case 'heavy-clouds':
      base.cloudCover = 0.72 + rng() * 0.22;
      base.turbulence = 0.16;
      base.visibilityM = 9000;
      base.pressureDeltaHpa = -4;
      break;
    case 'fog':
      base.topAltM = 210;
      base.cloudCover = 0.55;
      base.visibilityM = 900 + rng() * 900;
      base.turbulence = 0.05;
      base.pressureDeltaHpa = 2;
      break;
    case 'rain':
      base.cloudCover = 0.78;
      base.precipRate = 0.45 + rng() * 0.45;
      base.visibilityM = 3800 + rng() * 2500;
      base.turbulence = 0.22;
      base.windX = -2.5 - rng() * 3.5;
      base.pressureDeltaHpa = -9;
      break;
    case 'snow':
      base.cloudCover = 0.74;
      base.precipRate = 0.4 + rng() * 0.45;
      base.visibilityM = 2400 + rng() * 2000;
      base.turbulence = 0.18;
      base.windX = -3.0 - rng() * 4.0;
      base.pressureDeltaHpa = -6;
      break;
    case 'turbulence':
      base.baseAltM = 80;
      base.topAltM = 700;
      base.turbulence = 0.48 + rng() * 0.30;
      base.shear = 2.8;
      base.cloudCover = 0.32;
      break;
    case 'headwind':
      base.windX = -(7.0 + rng() * 7.5);
      base.turbulence = 0.22;
      base.pressureDeltaHpa = -5;
      base.cloudCover = 0.28;
      break;
    case 'tailwind':
      base.windX = 7.0 + rng() * 7.5;
      base.turbulence = 0.18;
      base.pressureDeltaHpa = 6;
      base.cloudCover = 0.22;
      break;
    case 'updraft':
      base.baseAltM = 60;
      base.topAltM = 650;
      base.windY = 1.6 + rng() * 1.8;
      base.turbulence = 0.28;
      base.cloudCover = 0.42;
      break;
    case 'downdraft':
      base.baseAltM = 60;
      base.topAltM = 620;
      base.windY = -(1.5 + rng() * 1.7);
      base.turbulence = 0.30;
      base.cloudCover = 0.45;
      break;
    case 'mountain-wave':
      base.baseAltM = 90;
      base.topAltM = 780;
      base.windX = -(5.0 + rng() * 5.0);
      base.windY = (rng() > 0.5 ? 1 : -1) * (1.8 + rng() * 1.6);
      base.turbulence = 0.46 + rng() * 0.28;
      base.shear = 3.8;
      base.cloudCover = 0.46;
      break;
    case 'wind-shear':
      base.baseAltM = 70;
      base.topAltM = 580;
      base.shear = 5.2 + rng() * 3.8;
      base.turbulence = 0.42;
      base.windX = (rng() - 0.5) * 10;
      base.pressureDeltaHpa = -10;
      base.cloudCover = 0.52;
      break;
    case 'thunderstorm':
      base.radiusM = 2100 + rng() * 1600;
      base.topAltM = 760;
      base.cloudCover = 0.94;
      base.precipRate = 0.82;
      base.visibilityM = 1600;
      base.windX = -6.5 - rng() * 4.5;
      base.windY = (rng() > 0.5 ? 1 : -1) * 2.2;
      base.turbulence = 0.68;
      base.shear = 5.4;
      base.pressureDeltaHpa = -18;
      break;
    case 'severe-convective':
      base.radiusM = 1900 + rng() * 1400;
      base.topAltM = 840;
      base.cloudCover = 0.98;
      base.precipRate = 0.95;
      base.visibilityM = 950;
      base.windX = -8.5 - rng() * 5.0;
      base.windY = -2.8;
      base.turbulence = 0.84;
      base.shear = 7.2;
      base.pressureDeltaHpa = -24;
      break;
    default:
      break;
  }

  return base;
}

/**
 * Samples physically meaningful atmospheric variables at (localX, altitudeY, simTime).
 * Feeds directly into stepAircraftPhysics (airflow, density, turbulence) without cheating!
 */
export function sampleInfinityAtmosphere(
  inf: InfinityState,
  localX: number,
  y: number,
  simTime: number
): InfinityAtmosphereSample {
  const globalX = inf.originOffsetX + localX;
  const groundY = sampleInfinityHeightGlobal(inf, globalX);
  const agl = Math.max(0, y - groundY);
  const biome = sampleInfinityBiomeLocal(inf, localX);

  const boundaryFactor = 0.45 + 0.55 * smoothstep(0, 55, agl);

  // Macro synoptic wind & pressure wave (gentle & continuous)
  const macroWindX =
    (fbm1D(globalX / 26000 + simTime * 0.0004, inf.seed ^ 0xaa31, 2) - 0.52) * 8.5;
  const macroPressureDelta =
    (fbm1D(globalX / 32000 + 2.3, inf.seed ^ 0xbb42, 2) - 0.5) * 14;

  let wx = macroWindX * boundaryFactor;
  let wy = 0;
  let turbEnergy = 0.06;
  let pressureDelta = macroPressureDelta;
  let visibilityM = 20000;
  let precipIntensity = 0;
  let precipType: 'none' | 'rain' | 'snow' = 'none';
  let cloudCover = 0.16 + fbm1D(globalX / 14000 + simTime * 0.0005, inf.seed ^ 0xcc53, 2) * 0.22;
  let stormIntensity = 0;
  let dominantCondition: WeatherConditionType = 'clear';
  let dominantWeight = 0.14;

  for (let i = 0; i < inf.weatherRegions.length; i += 1) {
    const reg = inf.weatherRegions[i];
    const dist = Math.abs(globalX - reg.worldCenterX);
    if (dist >= reg.radiusM) continue;

    // Smooth horizontal spatial bell + vertical envelope + temporal lifecycle envelope
    const horizEnv = 1 - smoothstep(reg.radiusM * 0.22, reg.radiusM, dist);
    const vertEnv =
      smoothstep(reg.baseAltM - 45, reg.baseAltM + 45, y) *
      (1 - smoothstep(reg.topAltM - 70, reg.topAltM + 60, y));
    const lifeNorm = clamp(reg.ageSec / Math.max(1, reg.durationSec), 0, 1);
    const lifeEnv = smoothstep(0, 0.14, lifeNorm) * (1 - smoothstep(0.84, 1, lifeNorm));

    const w = horizEnv * vertEnv * lifeEnv * reg.intensity;
    if (w <= 0.005) continue;

    const midAlt = (reg.baseAltM + reg.topAltM) * 0.5;
    const shearTerm =
      reg.shear * Math.tanh((y - midAlt) / 70) * smoothstep(10, 55, agl);

    wx += (reg.windX * boundaryFactor + shearTerm) * w;
    wy += reg.windY * smoothstep(12, 65, agl) * w;
    turbEnergy = Math.max(turbEnergy, reg.turbulence * w);
    pressureDelta += reg.pressureDeltaHpa * w;
    cloudCover = Math.max(cloudCover, reg.cloudCover * horizEnv * lifeEnv);
    visibilityM = Math.min(visibilityM, 20000 * (1 - w) + reg.visibilityM * w);

    if (reg.precipRate > 0) {
      const pVal = reg.precipRate * w;
      if (pVal > precipIntensity) {
        precipIntensity = pVal;
        precipType = reg.type === 'snow' || biome === 'snow' || y > 580 ? 'snow' : 'rain';
      }
    }

    if (reg.type === 'thunderstorm' || reg.type === 'severe-convective') {
      stormIntensity = Math.max(
        stormIntensity,
        w * (reg.type === 'severe-convective' ? 1.0 : 0.82)
      );
    }

    if (w > dominantWeight) {
      dominantWeight = w;
      dominantCondition = reg.type;
    }
  }

  // Orographic ridge lift / mountain wave turbulence over sloped mountain terrain
  const hLeft = sampleInfinityHeightGlobal(inf, globalX - 8);
  const hRight = sampleInfinityHeightGlobal(inf, globalX + 8);
  const slope = (hRight - hLeft) / 16;
  const ridgeFactor = Math.exp(-agl / 150) * smoothstep(8, 35, agl);
  const orographicY = clamp(slope * Math.abs(wx) * 0.28 * ridgeFactor, -2.4, 2.4);
  if (biome === 'mountains' && agl < 260) {
    turbEnergy = Math.max(turbEnergy, 0.22 * ridgeFactor);
  }

  // Continuous multi-frequency atmospheric turbulence gusts (never abrupt jumps)
  const turbScale = turbEnergy * smoothstep(6, 42, agl);
  const gustX =
    (Math.sin(simTime * 0.57 + globalX * 0.0017) * 0.52 +
      Math.sin(simTime * 1.27 + globalX * 0.0041 + y * 0.006) * 0.31 +
      Math.cos(simTime * 2.21 + globalX * 0.0079) * 0.17) *
    (6.4 * turbScale);

  const gustY =
    (Math.sin(simTime * 0.71 + globalX * 0.0023) * 0.50 +
      Math.cos(simTime * 1.53 + globalX * 0.0053 + y * 0.005) * 0.32 +
      Math.sin(simTime * 2.63 + globalX * 0.0091) * 0.18) *
    (3.5 * turbScale);

  wx += gustX;
  wy += orographicY + gustY;

  const pressureHpa = clamp(1013.25 + pressureDelta, 978, 1036);
  // Real barometric density effect (ISA pressure ratio)
  const airDensityMultiplier = clamp(pressureHpa / 1013.25, 0.94, 1.04);

  const turbulenceLevel = clamp(
    Math.max(turbEnergy * 0.7, (Math.abs(gustX) / 6.5 + Math.abs(gustY) / 3.5) * 0.55),
    0,
    1
  );

  return {
    wx,
    wy,
    turbulenceLevel,
    airDensityMultiplier,
    pressureHpa,
    visibilityM: clamp(visibilityM, 380, 20000),
    precipType,
    precipIntensity: clamp(precipIntensity, 0, 1),
    cloudCover: clamp(cloudCover, 0, 1),
    stormIntensity: clamp(stormIntensity, 0, 1),
    lightningFlash: inf.phenomena.distantLightningFlash,
    dominantCondition,
    biome,
  };
}

function recordUniqueStat(list: string[], label: string, maxLen = 24): void {
  if (!list.includes(label) && list.length < maxLen) {
    list.push(label);
  }
}

/**
 * Advances weather regions, environmental interactions (airport weather closures, severe-storm
 * engine icing stress), and rare contextual atmospheric phenomena.
 */
export function stepInfinityEnvironment(world: FlightWorld, dt: number): void {
  const inf = world.infinity;
  if (!inf) return;

  const ac = world.aircraft;
  const globalX = inf.originOffsetX + ac.x;

  // 1. Advance 20-minute day/night clock (pauses automatically when stepFlightFixed isn't called)
  stepInfinityClock(inf.clock, dt);

  // 2. Ensure procedural terrain chunks around aircraft & evict distant chunks
  ensureInfinityChunks(inf, ac.x);

  // 3. Evolve existing weather regions and prune expired/distant ones
  for (let i = inf.weatherRegions.length - 1; i >= 0; i -= 1) {
    const reg = inf.weatherRegions[i];
    reg.ageSec += dt;
    reg.worldCenterX += reg.driftMps * dt;
    const dist = Math.abs(reg.worldCenterX - globalX);
    if (reg.ageSec >= reg.durationSec || dist > 26000) {
      inf.weatherRegions.splice(i, 1);
    }
  }

  // Spawn new weather regions smoothly ahead (preserving calm stretches between systems)
  inf.nextWeatherEvalTimer -= dt;
  if (inf.nextWeatherEvalTimer <= 0) {
    inf.nextWeatherEvalTimer = 14;
    if (inf.weatherRegions.length < 3) {
      const rng = createSeededRng(
        (inf.seed ^ Math.floor(world.simTime * 17) ^ (inf.nextEntityId * 997)) >>> 0
      );
      // 62% chance to spawn a system far ahead when sparse, keeping calm stretches common
      if (rng() < 0.62) {
        const spawnGlobalX = globalX + 5800 + rng() * 9500;
        const tooClose = inf.weatherRegions.some(
          (r) => Math.abs(r.worldCenterX - spawnGlobalX) < 4200
        );
        if (!tooClose) {
          const spawnBiome = sampleMacroGeography(spawnGlobalX, inf.seed).biome;
          const reg = createWeatherRegion(inf.nextEntityId++, spawnGlobalX, spawnBiome, rng);
          inf.weatherRegions.push(reg);
        }
      }
    }
  }

  // 4. Sample live atmosphere at aircraft position
  inf.atmosphere = sampleInfinityAtmosphere(inf, ac.x, ac.y, world.simTime);

  // Track notable encountered atmospheric events in temporary sandbox stats
  if (inf.atmosphere.dominantCondition !== 'clear' && inf.atmosphere.dominantCondition !== 'light-clouds') {
    recordUniqueStat(inf.stats.encounteredEvents, inf.atmosphere.dominantCondition.toUpperCase());
  }

  // 5. Systemic interaction: severe thunderstorms near an airport can temporarily close its runway
  for (const apt of inf.airports.values()) {
    if (apt.status === 'closed' && world.simTime >= apt.closedUntilSimTime) {
      apt.status = 'open';
    }
    const aptCenter = (apt.worldStartX + apt.worldEndX) * 0.5;
    let stormAtApt = 0;
    for (let i = 0; i < inf.weatherRegions.length; i += 1) {
      const r = inf.weatherRegions[i];
      if (r.type !== 'thunderstorm' && r.type !== 'severe-convective') continue;
      const d = Math.abs(aptCenter - r.worldCenterX);
      if (d < r.radiusM * 0.75) {
        stormAtApt = Math.max(stormAtApt, r.intensity);
      }
    }
    if (stormAtApt > 0.68 && apt.id !== 'apt-0') {
      apt.status = 'closed';
      apt.closedUntilSimTime = Math.max(apt.closedUntilSimTime, world.simTime + 45);
    }
  }

  // 6. Physically grounded engine thermal/ingestion stress only if pushing high throttle low inside a severe storm core
  if (
    !ac.onGround &&
    !ac.crashed &&
    inf.atmosphere.stormIntensity > 0.78 &&
    ac.altitude < 430 &&
    ac.throttle > 0.88 &&
    ac.engineRunning
  ) {
    ac.engineCondition = Math.max(0.35, ac.engineCondition - 0.004 * inf.atmosphere.stormIntensity * dt);
  }

  // 7. Contextual Rare Atmospheric Phenomena
  stepInfinityPhenomena(inf, world, dt);

  // 8. Temporary sandbox session statistics (never touches saveData!)
  if (world.phase !== 'ground-prep' && world.phase !== 'complete') {
    inf.stats.flightDurationSec += dt;
    if (!ac.onGround) {
      inf.stats.distanceMeters += Math.max(0, ac.vx) * dt;
    }
    inf.stats.peakAltitudeM = Math.max(inf.stats.peakAltitudeM, ac.altitude);
    inf.stats.maxSpeedKt = Math.max(inf.stats.maxSpeedKt, ac.airspeed * 1.94384449);
    inf.stats.comfortSum += world.passengerSummary.averageComfort * dt;
    inf.stats.comfortSamples += dt;

    for (const apt of inf.airports.values()) {
      if (
        apt.id !== 'apt-0' &&
        globalX > apt.worldEndX &&
        !inf.stats.passedAirportIds.includes(apt.id)
      ) {
        inf.stats.passedAirportIds.push(apt.id);
        inf.stats.airportsPassed += 1;
        if (inf.stats.passedAirportIds.length > 64) {
          inf.stats.passedAirportIds.shift();
        }
      }
    }
  }
}

function stepInfinityPhenomena(inf: InfinityState, world: FlightWorld, dt: number): void {
  const ph = inf.phenomena;
  const clk = inf.clock;
  const atm = inf.atmosphere;
  const globalX = inf.originOffsetX + world.aircraft.x;
  const geo = sampleMacroGeography(globalX, inf.seed);

  ph.thunderTriggerCue = 0;

  // A. Aurora Borealis / Australis (strictly high-latitude night skies)
  const polarFactor = smoothstep(0.36, 0.56, Math.abs(geo.latitude));
  const targetAurora =
    clk.darkness > 0.55 && (polarFactor > 0.1 || atm.biome === 'snow')
      ? clamp(clk.darkness * Math.max(polarFactor, atm.biome === 'snow' ? 0.65 : 0) * (1 - atm.cloudCover * 0.45), 0, 1)
      : 0;
  ph.auroraIntensity += (targetAurora - ph.auroraIntensity) * clamp(dt * 0.35, 0, 1);
  ph.auroraHemisphere = geo.latitude >= 0 ? 'borealis' : 'australis';
  if (ph.auroraIntensity > 0.35) {
    recordUniqueStat(
      inf.stats.rarePhenomenaSeen,
      ph.auroraHemisphere === 'borealis' ? 'AURORA BOREALIS' : 'AURORA AUSTRALIS'
    );
  }

  // B. 22-degree Moon Halo (night + moon up + light/medium cirrus clouds)
  const targetHalo =
    clk.darkness > 0.48 && clk.moonElevation > 0.12 && atm.cloudCover >= 0.14 && atm.cloudCover <= 0.62
      ? clamp(clk.darkness * smoothstep(0.12, 0.45, clk.moonElevation) * 0.85, 0, 0.85)
      : 0;
  ph.moonHaloIntensity += (targetHalo - ph.moonHaloIntensity) * clamp(dt * 0.5, 0, 1);
  if (ph.moonHaloIntensity > 0.35) {
    recordUniqueStat(inf.stats.rarePhenomenaSeen, 'MOON HALO');
  }

  // C. Rainbow (low-to-mid sun + active rain)
  const sunForRainbow =
    clk.sunElevation > 0.04 && clk.sunElevation < 0.56
      ? Math.sin(clamp((clk.sunElevation - 0.04) / 0.52, 0, 1) * Math.PI)
      : 0;
  const targetRainbow =
    atm.precipType === 'rain' && atm.precipIntensity > 0.12 && sunForRainbow > 0.1
      ? clamp(sunForRainbow * atm.precipIntensity * 1.15, 0, 0.9)
      : 0;
  ph.rainbowIntensity += (targetRainbow - ph.rainbowIntensity) * clamp(dt * 0.6, 0, 1);
  if (ph.rainbowIntensity > 0.3) {
    recordUniqueStat(inf.stats.rarePhenomenaSeen, 'RAINBOW');
  }

  // D. Crepuscular Sunbeams piercing broken cloud cover during sunrise/morning/golden-hour
  const lowSun =
    clk.sunElevation > 0.01 && clk.sunElevation < 0.46
      ? Math.sin(clamp((clk.sunElevation - 0.01) / 0.45, 0, 1) * Math.PI)
      : 0;
  const targetSunbeams =
    lowSun > 0.1 && atm.cloudCover >= 0.18 && atm.cloudCover <= 0.78
      ? clamp(lowSun * (1 - Math.abs(atm.cloudCover - 0.48) * 1.4), 0, 0.85)
      : 0;
  ph.sunbeamsIntensity += (targetSunbeams - ph.sunbeamsIntensity) * clamp(dt * 0.5, 0, 1);

  // E. Shooting Stars & Periodic Meteor Showers (dark clear sky or above clouds)
  const aboveClouds = world.aircraft.altitude > 240;
  const clearNightForMeteors =
    clk.darkness > 0.65 && (atm.cloudCover < 0.52 || aboveClouds);

  // Rare deterministic meteor shower window (~90s every ~15 minutes of night flight)
  const showerWave = Math.sin(world.simTime * 0.009 + hashInt(31, inf.seed) * 6.28);
  ph.meteorShowerActive = clearNightForMeteors && showerWave > 0.86;
  if (ph.meteorShowerActive) {
    recordUniqueStat(inf.stats.rarePhenomenaSeen, 'METEOR SHOWER');
  }

  ph.shootingStarCooldown -= dt;
  if (clearNightForMeteors && ph.shootingStarCooldown <= 0 && ph.shootingStars.length < 5) {
    const rng = createSeededRng((inf.seed ^ Math.floor(world.simTime * 1000)) >>> 0);
    ph.shootingStars.push({
      x: 0.15 + rng() * 0.75,
      y: 0.06 + rng() * 0.28,
      vx: -(0.35 + rng() * 0.32),
      vy: 0.14 + rng() * 0.16,
      life: 0,
      maxLife: 0.55 + rng() * 0.45,
    });
    ph.shootingStarCooldown = ph.meteorShowerActive
      ? 0.9 + rng() * 1.8
      : 10 + rng() * 18;
    recordUniqueStat(inf.stats.rarePhenomenaSeen, 'SHOOTING STAR');
  }

  for (let i = ph.shootingStars.length - 1; i >= 0; i -= 1) {
    const st = ph.shootingStars[i];
    st.life += dt;
    st.x += st.vx * dt;
    st.y += st.vy * dt;
    if (st.life >= st.maxLife) {
      ph.shootingStars.splice(i, 1);
    }
  }

  // F. Distant Lightning & Realistic Speed-of-Sound Delayed Thunder (only from active storms)
  ph.distantLightningFlash = Math.max(0, ph.distantLightningFlash - dt * 3.4);
  if (ph.pendingThunderDelaySec > 0) {
    ph.pendingThunderDelaySec -= dt;
    if (ph.pendingThunderDelaySec <= 0) {
      ph.thunderTriggerCue = ph.pendingThunderIntensity;
      ph.pendingThunderDelaySec = 0;
      ph.pendingThunderIntensity = 0;
    }
  }

  let nearestStorm: WeatherRegion | null = null;
  let nearestDist = Infinity;
  for (let i = 0; i < inf.weatherRegions.length; i += 1) {
    const reg = inf.weatherRegions[i];
    if (reg.type !== 'thunderstorm' && reg.type !== 'severe-convective') continue;
    const d = Math.abs(reg.worldCenterX - globalX);
    if (d < 8500 && d < nearestDist) {
      nearestDist = d;
      nearestStorm = reg;
    }
  }

  if (nearestStorm && world.simTime - inf.lastLightningSimTime > 5.5) {
    const rng = createSeededRng((inf.seed ^ Math.floor(world.simTime * 131)) >>> 0);
    if (rng() < dt * (0.28 + nearestStorm.intensity * 0.35)) {
      inf.lastLightningSimTime = world.simTime;
      const prox = clamp(1 - nearestDist / 8500, 0.2, 1);
      ph.distantLightningFlash = 0.55 + prox * 0.45;
      ph.distantLightningWorldX = nearestStorm.worldCenterX + (rng() - 0.5) * 1400;
      ph.pendingThunderDelaySec = clamp(nearestDist / 343, 0.35, 5.2);
      ph.pendingThunderIntensity = clamp(0.25 + prox * 0.75, 0.2, 1);
      recordUniqueStat(inf.stats.rarePhenomenaSeen, 'THUNDERSTORM LIGHTNING');
    }
  }
}

export function createInitialInfinityState(
  seed: number,
  initialDayTimeSec: number = 292 // 05:50 — crisp dawn leading right into sunrise!
): InfinityState {
  const clock = computeInfinityClock(initialDayTimeSec, 0);
  const chunks = new Map<number, InfinityTerrainChunk>();
  const airports = new Map<string, InfinityAirport>();

  const defaultAtmosphere: InfinityAtmosphereSample = {
    wx: -2.0,
    wy: 0,
    turbulenceLevel: 0.06,
    airDensityMultiplier: 1.0,
    pressureHpa: 1013.25,
    visibilityM: 20000,
    precipType: 'none',
    precipIntensity: 0,
    cloudCover: 0.24,
    stormIntensity: 0,
    lightningFlash: 0,
    dominantCondition: 'clear',
    biome: 'airport',
  };

  const phenomena: RarePhenomenonState = {
    auroraIntensity: 0,
    auroraHemisphere: 'borealis',
    meteorShowerActive: false,
    meteorShowerTimer: 0,
    shootingStarCooldown: 6,
    shootingStars: [],
    moonHaloIntensity: 0,
    rainbowIntensity: 0,
    sunbeamsIntensity: 0,
    distantLightningFlash: 0,
    distantLightningWorldX: 0,
    pendingThunderDelaySec: 0,
    pendingThunderIntensity: 0,
    thunderTriggerCue: 0,
  };

  const inf: InfinityState = {
    seed: seed >>> 0,
    originOffsetX: 0,
    clock,
    chunks,
    airports,
    weatherRegions: [],
    atmosphere: defaultAtmosphere,
    phenomena,
    traffic: [],
    tcas: {
      activeType: 'NONE',
      bannerText: '',
      spokenText: '',
      recommendedVsMps: null,
      recommendedSpeedDeltaMps: null,
      conflict: null,
      hadActiveConflict: false,
      cooldownTimer: 0,
      clearBannerTimer: 0,
      pendingAudioPhrase: null,
      pendingAudioUrgency: null,
      pendingAtcTrafficCall: null,
    },
    atc: {
      status: 'idle',
      requested: false,
      assignedAirport: null,
      assignedAltitudeM: null,
      assignedSpeedKt: null,
      radarContactIssued: false,
      approachClearedIssued: false,
      continueIssued: false,
      landingClearedIssued: false,
      trafficSpeedIssued: false,
      goAroundCount: 0,
      recheckTimer: 0,
      statusTag: 'ATC',
    },
    stats: {
      flightDurationSec: 0,
      distanceMeters: 0,
      encounteredEvents: [],
      resolvedTrafficConflicts: 0,
      airportsPassed: 0,
      rarePhenomenaSeen: [],
      comfortSum: 0,
      comfortSamples: 0,
      peakAltitudeM: 0,
      maxSpeedKt: 0,
      passedAirportIds: [],
    },
    nextEntityId: 1,
    nextWeatherEvalTimer: 4,
    nextTrafficSpawnTimer: 5,
    nextSystemEventTimer: 120,
    lastLightningSimTime: -20,
    midAirCollisionTriggered: false,
  };

  // Pre-seed initial chunk corridor and one gentle weather system well ahead
  ensureInfinityChunks(inf, 0);
  const rng = createSeededRng(seed ^ 0x44f12a);
  inf.weatherRegions.push(
    createWeatherRegion(inf.nextEntityId++, 8600, sampleMacroGeography(8600, seed).biome, rng)
  );

  return inf;
}
