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
  InfinityMountainStyle,
  InfinityPlanetCloud,
  InfinityPlanetLandmark,
  InfinityPlanetMap,
  InfinityPlanetProp,
  InfinityState,
  InfinityTerrainChunk,
  InfinityTimePhase,
  RarePhenomenonKind,
  RarePhenomenonState,
  SurfaceType,
  WeatherConditionType,
  WeatherRegion,
} from './types';

export const INFINITY_CHUNK_LEN_M = 2000;
export const INFINITY_CHUNK_STEP_M = 20;
export const INFINITY_PLANET_CHUNKS = 90; // 90 * 2000m = 180,000m (180 km) closed spherical Mini-Earth
export const INFINITY_PLANET_CIRCUMFERENCE_M = INFINITY_PLANET_CHUNKS * INFINITY_CHUNK_LEN_M;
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

export function wrapPlanetX(
  globalX: number,
  circumferenceM: number = INFINITY_PLANET_CIRCUMFERENCE_M
): number {
  return ((globalX % circumferenceM) + circumferenceM) % circumferenceM;
}

/**
 * Shortest signed distance along a closed planetary circle from `fromX` to `toX`.
 */
export function wrappedDeltaX(
  fromX: number,
  toX: number,
  circumferenceM: number = INFINITY_PLANET_CIRCUMFERENCE_M
): number {
  let d = (((toX - fromX) % circumferenceM) + circumferenceM) % circumferenceM;
  if (d > circumferenceM * 0.5) d -= circumferenceM;
  return d;
}

function valueNoise1D(x: number, seed: number): number {
  const i0 = Math.floor(x);
  const f = x - i0;
  const u = f * f * (3 - 2 * f);
  const a = hashInt(i0, seed);
  const b = hashInt(i0 + 1, seed);
  return a + (b - a) * u;
}

function fbm1D(x: number, seed: number, octaves = 3): number {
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
  const darkness = 1 - smoothstep(-0.26, 0.05, sunElevation);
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
 * Flat-green planetary geography field on the closed 180 km Mini-Earth circle.
 * The Infinity planet is deliberately one biome everywhere — flat green grasslands —
 * so the map stays clean and only airports break the green. Latitude is still
 * sampled (polar zones drive aurora eligibility); the old continent/moisture/urban
 * fields that used to carve oceans, mountains, deserts and cities are gone.
 */
export function sampleMacroGeography(
  globalX: number,
  seed: number
): {
  latitude: number; // -1..+1 (> 0.68 polar, used for aurora eligibility)
  biome: InfinityBiome;
} {
  const px = wrapPlanetX(globalX, INFINITY_PLANET_CIRCUMFERENCE_M);
  const angle = (px / INFINITY_PLANET_CIRCUMFERENCE_M) * Math.PI * 2;

  // Welcoming temperate basin around LNR0 (0..1080m) that wraps seamlessly
  const distFromHome = Math.abs(wrappedDeltaX(540, px, INFINITY_PLANET_CIRCUMFERENCE_M));
  const depBlend = smoothstep(1400, 4800, distFromHome);

  const latPhase = hashInt(17, seed) * Math.PI * 2;
  const rawLat =
    Math.sin(angle * 2 + latPhase) * 0.78 +
    Math.sin(angle * 4 - latPhase * 0.6) * 0.22;
  // Keep home departure zone temperate (non-polar) so sunrise takeoff isn't polar aurora
  const latitude = rawLat * depBlend;

  return { latitude, biome: 'grasslands' };
}

/**
 * Flat-green planet: the Infinity surface is exactly 0 m MSL everywhere.
 * No hills, dunes, islands or mountains — airports sit on the same flat green
 * ground as everything else, so no terrain blending or elevation math is needed.
 * (Kept as a function so every height sampler still has one obvious source.)
 */
function sampleRawPlanetHeight(_planetX: number, _seed: number): number {
  return 0;
}

/**
 * Builds the entire closed 180 km spherical Mini-Earth ONCE deterministically from `seed`.
 * Flat-green by design: the surface is exactly 0 m everywhere, every biome is
 * grasslands except airport aprons, and there are no mountains, ridges, props or
 * landmark peaks. Airports and cloud banks are pre-baked into fixed planetary
 * coordinates so ZERO objects ever jitter or pop.
 */
export function buildInfinityPlanetMap(seed: number): InfinityPlanetMap {
  const circumferenceM = INFINITY_PLANET_CIRCUMFERENCE_M;
  const sampleStepM = INFINITY_CHUNK_STEP_M;
  const sampleCount = Math.floor(circumferenceM / sampleStepM); // 9000

  // 1. Pre-bake 18 fixed planetary airports (LNR0 at chunk 0 + 17 sectors spaced ~10 km around globe)
  const airports: InfinityAirport[] = [
    {
      id: 'planet-apt-0',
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
    },
  ];

  for (let sector = 0; sector < 17; sector += 1) {
    const slotInSector = Math.floor(hashInt(sector + 91, seed ^ 0x51f2) * 3); // 0..2
    const chunkIdx = 3 + sector * 5 + slotInSector; // 3..85
    const h1 = hashInt(chunkIdx * 31 + 7, seed ^ 0x7a3d);
    const h2 = hashInt(chunkIdx * 47 + 13, seed ^ 0x2c9b);
    const h3 = hashInt(chunkIdx * 59 + 19, seed ^ 0x8e41);

    const runwayLength = Math.round(960 + h1 * 260); // 960..1220m
    const worldStartX = chunkIdx * INFINITY_CHUNK_LEN_M + Math.round(340 + h2 * 240);
    const worldEndX = worldStartX + runwayLength;
    const midX = (worldStartX + worldEndX) * 0.5;
    const geo = sampleMacroGeography(midX, seed);
    // Flat-green planet: every runway sits at 0 m MSL on the same flat ground.
    const elevation = 0;

    const prefix = AIRPORT_PREFIXES[Math.floor(h3 * AIRPORT_PREFIXES.length) % AIRPORT_PREFIXES.length];
    const suffixNum = ((chunkIdx * 7 + Math.floor(h1 * 89)) % 90) + 10;
    const code = `${prefix}${suffixNum}`;
    const names = AIRPORT_NAMES_BY_BIOME[geo.biome] ?? AIRPORT_NAMES_BY_BIOME.airport;
    const name = names[Math.floor(h2 * names.length) % names.length];

    airports.push({
      id: `planet-apt-${chunkIdx}`,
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
    });
  }

  // 2. Pre-bake the flat-green surface: heights are 0 m everywhere, biomes are
  // grasslands except airport aprons, latitudes still vary (polar aurora zones).
  // No mountains, no ridges: the ridge layers stay zero-filled and every sample
  // reports the neutral 'highland' style so nothing draws a mountain silhouette.
  const heights = new Float32Array(sampleCount);
  const biomes: InfinityBiome[] = new Array(sampleCount);
  const latitudes = new Float32Array(sampleCount);
  const mountainStyles: InfinityMountainStyle[] = new Array(sampleCount).fill('highland');
  const ultraFarRidge = new Float32Array(sampleCount);
  const farRidge = new Float32Array(sampleCount);
  const midRidge = new Float32Array(sampleCount);

  for (let i = 0; i < sampleCount; i += 1) {
    const px = i * sampleStepM;
    const geo = sampleMacroGeography(px, seed);
    const h = sampleRawPlanetHeight(px, seed);
    let biome = geo.biome;

    // Airport aprons are the only non-grasslands ground on the flat planet.
    for (let a = 0; a < airports.length; a += 1) {
      const apt = airports[a];
      const rel = wrappedDeltaX(apt.worldStartX, px, circumferenceM);
      if (rel >= -50 && rel <= apt.runwayLength + 50) {
        biome = 'airport';
        break;
      }
    }

    heights[i] = Math.max(0, h);
    biomes[i] = biome;
    latitudes[i] = geo.latitude;
  }

  // 3. Flat-green planet: no props at all — no pines, palms, cacti, buildings,
  // houses or lighthouses. Only airports break the green (drawn separately).
  const props: InfinityPlanetProp[] = [];

  // 4. Pre-bake fixed planetary cloud catalog evenly distributed around the 180 km Earth
  const clouds: InfinityPlanetCloud[] = [];
  const cloudRng = createSeededRng((seed ^ 0x91e3a7) >>> 0);

  for (let i = 0; i < 64; i += 1) {
    clouds.push({
      planetX: wrapPlanetX((i / 64) * circumferenceM + cloudRng() * 1400, circumferenceM),
      altitudeFrac: 0.13 + cloudRng() * 0.14,
      widthPx: 92 + cloudRng() * 52,
      heightPx: 4 + cloudRng() * 2.5,
      shapeIdx: i % 3,
      layer: 0,
      minCloudCover: 0.02 + (i % 4) * 0.08,
    });
  }
  for (let i = 0; i < 112; i += 1) {
    clouds.push({
      planetX: wrapPlanetX((i / 112) * circumferenceM + cloudRng() * 950, circumferenceM),
      altitudeFrac: 0.24 + cloudRng() * 0.18,
      widthPx: 82 + cloudRng() * 38,
      heightPx: 22 + cloudRng() * 9,
      shapeIdx: i % 3,
      layer: 1,
      minCloudCover: 0.08 + (i % 5) * 0.14,
    });
  }
  for (let i = 0; i < 84; i += 1) {
    clouds.push({
      planetX: wrapPlanetX((i / 84) * circumferenceM + cloudRng() * 1150, circumferenceM),
      altitudeFrac: 0.41 + cloudRng() * 0.13,
      widthPx: 108 + cloudRng() * 44,
      heightPx: 28 + cloudRng() * 10,
      shapeIdx: (i + 1) % 3,
      layer: 2,
      minCloudCover: 0.14 + (i % 5) * 0.15,
    });
  }

  // 5. Flat-green planet: no mountain landmarks — Fuji, Krakatau, Matterhorn,
  // Bromo-Tengger and Kilimanjaro are mountains, so they are all gone.
  const landmarks: InfinityPlanetLandmark[] = [];

  return {
    circumferenceM,
    sampleStepM,
    sampleCount,
    heights,
    biomes,
    latitudes,
    mountainStyles,
    ultraFarRidge,
    farRidge,
    midRidge,
    airports,
    props,
    clouds,
    landmarks,
  };
}

function buildGlobalAirportForChunk(
  chunkIndex: number,
  planet: InfinityPlanetMap
): InfinityAirport | null {
  const orbit = Math.floor(chunkIndex / INFINITY_PLANET_CHUNKS);
  const wrappedChunk =
    ((chunkIndex % INFINITY_PLANET_CHUNKS) + INFINITY_PLANET_CHUNKS) % INFINITY_PLANET_CHUNKS;
  const baseApt = planet.airports.find((a) => a.id === `planet-apt-${wrappedChunk}`) ?? null;
  if (!baseApt) return null;

  const orbitOffsetM = orbit * planet.circumferenceM;
  return {
    ...baseApt,
    id: chunkIndex === 0 ? 'apt-0' : `apt-${chunkIndex}`,
    worldStartX: baseApt.worldStartX + orbitOffsetM,
    worldEndX: baseApt.worldEndX + orbitOffsetM,
    status: 'open',
    closedUntilSimTime: 0,
    occupiedByTrafficId: null,
  };
}

function slicePlanetChunk(
  chunkIndex: number,
  planet: InfinityPlanetMap,
  airportsMap: Map<string, InfinityAirport>
): InfinityTerrainChunk {
  const worldStartX = chunkIndex * INFINITY_CHUNK_LEN_M;
  const worldEndX = worldStartX + INFINITY_CHUNK_LEN_M;
  const wrappedChunk =
    ((chunkIndex % INFINITY_PLANET_CHUNKS) + INFINITY_PLANET_CHUNKS) % INFINITY_PLANET_CHUNKS;

  const aptKey = chunkIndex === 0 ? 'apt-0' : `apt-${chunkIndex}`;
  let ownAirport = airportsMap.get(aptKey) ?? null;
  if (!ownAirport) {
    ownAirport = buildGlobalAirportForChunk(chunkIndex, planet);
    if (ownAirport) airportsMap.set(ownAirport.id, ownAirport);
  }

  const samplesPerChunk = Math.floor(INFINITY_CHUNK_LEN_M / planet.sampleStepM);
  const sampleCount = samplesPerChunk + 1;
  const baseStartIdx = wrappedChunk * samplesPerChunk;

  const heights = new Float32Array(sampleCount);
  const biomes: InfinityBiome[] = new Array(sampleCount);
  const biomeCounts = new Map<InfinityBiome, number>();

  for (let i = 0; i < sampleCount; i += 1) {
    const pIdx = (baseStartIdx + i) % planet.sampleCount;
    heights[i] = planet.heights[pIdx];
    biomes[i] = planet.biomes[pIdx];
    if (biomes[i] !== 'airport') {
      biomeCounts.set(biomes[i], (biomeCounts.get(biomes[i]) ?? 0) + 1);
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

  return {
    chunkIndex,
    worldStartX,
    worldEndX,
    sampleStep: planet.sampleStepM,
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
      inf.chunks.set(c, slicePlanetChunk(c, inf.planet, inf.airports));
    }
  }

  // Unload distant chunk views to guarantee strictly bounded O(1) memory across multi-hour runs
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
  const planet = inf.planet;
  const px = wrapPlanetX(globalX, planet.circumferenceM);
  const scaled = px / planet.sampleStepM;
  const i0 = Math.floor(scaled) % planet.sampleCount;
  const i1 = (i0 + 1) % planet.sampleCount;
  const frac = scaled - Math.floor(scaled);
  return planet.heights[i0] + (planet.heights[i1] - planet.heights[i0]) * frac;
}

export function sampleInfinityHeightLocal(inf: InfinityState, localX: number): number {
  return sampleInfinityHeightGlobal(inf, inf.originOffsetX + localX);
}

export function sampleInfinityBiomeGlobal(inf: InfinityState, globalX: number): InfinityBiome {
  const planet = inf.planet;
  const px = wrapPlanetX(globalX, planet.circumferenceM);
  const idx = Math.floor(px / planet.sampleStepM) % planet.sampleCount;
  return planet.biomes[idx];
}

export function sampleInfinityBiomeLocal(inf: InfinityState, localX: number): InfinityBiome {
  return sampleInfinityBiomeGlobal(inf, inf.originOffsetX + localX);
}

export function sampleInfinitySurfaceLocal(inf: InfinityState, localX: number): SurfaceType {
  const globalX = inf.originOffsetX + localX;
  const assigned = inf.atc.assignedAirport;
  if (assigned && globalX >= assigned.worldStartX && globalX <= assigned.worldEndX) {
    return 'arrival-runway';
  }
  const chunkIndex = Math.floor(globalX / INFINITY_CHUNK_LEN_M);
  const chunk = inf.chunks.get(chunkIndex);
  const aptKey = chunkIndex === 0 ? 'apt-0' : `apt-${chunkIndex}`;
  const apt = chunk?.airport ?? inf.airports.get(aptKey) ?? null;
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
    cloudBaseM: 240,
    cloudTopM: 455,
    anvilTopM: 480,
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
      base.cloudBaseM = 245 + rng() * 35;
      base.cloudTopM = 405 + rng() * 45;
      base.anvilTopM = base.cloudTopM + 35;
      base.topAltM = base.anvilTopM + 60;
      base.cloudCover = 0.38 + rng() * 0.16;
      base.turbulence = 0.07;
      base.pressureDeltaHpa = 4;
      break;
    case 'heavy-clouds':
      base.cloudBaseM = 220 + rng() * 35;
      base.cloudTopM = 465 + rng() * 55;
      base.anvilTopM = base.cloudTopM + 40;
      base.topAltM = base.anvilTopM + 60;
      base.cloudCover = 0.74 + rng() * 0.20;
      base.turbulence = 0.18;
      base.visibilityM = 1600;
      base.pressureDeltaHpa = -4;
      break;
    case 'fog':
      base.cloudBaseM = 0;
      base.cloudTopM = 185;
      base.anvilTopM = 185;
      base.topAltM = 210;
      base.cloudCover = 0.58;
      base.visibilityM = 850 + rng() * 850;
      base.turbulence = 0.05;
      base.pressureDeltaHpa = 2;
      break;
    case 'rain':
      base.cloudBaseM = 220 + rng() * 40;
      base.cloudTopM = 450 + rng() * 50;
      base.anvilTopM = base.cloudTopM + 35;
      base.topAltM = base.anvilTopM + 65;
      base.cloudCover = 0.80;
      base.precipRate = 0.48 + rng() * 0.44;
      base.visibilityM = 3600 + rng() * 2200;
      base.turbulence = 0.22;
      base.windX = -2.5 - rng() * 3.5;
      base.pressureDeltaHpa = -9;
      break;
    case 'snow':
      base.cloudBaseM = 205 + rng() * 40;
      base.cloudTopM = 435 + rng() * 50;
      base.anvilTopM = base.cloudTopM + 35;
      base.topAltM = base.anvilTopM + 65;
      base.cloudCover = 0.76;
      base.precipRate = 0.44 + rng() * 0.42;
      base.visibilityM = 2200 + rng() * 1900;
      base.turbulence = 0.18;
      base.windX = -3.0 - rng() * 4.0;
      base.pressureDeltaHpa = -6;
      break;
    case 'turbulence':
      base.baseAltM = 80;
      base.topAltM = 740;
      base.cloudBaseM = 270;
      base.cloudTopM = 420;
      base.anvilTopM = 740;
      base.turbulence = 0.48 + rng() * 0.30;
      base.shear = 2.8;
      base.cloudCover = 0.30;
      break;
    case 'headwind':
      base.windX = -(7.0 + rng() * 7.5);
      base.turbulence = 0.22;
      base.pressureDeltaHpa = -5;
      base.cloudCover = 0.26;
      break;
    case 'tailwind':
      base.windX = 7.0 + rng() * 7.5;
      base.turbulence = 0.18;
      base.pressureDeltaHpa = 6;
      base.cloudCover = 0.22;
      break;
    case 'updraft':
      base.baseAltM = 60;
      base.topAltM = 680;
      base.cloudBaseM = 250;
      base.cloudTopM = 440;
      base.anvilTopM = 680;
      base.windY = 1.6 + rng() * 1.8;
      base.turbulence = 0.28;
      base.cloudCover = 0.42;
      break;
    case 'downdraft':
      base.baseAltM = 60;
      base.topAltM = 640;
      base.cloudBaseM = 240;
      base.cloudTopM = 430;
      base.anvilTopM = 640;
      base.windY = -(1.5 + rng() * 1.7);
      base.turbulence = 0.30;
      base.cloudCover = 0.45;
      break;
    case 'mountain-wave':
      base.baseAltM = 90;
      base.topAltM = 820;
      base.cloudBaseM = 270;
      base.cloudTopM = 470;
      base.anvilTopM = 820;
      base.windX = -(5.0 + rng() * 5.0);
      base.windY = (rng() > 0.5 ? 1 : -1) * (1.8 + rng() * 1.6);
      base.turbulence = 0.46 + rng() * 0.28;
      base.shear = 3.8;
      base.cloudCover = 0.46;
      break;
    case 'wind-shear':
      base.baseAltM = 70;
      base.topAltM = 600;
      base.cloudBaseM = 240;
      base.cloudTopM = 430;
      base.anvilTopM = 600;
      base.shear = 5.2 + rng() * 3.8;
      base.turbulence = 0.42;
      base.windX = (rng() - 0.5) * 10;
      base.pressureDeltaHpa = -10;
      base.cloudCover = 0.52;
      break;
    case 'thunderstorm':
      base.radiusM = 2200 + rng() * 1600;
      base.cloudBaseM = 195 + rng() * 35;
      base.cloudTopM = 500 + rng() * 45;
      base.anvilTopM = 780;
      base.topAltM = 780;
      base.cloudCover = 0.94;
      base.precipRate = 0.84;
      base.visibilityM = 1500;
      base.windX = -6.5 - rng() * 4.5;
      base.windY = (rng() > 0.5 ? 1 : -1) * 2.2;
      base.turbulence = 0.68;
      base.shear = 5.4;
      base.pressureDeltaHpa = -18;
      break;
    case 'severe-convective':
      base.radiusM = 2000 + rng() * 1500;
      base.cloudBaseM = 185 + rng() * 30;
      base.cloudTopM = 520 + rng() * 45;
      base.anvilTopM = 880;
      base.topAltM = 880;
      base.cloudCover = 0.98;
      base.precipRate = 0.96;
      base.visibilityM = 900;
      base.windX = -8.5 - rng() * 5.0;
      base.windY = -2.8;
      base.turbulence = 0.86;
      base.shear = 7.2;
      base.pressureDeltaHpa = -24;
      break;
    default:
      break;
  }

  return base;
}

/**
 * Samples physically meaningful, altitude-stratified atmospheric variables at (localX, altitudeY, simTime).
 * Weather lives in the ATMOSPHERE:
 * - Low (y < cloudBaseM): physical rain/snow curtains & surface winds.
 * - Mid (cloudBaseM <= y <= cloudTopM): genuine IMC cloud immersion (`inCloudFactor`) & degraded visibility.
 * - High (y > cloudTopM): clear above ordinary clouds/rain, EXCEPT towering convective storms
 *   (`thunderstorm` / `severe-convective`) whose anvil overshoot (`cloudTopM..anvilTopM`) still produces real turbulence!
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
  let inCloudFactor = 0;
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

    const isConvectiveStorm =
      reg.type === 'thunderstorm' || reg.type === 'severe-convective';
    const isStratiformCloudOrPrecip =
      reg.type === 'light-clouds' ||
      reg.type === 'heavy-clouds' ||
      reg.type === 'rain' ||
      reg.type === 'snow' ||
      reg.type === 'fog';

    const cloudBase = reg.cloudBaseM ?? (reg.type === 'fog' ? 0 : 225);
    const cloudTop =
      reg.cloudTopM ??
      (reg.type === 'fog' ? 185 : isConvectiveStorm ? 520 : 460);
    const anvilTop = reg.anvilTopM ?? reg.topAltM;

    // Smooth horizontal spatial bell + lifecycle envelope
    const horizEnv = 1 - smoothstep(reg.radiusM * 0.22, reg.radiusM, dist);
    const lifeNorm = clamp(reg.ageSec / Math.max(1, reg.durationSec), 0, 1);
    const lifeEnv = smoothstep(0, 0.14, lifeNorm) * (1 - smoothstep(0.84, 1, lifeNorm));
    const hLife = horizEnv * lifeEnv * reg.intensity;
    if (hLife <= 0.005) continue;

    // Sky cloud cover is visible from any altitude inside the horizontal weather cell
    cloudCover = Math.max(cloudCover, reg.cloudCover * horizEnv * lifeEnv);

    // 1. Stratified vertical layer masks
    // Low layer: below cloud base (precipitation falls physically here!)
    const belowCloudMask =
      reg.type === 'fog'
        ? 1 - smoothstep(cloudTop - 30, cloudTop + 25, y)
        : 1 - smoothstep(cloudBase - 25, cloudBase + 45, y);

    // Mid layer: inside the physical cloud deck [cloudBase..cloudTop] -> poor IMC visibility
    const inDeckMask =
      reg.type === 'fog'
        ? 1 - smoothstep(cloudTop - 35, cloudTop + 25, y)
        : smoothstep(cloudBase - 35, cloudBase + 25, y) *
          (1 - smoothstep(cloudTop - 30, cloudTop + 35, y));

    // High convective overshoot / anvil turbulence band [cloudTop..anvilTop] for storms
    const anvilOvershootMask = isConvectiveStorm
      ? smoothstep(cloudTop - 25, cloudTop + 20, y) *
        (1 - smoothstep(anvilTop - 60, anvilTop + 45, y))
      : 0;

    // Full vertical envelope for winds, barometric pressure, drafts, & clear-air turbulence
    const effectiveTop = isStratiformCloudOrPrecip
      ? Math.max(cloudTop + 30, reg.topAltM)
      : Math.max(anvilTop, reg.topAltM);
    const vertEnv =
      smoothstep(reg.baseAltM - 45, reg.baseAltM + 45, y) *
      (1 - smoothstep(effectiveTop - 70, effectiveTop + 60, y));

    const w = hLife * vertEnv;
    if (w <= 0.005 && inDeckMask <= 0.01 && anvilOvershootMask <= 0.01) continue;

    // Atmospheric pressure & synoptic/storm airflow
    // Above ordinary clouds/rain, horizontal wind & turbulence attenuate gently into calm upper air
    const highCalmAtten =
      isStratiformCloudOrPrecip && reg.type !== 'fog'
        ? 1 - smoothstep(cloudTop - 15, cloudTop + 55, y)
        : 1;
    const flowW = w * highCalmAtten;

    const midAlt = (reg.baseAltM + effectiveTop) * 0.5;
    const shearTerm =
      reg.shear * Math.tanh((y - midAlt) / 70) * smoothstep(10, 55, agl);

    wx += (reg.windX * boundaryFactor + shearTerm) * (isConvectiveStorm ? Math.max(flowW, hLife * anvilOvershootMask * 0.65) : flowW);
    wy += reg.windY * smoothstep(12, 65, agl) * (isConvectiveStorm ? Math.max(flowW, hLife * anvilOvershootMask * 0.55) : flowW);
    pressureDelta += reg.pressureDeltaHpa * Math.max(flowW, hLife * anvilOvershootMask * 0.6);

    // 2. Mid-altitude cloud immersion (visibly degraded sightlines ONLY inside cloud deck!)
    if (reg.cloudCover > 0.34 && inDeckMask > 0.01) {
      const cloudDensity = clamp((reg.cloudCover - 0.24) / 0.68, 0, 1);
      const localInCloud = cloudDensity * hLife * inDeckMask;
      inCloudFactor = Math.max(inCloudFactor, localInCloud);
      const cloudVis = 540 + (1 - cloudDensity) * 1400;
      visibilityM = Math.min(visibilityM, 20000 * (1 - localInCloud) + cloudVis * localInCloud);
      turbEnergy = Math.max(turbEnergy, (0.14 + cloudDensity * 0.16) * localInCloud);
    }

    // 3. Low-altitude precipitation (rain/snow falls BELOW cloudBaseM; flying above exits the rain!)
    if (reg.precipRate > 0 && belowCloudMask > 0.01) {
      const pVal = reg.precipRate * hLife * belowCloudMask;
      if (pVal > precipIntensity) {
        precipIntensity = pVal;
        precipType = reg.type === 'snow' || biome === 'snow' || y > 580 ? 'snow' : 'rain';
      }
      // Rain/snow shafts mildly soften low-altitude visibility beneath the cloud deck
      const precipVis = Math.max(reg.visibilityM, 2200);
      visibilityM = Math.min(visibilityM, 20000 * (1 - pVal * 0.72) + precipVis * (pVal * 0.72));
    }

    // Fog low-altitude surface visibility
    if (reg.type === 'fog' && belowCloudMask > 0.01) {
      const fogW = hLife * belowCloudMask;
      visibilityM = Math.min(visibilityM, 20000 * (1 - fogW) + reg.visibilityM * fogW);
    }

    // 4. Turbulence:
    // - Clear-air turbulence / wind-shear / mountain-wave / drafts operate over [baseAltM..topAltM]
    // - Ordinary clouds/rain are calm once above cloudTopM
    // - Convective storms STILL produce strong turbulence inside [base..cloudTop] AND in the high anvil overshoot [cloudTop..anvilTop]!
    if (isConvectiveStorm) {
      const lowMidStormMask = 1 - smoothstep(cloudTop - 20, cloudTop + 35, y);
      const stormTurbW = hLife * Math.max(lowMidStormMask, anvilOvershootMask * 0.68);
      turbEnergy = Math.max(turbEnergy, reg.turbulence * stormTurbW);
      stormIntensity = Math.max(
        stormIntensity,
        stormTurbW * (reg.type === 'severe-convective' ? 1.0 : 0.82)
      );
    } else if (isStratiformCloudOrPrecip) {
      turbEnergy = Math.max(turbEnergy, reg.turbulence * flowW);
    } else {
      turbEnergy = Math.max(turbEnergy, reg.turbulence * w);
    }

    const effectiveDominantW = isConvectiveStorm
      ? hLife * Math.max(1 - smoothstep(cloudTop - 20, cloudTop + 35, y), anvilOvershootMask * 0.75)
      : isStratiformCloudOrPrecip
        ? hLife * Math.max(belowCloudMask * (reg.precipRate > 0 || reg.type === 'fog' ? 1 : 0.35), inDeckMask)
        : w;

    if (effectiveDominantW > dominantWeight) {
      dominantWeight = effectiveDominantW;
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
    inCloudFactor: clamp(inCloudFactor, 0, 1),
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

  // 1. Advance 20-minute day/night clock & strictly monotonic planetary cloud drift (zero jitter)
  stepInfinityClock(inf.clock, dt);
  inf.cloudDriftM = (inf.cloudDriftM + dt * 4.2) % inf.planet.circumferenceM;

  // 2. Ensure terrain chunk views around aircraft & evict distant views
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

  // 4. Sample live atmosphere at aircraft position + low-pass filter visual cloud cover
  inf.atmosphere = sampleInfinityAtmosphere(inf, ac.x, ac.y, world.simTime);
  inf.smoothedCloudCover +=
    (inf.atmosphere.cloudCover - inf.smoothedCloudCover) * clamp(dt * 0.45, 0, 1);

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

  // 7. Exclusive, calm Rare Atmospheric Phenomena Director (max 1 active at any time)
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
  const pIdx =
    Math.floor(wrapPlanetX(globalX, inf.planet.circumferenceM) / inf.planet.sampleStepM) %
    inf.planet.sampleCount;
  const latitude = inf.planet.latitudes[pIdx];

  ph.thunderTriggerCue = 0;

  // Check strict, mutually coherent environmental eligibility for each rare phenomenon
  const aboveClouds = world.aircraft.altitude > 260;
  const inPolarZone = Math.abs(latitude) > 0.68;
  const auroraEligible =
    clk.phase === 'night' &&
    clk.darkness > 0.85 &&
    clk.sunElevation < -0.18 &&
    inPolarZone &&
    atm.cloudCover < 0.52 &&
    atm.stormIntensity < 0.15;
  const moonHaloEligible =
    clk.darkness > 0.72 &&
    clk.moonElevation > 0.22 &&
    atm.cloudCover >= 0.15 &&
    atm.cloudCover <= 0.52 &&
    atm.stormIntensity < 0.15;
  const meteorEligible =
    clk.darkness > 0.78 &&
    (atm.cloudCover < 0.42 || aboveClouds) &&
    atm.stormIntensity < 0.15;
  const rainbowEligible =
    atm.precipType === 'rain' &&
    atm.precipIntensity > 0.16 &&
    clk.sunElevation > 0.08 &&
    clk.sunElevation < 0.46;
  const sunbeamsEligible =
    clk.sunElevation > 0.06 &&
    clk.sunElevation < 0.30 &&
    atm.cloudCover >= 0.22 &&
    atm.cloudCover <= 0.62 &&
    atm.stormIntensity < 0.25 &&
    atm.precipType === 'none';

  const isEligible = (kind: RarePhenomenonKind): boolean => {
    switch (kind) {
      case 'aurora':
        return auroraEligible;
      case 'moon-halo':
        return moonHaloEligible;
      case 'meteor-shower':
        return meteorEligible;
      case 'rainbow':
        return rainbowEligible;
      case 'sunbeams':
        return sunbeamsEligible;
      default:
        return false;
    }
  };

  // Exclusive Rare Phenomenon Director: strictly ONE phenomenon at a time with generous calm gaps
  if (ph.activeKind !== 'none') {
    ph.activeTimerSec -= dt;
    if (ph.activeTimerSec <= 0 || !isEligible(ph.activeKind)) {
      ph.activeKind = 'none';
      ph.activeTimerSec = 0;
      const rng = createSeededRng((inf.seed ^ Math.floor(world.simTime * 53)) >>> 0);
      ph.cooldownSec = 65 + rng() * 50; // 65..115s of serene sky before next rare discovery
    }
  } else {
    // When entering clear polar night skies, shorten idle wait so polar aurora can unfold naturally
    if (auroraEligible && !world.aircraft.onGround && ph.cooldownSec > 4) {
      ph.cooldownSec = Math.min(ph.cooldownSec, 4);
    }
    ph.cooldownSec = Math.max(0, ph.cooldownSec - dt);
    if (ph.cooldownSec <= 0 && !world.aircraft.onGround) {
      const candidates: RarePhenomenonKind[] = [];
      if (rainbowEligible) candidates.push('rainbow');
      if (auroraEligible) candidates.push('aurora');
      if (meteorEligible) candidates.push('meteor-shower');
      if (moonHaloEligible) candidates.push('moon-halo');
      if (sunbeamsEligible) candidates.push('sunbeams');

      if (candidates.length > 0) {
        const rng = createSeededRng((inf.seed ^ Math.floor(world.simTime * 97)) >>> 0);
        // Crossing the poles at night prioritizes Aurora Borealis/Australis as the signature polar sight
        ph.activeKind = auroraEligible
          ? 'aurora'
          : candidates[Math.floor(rng() * candidates.length) % candidates.length];
        ph.activeTimerSec = 30 + rng() * 15;
      } else {
        ph.cooldownSec = 10;
      }
    }
  }

  // Smooth fade targets: ONLY the single active phenomenon fades in; all others smoothly fade to 0
  const fadeRate = clamp(dt * 0.30, 0, 1);

  const targetAurora = ph.activeKind === 'aurora' ? 0.85 : 0;
  ph.auroraIntensity += (targetAurora - ph.auroraIntensity) * fadeRate;
  if (ph.auroraIntensity < 0.005) ph.auroraIntensity = 0;
  ph.auroraHemisphere = latitude >= 0 ? 'borealis' : 'australis';
  if (ph.auroraIntensity > 0.35) {
    recordUniqueStat(
      inf.stats.rarePhenomenaSeen,
      ph.auroraHemisphere === 'borealis' ? 'AURORA BOREALIS' : 'AURORA AUSTRALIS'
    );
  }

  const targetHalo = ph.activeKind === 'moon-halo' ? 0.80 : 0;
  ph.moonHaloIntensity += (targetHalo - ph.moonHaloIntensity) * fadeRate;
  if (ph.moonHaloIntensity < 0.005) ph.moonHaloIntensity = 0;
  if (ph.moonHaloIntensity > 0.35) {
    recordUniqueStat(inf.stats.rarePhenomenaSeen, 'MOON HALO');
  }

  const targetRainbow = ph.activeKind === 'rainbow' ? 0.82 : 0;
  ph.rainbowIntensity += (targetRainbow - ph.rainbowIntensity) * fadeRate;
  if (ph.rainbowIntensity < 0.005) ph.rainbowIntensity = 0;
  if (ph.rainbowIntensity > 0.30) {
    recordUniqueStat(inf.stats.rarePhenomenaSeen, 'RAINBOW');
  }

  const targetSunbeams = ph.activeKind === 'sunbeams' ? 0.72 : 0;
  ph.sunbeamsIntensity += (targetSunbeams - ph.sunbeamsIntensity) * fadeRate;
  if (ph.sunbeamsIntensity < 0.005) ph.sunbeamsIntensity = 0;

  ph.meteorShowerActive = ph.activeKind === 'meteor-shower';
  if (ph.meteorShowerActive) {
    recordUniqueStat(inf.stats.rarePhenomenaSeen, 'METEOR SHOWER');
  }

  // Shooting stars: active during meteor-shower, or an occasional solitary star in calm deep night (never stacked on aurora/halo)
  ph.shootingStarCooldown -= dt;
  const allowSolitaryStar =
    ph.activeKind === 'none' &&
    clk.darkness > 0.84 &&
    (atm.cloudCover < 0.38 || aboveClouds);
  if (
    (ph.meteorShowerActive || allowSolitaryStar) &&
    ph.shootingStarCooldown <= 0 &&
    ph.shootingStars.length < (ph.meteorShowerActive ? 3 : 1)
  ) {
    const rng = createSeededRng((inf.seed ^ Math.floor(world.simTime * 1000)) >>> 0);
    ph.shootingStars.push({
      x: 0.20 + rng() * 0.65,
      y: 0.06 + rng() * 0.24,
      vx: -(0.32 + rng() * 0.26),
      vy: 0.12 + rng() * 0.14,
      life: 0,
      maxLife: 0.55 + rng() * 0.40,
    });
    ph.shootingStarCooldown = ph.meteorShowerActive
      ? 1.4 + rng() * 2.2
      : 22 + rng() * 26;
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

  // Distant Lightning & Speed-of-Sound Delayed Thunder (strictly tied to active storms)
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

  if (nearestStorm && world.simTime - inf.lastLightningSimTime > 6.5) {
    const rng = createSeededRng((inf.seed ^ Math.floor(world.simTime * 131)) >>> 0);
    if (rng() < dt * (0.24 + nearestStorm.intensity * 0.30)) {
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
  initialDayTimeSec: number = 340 // 06:48 — serene bright sunrise climbing into crisp morning!
): InfinityState {
  const cleanSeed = seed >>> 0;
  const planet = buildInfinityPlanetMap(cleanSeed);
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
    inCloudFactor: 0,
    precipType: 'none',
    precipIntensity: 0,
    cloudCover: 0.24,
    stormIntensity: 0,
    lightningFlash: 0,
    dominantCondition: 'clear',
    biome: 'airport',
  };

  const phenomena: RarePhenomenonState = {
    activeKind: 'none',
    activeTimerSec: 0,
    cooldownSec: 40, // Calm 40s departure grace period so takeoff & climb are uncluttered
    auroraIntensity: 0,
    auroraHemisphere: 'borealis',
    meteorShowerActive: false,
    meteorShowerTimer: 0,
    shootingStarCooldown: 18,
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
    seed: cleanSeed,
    originOffsetX: 0,
    planet,
    cloudDriftM: 0,
    smoothedCloudCover: defaultAtmosphere.cloudCover,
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
